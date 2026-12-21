"""Move one offline Gameson database to the location probed with workerd."""

from contextlib import closing
from pathlib import Path
import os
import re
import sqlite3
import sys
import tempfile


def files(directory):
    if directory.resolve() != directory:
        raise ValueError("Database directory must not be a symlink")
    return [p for p in directory.glob("*.sqlite") if p.name != "metadata.sqlite"]


def move_database(source, destination):
    if source.is_symlink() or not source.is_file():
        raise ValueError("Invalid source database")
    if any(Path(str(destination) + suffix).exists() for suffix in ("", "-wal", "-shm", "-journal")):
        raise ValueError("Refusing to overwrite an existing database or journal")
    with closing(sqlite3.connect(source.as_uri() + "?mode=rw", uri=True, timeout=10)) as db:
        db.execute("PRAGMA trusted_schema = OFF")
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='catan_lobbies'").fetchone():
            raise ValueError("Not a Gameson database")
        if db.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()[0] != 0:
            raise ValueError("Database still in use")
        if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise ValueError("SQLite integrity check failed")
    for suffix in ("-wal", "-journal"):
        journal = Path(str(source) + suffix)
        if journal.exists() and journal.stat().st_size:
            raise ValueError("Uncommitted database journal")
    destination.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.rename(source, destination)


def migrate(root, filename, reverse=False):
    legacy = root / "v3/d1/miniflare-D1DatabaseObject"
    current = root / "v3/do/d1/D1Database"
    if not re.fullmatch(r"[a-f0-9]{64}\.sqlite", filename):
        raise ValueError("Unknown storage identifier")
    old, new = files(legacy), files(current)
    if len(old) + len(new) > 1 or (new and new[0].name != filename):
        raise ValueError("Unexpected database layout, refusing to start an empty or ambiguous database")
    marker = root / "v3/previous-database-name"
    if reverse:
        if new and marker.exists():
            name = marker.read_text().strip()
            if not re.fullmatch(r"[a-f0-9]{64}\.sqlite", name):
                raise ValueError("Invalid rollback identifier")
            move_database(new[0], legacy / name)
        return
    if old:
        if not re.fullmatch(r"[a-f0-9]{64}\.sqlite", old[0].name):
            raise ValueError("Unknown Wrangler database name")
        marker.write_text(old[0].name)
        move_database(old[0], current / filename)
    elif not new and (marker.exists() or (root / "v3/d1").exists() or current.exists()):
        raise ValueError("Missing database in existing storage")
    elif not new:
        # Publish a complete initial layout atomically. Even if the first
        # service start fails, a retry can back up a recognizable database.
        if (root / "v3").exists():
            raise ValueError("Refusing to initialize over existing game data")
        schema = Path(__file__).with_name("0007_catan.sql")
        with tempfile.TemporaryDirectory(dir=root) as tmp:
            directory = Path(tmp) / "v3/do/d1/D1Database"
            directory.mkdir(parents=True)
            with closing(sqlite3.connect(directory / filename)) as db:
                db.executescript(schema.read_text())
            os.rename(Path(tmp) / "v3", root / "v3")


if __name__ == "__main__":
    migrate(Path(sys.argv[1]).resolve(strict=True), Path(sys.argv[2]).read_text().strip(), "--rollback" in sys.argv)
