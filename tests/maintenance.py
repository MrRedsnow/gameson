"""Use a disposable migration fixture, never a developer's Wrangler state."""

import importlib.util
import io
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
import time
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "gameson-maintenance.py"
spec = importlib.util.spec_from_file_location("maintenance", SCRIPT)
job = importlib.util.module_from_spec(spec)
spec.loader.exec_module(job)
NOW = 1_800_000_000_000
WEEK = 7 * job.DAY
YEAR = 365 * job.DAY
OLD = "v3/d1/miniflare-D1DatabaseObject"
NEW = "v3/do/d1/D1Database"


class MaintenanceTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.data = self.root / "state"
        self.path = self.data / NEW / ("a" * 64 + ".sqlite")
        self.path.parent.mkdir(parents=True)
        self.db = sqlite3.connect(self.path)
        self.addCleanup(self.db.close)
        self.db.execute("PRAGMA journal_mode = wal")
        for migration in sorted((ROOT / "drizzle").glob("*.sql")):
            self.db.executescript(migration.read_text())
        self.db.execute("INSERT INTO accounts VALUES ('member','hash','Member',NULL)")
        self.db.commit()

    def clean(self):
        with patch.object(time, "time_ns", return_value=NOW * 1_000_000):
            job.cleanup(self.data)

    def test_guest_expiry_keeps_credited_wins_and_corrects_skip_counts(self):
        self.db.executemany("INSERT INTO catan_wins VALUES (?,?,?,?)", [
            ("credited", "member", None, NOW - 2 * YEAR),
            ("old", None, "A", NOW - YEAR),
            ("kept", None, "A", NOW - YEAR + 1),
            ("new", None, "A", NOW),
            ("gone", None, "B", NOW - YEAR - 1),
            ("only_old_skipped", None, "C", NOW - YEAR),
            ("unseen", None, "C", NOW),
        ])
        self.db.executemany("INSERT INTO catan_guest_skips VALUES (?,'member',?)",
                            [("A", 2), ("B", 1), ("C", 1)])
        for when in (NOW, NOW + 1):
            self.db.execute("INSERT INTO account_sessions VALUES (?, 'member', ?)", (str(when), when))
            self.db.execute("INSERT INTO rate_limits VALUES (?,1,?)", (str(when), when))
            self.db.execute("INSERT INTO social_login_states VALUES (?, 'steam', ?)", (str(when), when))
        self.db.execute("INSERT INTO initial_photos VALUES ('member','google','temporary-url',?)", (NOW,))
        self.db.commit()
        self.clean()
        self.clean()
        self.assertEqual(self.db.execute("SELECT game_id FROM catan_wins ORDER BY game_id").fetchall(),
                         [("credited",), ("kept",), ("new",), ("unseen",)])
        self.assertEqual(self.db.execute("SELECT * FROM catan_guest_skips").fetchall(), [("A", "member", 1)])
        self.assertFalse(self.db.execute("SELECT * FROM initial_photos").fetchall())
        for table in ("account_sessions", "social_login_states", "rate_limits"):
            self.assertEqual(self.db.execute(f"SELECT expires_at FROM {table}").fetchall(), [(NOW + 1,)])

    def test_game_retention_and_active_rows(self):
        db = self.db
        games = ["catan_lobbies", "core_ball_lobbies", "slf_lobbies", "hive_lobbies"]
        for table in games:
            extra = ",settings" if table in ("core_ball_lobbies", "slf_lobbies") else ""
            value = ",'{}'" if extra else ""
            for name, when in (("old", NOW - WEEK - 1), ("kept", NOW - WEEK), ("active", NOW)):
                db.execute(f"""INSERT INTO {table}
                    (id,name,normalized_name,host_player_id,network_hash,created_at,updated_at{extra})
                    VALUES(?,?,?,'1','network',0,?{value})""", (name, name, name, when))
        for table, field in (("lobbies", "finished_at"), ("werewolf_lobbies", "phase_started_at")):
            for name, status, end, updated in (("old", "waiting", NOW, NOW - 13 * job.HOUR),
                                               ("result", "results", NOW - job.HOUR, NOW),
                                               ("recent", "results", NOW - 120000, NOW)):
                db.execute(f"""INSERT INTO {table}
                    (id,name,normalized_name,host_player_id,network_hash,created_at,updated_at,{field},status)
                    VALUES(?,?,?,'1','network',0,?,?,?)""", (name, name, name, updated, end, status))
        db.execute("INSERT INTO rounds VALUES('round','result',1,'results','a','b',0)")
        db.execute("INSERT INTO players VALUES('player','result','p','p','secret',0,0,0,0)")
        db.execute("INSERT INTO assignments VALUES('round','player','imposter','a')")
        db.execute("INSERT INTO votes VALUES('round','player','player',0)")
        db.execute("INSERT INTO custom_pairs VALUES('pair','result','a','b','family',0)")
        db.execute("INSERT INTO werewolf_votes VALUES('old',1,1,'day','p','p',0,1)")
        db.commit()
        directory = self.data / "v3/do/gameson-pwa-BaintpallRoom" / ("b" * 64 + ".sqlite")
        directory.parent.mkdir(parents=True)
        listing = sqlite3.connect(directory)
        self.addCleanup(listing.close)
        listing.execute("CREATE TABLE lobby_directory (expires_at INTEGER)")
        listing.executemany("INSERT INTO lobby_directory VALUES(?)", [(NOW,), (NOW + 1,)])
        listing.commit()
        self.clean()
        for table in games:
            self.assertEqual(db.execute(f"SELECT id,network_hash FROM {table} ORDER BY id").fetchall(),
                             [("active", "network"), ("kept", "")])
        for table in ("lobbies", "werewolf_lobbies"):
            self.assertEqual(db.execute(f"SELECT id FROM {table}").fetchall(), [("recent",)])
        for table in ("rounds", "players", "assignments", "votes", "custom_pairs", "werewolf_votes"):
            self.assertFalse(db.execute(f"SELECT * FROM {table}").fetchall())
        self.assertEqual(listing.execute("SELECT * FROM lobby_directory").fetchall(), [(NOW + 1,)])

    def test_unexpected_schema_rolls_back_expirations(self):
        self.db.execute("INSERT INTO rate_limits VALUES ('stale',1,0)")
        self.db.execute("DROP TABLE players")
        self.db.commit()
        with self.assertRaises(sqlite3.OperationalError):
            self.clean()
        self.assertEqual(self.db.execute("SELECT key FROM rate_limits").fetchall(), [("stale",)])

    def test_snapshots_include_wal_and_durable_objects_without_caches(self):
        for folder in ("gameson-pwa-CoreBallLobbyLive", "gameson-pwa-CatanLobbyLive",
                       "gameson-pwa-BaintpallRoom", "cache"):
            path = self.data / "v3/do" / folder
            path.mkdir()
            sqlite3.connect(path / "metadata.sqlite").close()
        output = io.BytesIO()
        job.snapshot(self.data, output)
        with tarfile.open(fileobj=io.BytesIO(output.getvalue()), mode="r:gz") as archive:
            members = archive.getnames()
            self.assertEqual(len(members), 4)
            self.assertFalse(any("cache" in path for path in members))
            restored = self.root / "restored.sqlite"
            restored.write_bytes(archive.extractfile(self.path.relative_to(self.data).as_posix()).read())
            self.assertTrue(all(info.mode == 0o600 for info in archive))
        db = sqlite3.connect(restored)
        self.addCleanup(db.close)
        self.assertEqual(db.execute("SELECT name FROM accounts").fetchall(), [("Member",)])

    def test_legacy_and_new_paths_are_exclusive(self):
        legacy = self.data / OLD / self.path.name
        legacy.parent.mkdir(parents=True)
        sqlite3.connect(legacy.parent / "metadata.sqlite").close()
        self.assertEqual(job.databases(self.data)[0], self.path)
        self.db.close()
        shutil.copyfile(self.path, legacy)
        with self.assertRaises(ValueError):
            self.clean()
        self.path.unlink()
        self.assertEqual(job.databases(self.data)[0], legacy)
        job.snapshot(self.data, io.BytesIO())
        legacy.unlink()
        legacy.symlink_to(self.root / "elsewhere")
        with self.assertRaises(ValueError):
            self.clean()

    @unittest.skipUnless(shutil.which("age") and shutil.which("age-keygen"), "Install age to test encryption")
    def test_encrypted_round_trip_and_rotation_require_success(self):
        key = self.root / "identity.age"
        archives = self.root / "archives"
        archives.mkdir()
        subprocess.run(["age-keygen", "-o", key], stderr=subprocess.DEVNULL, check=True)
        old = archives / "gameson-20200101T010000000000Z.tar.gz.age"
        old.write_bytes(b"old")
        os.utime(old, (0, 0))
        other = archives / "unrelated.tar.gz.age"
        other.write_bytes(b"keep")
        os.utime(other, (0, 0))
        worker = [sys.executable, "-I", "-c",
                  "import runpy,sys,pathlib; runpy.run_path(sys.argv[1])['snapshot'](pathlib.Path(sys.argv[2]),sys.stdout.buffer)",
                  str(SCRIPT), str(self.data)]
        with patch.object(job, "ARCHIVES", archives), patch.object(job, "IDENTITY", key):
            with self.assertRaises(RuntimeError):
                job.backup([sys.executable, "-c", "raise SystemExit(1)"], {})
            self.assertCountEqual(archives.iterdir(), [old, other])
            job.backup(worker, {})
        self.assertFalse(old.exists())
        self.assertTrue(other.exists())
        encrypted, = archives.glob("gameson-*.age")
        self.assertTrue(encrypted.read_bytes().startswith(b"age-encryption.org/"))
        restored = subprocess.check_output(["age", "-d", "-i", key, encrypted])
        with tarfile.open(fileobj=io.BytesIO(restored), mode="r:gz") as archive:
            self.assertIn(self.path.relative_to(self.data).as_posix(), archive.getnames())


if __name__ == "__main__":
    unittest.main()
