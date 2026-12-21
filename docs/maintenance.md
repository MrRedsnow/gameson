# Ubuntu backups and data retention

The [Ubuntu setup](../scripts/setup-ubuntu.sh) installs the maintenance job and
enables its systemd timer. It takes an encrypted snapshot of an existing
installation before migration. On a new server the first snapshot runs at the
next scheduled time. Running the usual update command again reuses the key.

## Protect the recovery key

Setup creates `/etc/gameson-backup/identity.age` and stores encrypted archives
under `/var/backups/gameson/`. Both directories are accessible only to root.
Store a separate offline copy of the identity in your password manager or
another secure vault. Keep an encrypted archive on a different machine if you
need recovery after a disk failure. The default installation keeps everything
on the same server. It sends no player data to a backup provider.

The local identity lets the job verify each archive by decrypting it in full.
A server administrator with access to the identity can read the backups. Do not
put the key in Git, an archive, the service user's home or a support ticket.
If the key is missing while archives exist, setup stops. Restore the original
key as root with mode `0600` before updating again.

## Check the job

The timer runs daily at **04:15 UTC** and catches up after downtime. Maintenance
and deployment share a lock. Normal nightly maintenance leaves Gameson online.

```bash
sudo systemctl list-timers gameson-maintenance.timer
sudo journalctl -u gameson-maintenance.service -n 30 --no-pager
sudo ls -lh /var/backups/gameson
```

To run the same backup **and expiration** immediately, use
`sudo systemctl start gameson-maintenance.service`. A successful journal entry
includes the archive path and confirmation that retention checks completed.
Check failed units with `sudo systemctl --failed`. Resolve disk, permission,
key or SQLite errors and rerun the job. A failed backup prevents expiration
and rotation for that run.

The [job](../scripts/gameson-maintenance.py) reads each SQLite database under
the service account. SQLite's [VACUUM INTO](https://www.sqlite.org/lang_vacuum.html#vacuuminto)
takes a consistent copy including committed WAL changes and omits deleted rows.
D1 contains the accounts and all persistent game tables except BAINTPALL.
Its live rooms and the other games' Durable Object timers are separate SQLite
files. Each file has its own snapshot time. An online snapshot may capture
those timers slightly before or after a particular move.

Each temporary SQLite copy passes an integrity check and is removed after
streaming into the compressed archive. The job encrypts with
[age](https://github.com/FiloSottile/age), verifies decryption, then publishes
the finished file by renaming it. The job rotates local archives after 14 days
following a successful backup. It excludes caches, credentials from the server
configuration and the application itself. Protect those settings separately.

## Expiration rules

On the nightly run, after verification, the job deletes the following data.

- Expired sessions, login states, provider photo URLs and rate limits.
- Unclaimed Catan wins at least 365 days old. Skipped-win counts decrease
  accordingly. Account wins are preserved.
- Inactive Catan, HIVE, CORE BALL and Stadt Land Fluss lobbies after seven days.
- Imposter and Werwolf lobbies after 12 hours of inactivity or 30 minutes after
  results, along with associated seats, roles, votes and other round data.
- Expired BAINTPALL directory entries. The room's own two-hour alarm removes
  empty rooms.
- Obsolete discovery hashes in inactive lobbies.

The D1 changes run in a single transaction. In-app expiration checks still
apply between maintenance runs. An encrypted archive from before a deletion
can contain that data until rotation. Apply the same retention limit to any
separate copies you keep.

## Restore an archive

Keep the site offline to visitors while restoring. Use the same or a newer
version of age than the one that generated the key. Restore the application
checkout and any separate login configuration first. The commands below use the
default `gameson` service account and `/var/lib/gameson` data path.

Start a root Bash shell with `sudo -i`. Set `archive` to the chosen trusted file
and check the archive in an empty staging directory. The final command verifies
each recovered database using the installed snapshot code without changing
live data.

```bash
set -euo pipefail
umask 077
archive=/var/backups/gameson/gameson-YYYYMMDDTHHMMSSffffffZ.tar.gz.age
stage=$(mktemp -d /var/lib/gameson-restore.XXXXXXXX)
chown gameson:gameson "$stage"
age -d -i /etc/gameson-backup/identity.age "$archive" |
  runuser -u gameson -- tar -xzf - --no-same-owner --keep-old-files -C "$stage"
runuser -u gameson -- /usr/bin/python3 -I /usr/local/lib/gameson/maintenance.py "$stage" snapshot >/dev/null
```

Current snapshots contain `v3/do/d1/D1Database/<id>.sqlite`. The pre-migration
snapshot uses `v3/d1/miniflare-D1DatabaseObject/<id>.sqlite`. Both layouts
include any existing game namespaces under `v3/do/gameson-pwa-*`. Replace
the whole `v3` tree together so old WAL files cannot be replayed against a
restored database.

Keep the same shell open. Stop the timer, wait for the maintenance lock,
stop Gameson and retain the current state in a separate directory for rollback.

```bash
systemctl stop gameson-maintenance.timer
exec 9>/run/gameson-maintenance.lock
flock -w 1800 9
systemctl stop gameson.service
previous=$(mktemp -d /var/lib/gameson-previous.XXXXXXXX)
if [[ -d /var/lib/gameson/v3 ]]; then
  mv /var/lib/gameson/v3 "$previous/v3"
fi
mv "$stage/v3" /var/lib/gameson/v3
rmdir "$stage"
exec 9>&-
```

Run the usual setup command. It migrates a legacy archive, starts Gameson
and re-enables the timer. Run the maintenance service once before reopening
the site. Check account deletions and visibility changes since the snapshot,
invalidate restored sessions and login states and reapply any subsequent
deletions or restrictions. Verify a login and a private game. Once verified,
remove the temporary plaintext rollback directory recorded in `$previous`.
If verification fails, stop the timer and service again and move the preserved
tree back into place under the same lock before rerunning setup.

For a local test against disposable databases, run
`node --test tests/maintenance.test.mjs`. Install `age` and `age-keygen` to
include the encryption and recovery test.
