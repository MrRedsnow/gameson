"""Encrypted online snapshots and retention for the Ubuntu service."""

from contextlib import closing
from datetime import datetime, timezone
import os
from pathlib import Path
import pwd
import re
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
import time

ARCHIVES = Path("/var/backups/gameson")
IDENTITY = Path("/etc/gameson-backup/identity.age")
ARCHIVE_DAYS = 14
HOUR = 60 * 60 * 1000
DAY = 24 * HOUR


def sqlite_files(namespace):
    if namespace.resolve() != namespace:
        raise ValueError(f"Unexpected symlink in {namespace}")
    if not namespace.exists():
        return
    for path in sorted(namespace.iterdir()):
        if path.name.endswith((".sqlite-wal", ".sqlite-shm", ".sqlite-journal")):
            continue
        if (path.is_symlink() or not path.is_file()
                or not re.fullmatch(r"(metadata|[a-f0-9]{64})\.sqlite", path.name)):
            raise ValueError(f"Unrecognized storage entry in {namespace}")
        yield path


def databases(data):
    """Include the deployed bindings, excluding caches and development files."""
    storage = data / "v3"
    objects = storage / "do"
    # The first update moves the D1 file from Miniflare to workerd. Only
    # metadata.sqlite may remain in the old namespace after the migration.
    paths = list(sqlite_files(storage / "d1" / "miniflare-D1DatabaseObject"))
    paths.extend(sqlite_files(objects / "d1" / "D1Database"))
    d1 = [p for p in paths if p.name != "metadata.sqlite"]
    if len(d1) != 1:
        raise ValueError("Expected exactly one Gameson D1 database. Check the storage layout.")
    for name in ("BaintpallRoom", "CatanLobbyLive", "CoreBallLobbyLive"):
        paths.extend(sqlite_files(objects / f"gameson-pwa-{name}"))
    return d1[0], paths


def tables(db):
    return {name for name, in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}


def snapshot(data, output):
    # VACUUM INTO includes committed WAL data, excludes deleted records and
    # provides a consistent snapshot per SQLite file while players stay online.
    primary, paths = databases(data)
    with tempfile.TemporaryDirectory() as tmp, tarfile.open(fileobj=output, mode="w|gz") as archive:
        target = Path(tmp) / "snapshot.sqlite"
        for path in paths:
            with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=15)) as source:
                source.execute("PRAGMA trusted_schema = OFF")
                source.execute("VACUUM INTO ?", (str(target),))
            with closing(sqlite3.connect(target.as_uri() + "?immutable=1", uri=True)) as copy:
                if copy.execute("PRAGMA integrity_check").fetchone() != ("ok",):
                    raise ValueError(f"Invalid SQLite snapshot for {path}")
                if path == primary and "catan_lobbies" not in tables(copy):
                    raise ValueError("The Gameson database is missing its Catan table.")
            info = tarfile.TarInfo(path.relative_to(data).as_posix())
            info.size = target.stat().st_size
            info.mode = 0o600
            info.mtime = int(time.time())
            with target.open("rb") as stream:
                archive.addfile(info, stream)
            target.unlink()


def expire(db, now):
    # Older installs create most tables lazily. Keep the same thresholds as
    # db/cleanup.ts and the individual game routes, even on a quiet server.
    present = tables(db)
    if "catan_lobbies" not in present:
        raise ValueError("Refusing to clean an unrecognized database.")
    for table in ("account_sessions", "social_login_states", "initial_photos", "rate_limits"):
        if table in present:
            db.execute(f"DELETE FROM {table} WHERE expires_at <= ?", (now,))

    if "catan_wins" in present:
        cutoff = now - 365 * DAY
        expired = "account_id IS NULL AND guest_hash IS NOT NULL AND won_at <= ?"
        if "catan_guest_skips" in present:
            # A skip records the number of oldest wins already shown to that
            # account. Subtract expiring wins so newer ones remain visible.
            db.execute(f"""UPDATE catan_guest_skips SET wins = wins - (
                SELECT count(*) FROM catan_wins
                WHERE guest_hash = catan_guest_skips.guest_hash AND {expired}
            )""", (cutoff,))
        db.execute(f"DELETE FROM catan_wins WHERE {expired}", (cutoff,))
        if "catan_guest_skips" in present:
            db.execute("""DELETE FROM catan_guest_skips WHERE wins <= 0 OR NOT EXISTS (
                SELECT 1 FROM catan_wins WHERE guest_hash = catan_guest_skips.guest_hash
                AND account_id IS NULL
            )""")

    for table in ("catan_lobbies", "hive_lobbies", "core_ball_lobbies", "slf_lobbies"):
        if table in present:
            db.execute(f"DELETE FROM {table} WHERE updated_at < ?", (now - 7 * DAY,))
            # Clear obsolete network hashes from older deployments. A fresh
            # installation may only have the columns from drizzle/0007.
            if any(row[1] == "network_hash" for row in db.execute(f"PRAGMA table_info({table})")):
                db.execute(f"""UPDATE {table} SET network_hash = ''
                    WHERE network_hash <> '' AND (game IS NOT NULL OR updated_at < ?)""",
                           (now - HOUR // 2,))

    limits = (now - HOUR // 2, now - 12 * HOUR)
    if "lobbies" in present:
        db.execute("""DELETE FROM lobbies WHERE
            (status = 'results' AND coalesce(finished_at, updated_at) < ?) OR updated_at < ?""", limits)
        for table in ("rounds", "custom_pairs", "players"):
            db.execute(f"DELETE FROM {table} WHERE lobby_id NOT IN (SELECT id FROM lobbies)")
        db.execute("""DELETE FROM assignments WHERE round_id NOT IN (SELECT id FROM rounds)
            OR player_id NOT IN (SELECT id FROM players)""")
        db.execute("""DELETE FROM votes WHERE round_id NOT IN (SELECT id FROM rounds)
            OR voter_id NOT IN (SELECT id FROM players) OR target_id NOT IN (SELECT id FROM players)""")
    if "werewolf_lobbies" in present:
        db.execute("""DELETE FROM werewolf_lobbies WHERE
            (status = 'results' AND phase_started_at < ?) OR updated_at < ?""", limits)
        for table in ("werewolf_actions", "werewolf_votes", "werewolf_players"):
            db.execute(f"DELETE FROM {table} WHERE lobby_id NOT IN (SELECT id FROM werewolf_lobbies)")
    for table in ("lobbies", "werewolf_lobbies"):
        if table in present:
            db.execute(f"UPDATE {table} SET network_hash = '' WHERE network_hash <> '' AND updated_at < ?",
                       (now - HOUR // 2,))


def cleanup(data):
    primary, paths = databases(data)
    now = time.time_ns() // 1_000_000
    with closing(sqlite3.connect(primary.as_uri() + "?mode=rw", uri=True, timeout=15)) as db:
        db.execute("PRAGMA foreign_keys = ON")
        db.execute("PRAGMA trusted_schema = OFF")
        db.execute("PRAGMA secure_delete = ON")
        with db:
            db.execute("BEGIN IMMEDIATE")
            expire(db, now)
    # Room lifetime is managed by BaintpallRoom.alarm(). Directory entries
    # also need to expire when there are no new publications.
    for path in paths:
        if path.parent.name.endswith("BaintpallRoom") and path.name != "metadata.sqlite":
            with closing(sqlite3.connect(path.as_uri() + "?mode=rw", uri=True, timeout=15)) as db:
                db.execute("PRAGMA trusted_schema = OFF")
                if "lobby_directory" in tables(db):
                    with db:
                        db.execute("DELETE FROM lobby_directory WHERE expires_at <= ?", (now,))


def backup(worker, privileges):
    recipient = subprocess.check_output(["age-keygen", "-y", IDENTITY], text=True).strip()
    if not recipient.startswith("age1") or "\n" in recipient:
        raise ValueError("A single native age backup identity is required.")
    name = datetime.now(timezone.utc).strftime("gameson-%Y%m%dT%H%M%S%fZ.tar.gz.age")
    archive = ARCHIVES / name
    pending = archive.with_suffix(".partial")
    try:
        # Only the unprivileged process opens game files. The root side sees
        # a compressed stream and owns the archive and private key.
        with pending.open("xb") as encrypted:
            with subprocess.Popen([*worker, "snapshot"], stdout=subprocess.PIPE, **privileges) as producer:
                with producer.stdout:
                    subprocess.run(["age", "-r", recipient], stdin=producer.stdout, stdout=encrypted, check=True)
                if producer.wait():
                    raise RuntimeError("Failed to produce a complete Gameson snapshot.")
            os.fsync(encrypted.fileno())
        # Read back and authenticate every chunk before touching any live rows.
        subprocess.run(["age", "-d", "-i", IDENTITY, pending], stdout=subprocess.DEVNULL, check=True)
        pending.rename(archive)
        directory = os.open(ARCHIVES, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
        print(f"Verified Gameson backup {archive}", flush=True)
    finally:
        pending.unlink(missing_ok=True)

    cutoff = time.time() - ARCHIVE_DAYS * 86400
    for candidate in ARCHIVES.iterdir():
        if (re.fullmatch(r"gameson-\d{8}T\d{12}Z\.tar\.gz\.(age|partial)", candidate.name)
                and candidate != archive and candidate.lstat().st_mtime < cutoff):
            candidate.unlink()


def main():
    os.umask(0o077)
    if os.geteuid() == 0:
        account = pwd.getpwnam(sys.argv[1])
        if not account.pw_uid:
            raise ValueError("Gameson must run under a dedicated, unprivileged user.")
        privileges = dict(user=account.pw_uid, group=account.pw_gid, extra_groups=[], cwd="/",
                          env={"PATH": "/usr/bin:/bin"})
        worker = [sys.executable, "-I", __file__, sys.argv[2]]
        backup(worker, privileges)
        if "--backup-only" not in sys.argv:
            subprocess.run([*worker, "cleanup"], check=True, **privileges)
            print("Gameson retention checks completed.")
    elif sys.argv[2] == "snapshot":
        snapshot(Path(sys.argv[1]), sys.stdout.buffer)
    elif sys.argv[2] == "cleanup":
        cleanup(Path(sys.argv[1]))
    else:
        raise PermissionError("Run maintenance via gameson-maintenance.service.")


if __name__ == "__main__":
    main()
