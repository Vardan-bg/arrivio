# Production backups

The production database remains managed Supabase (PostgreSQL 17). This utility
installs client tools on the API VPS, not another database server.

## Scope and destination

`scripts/production-backup.mjs` exports `public`, `auth`, `storage` and
`supabase_migrations` from a PostgreSQL repeatable-read snapshot. The same snapshot
provides the Storage object inventory and critical-table row counts. Actual Storage
file contents are downloaded separately, with byte-size checks and SHA-256 hashes.
The archive also includes `/etc/attndio/api.env`, preserving encryption/JWT secrets.
Database schema and data are copied; ownership/ACLs are omitted for portability.
Managed roles, installed extensions and Supabase services must exist at restoration.

The archive is encrypted by Restic before upload to the private R2 Standard bucket
`attndio-backups`, prefix `production`. The Western Europe location is a placement
hint, not a contractual EU jurisdiction guarantee. Use a dedicated account-owned
S3 credential with Object Read & Write access only to this bucket.

Server credentials live in root-only `/etc/attndio/backup.env` and
`/etc/attndio/backup-password`. Keep the encryption password independently in the
operator's password manager. Losing it makes the encrypted backups unrecoverable.
Source staging files are root-only and removed after each run. No secret values
belong in this repository, email alerts or logs.

## Capacity and retention

- Count physical bytes across the dedicated bucket, including Restic metadata.
- Start cleanup at **5,000,000,000 bytes**, half the 10 GB Standard free allowance.
- Delete oldest eligible snapshots through **Restic forget + prune**, remeasuring
  physical storage after every deletion, until below **4,500,000,000 bytes**.
- Protect the newest verified snapshot for each of the last **seven backed-up UTC
  days**. Extra manual runs on one day do not displace earlier daily restore points.
- Before uploading, reserve source size plus 10% plus 64 MiB and refuse a projected
  total of **8,000,000,000 bytes** or more. Stop and alert if protected snapshots
  prevent adequate cleanup. Limit the source export to 2 GB by default.
- Mark a snapshot verified only after Restic's integrity check and a full remote
  download whose SHA-256 matches the source archive.
- Keep snapshots below the threshold; seven is the minimum daily history, not a
  command to delete extra usable history immediately.

Do not configure an R2 object-expiration rule on this repository: Restic snapshots
share encrypted chunks, so deleting objects by age can corrupt retained snapshots.
Only the dedicated test prefix is purged directly after an integration test.

These guards control this writer and bucket, not account-wide Cloudflare billing.
Other credentials/products, concurrent writers and billing/request charges are not
covered by a hard provider spending cap. Review account usage and configure budget
notifications separately. The 5 GB threshold leaves headroom; free operation is not
an unconditional guarantee. R2 remains a usage-billed subscription.

## Install and operations

Required tools: Node 22, PostgreSQL 17 client, Restic and rclone. The app's existing
`postgres` package is loaded from `/opt/attndio/current/backend/node_modules`.
Install PostgreSQL clients from the official PGDG repository when Ubuntu's default
client is older. Install only `postgresql-client-17`, not `postgresql-17`.

Stage the scripts and units, then run `scripts/ops/install-backup.mjs` as root with
three protected input file paths: S3 Access Key ID, S3 Secret Access Key, and a
16+ character backup password. It creates root-owned config and code, removes the
uploaded credential inputs, and leaves timers disabled until initial proof passes.
It refuses to overwrite an existing password/config. Review an existing installation
before updating it; copy reviewed code separately without replacing its secrets.

Initialize once:

```sh
sudo node --env-file=/etc/attndio/api.env --env-file=/etc/attndio/backup.env \
  /opt/attndio/ops/backup/production-backup.mjs init
sudo systemctl daemon-reload
sudo systemctl start attndio-backup.service
```

After a successful first backup and restore proof:

```sh
sudo systemctl enable --now attndio-backup.timer attndio-backup-watchdog.timer
systemctl list-timers 'attndio-backup*'
```

The daily timer runs at **02:15 UTC + up to 10 minutes jitter** and catches missed
runs after reboot. `flock` prevents overlapping timer/manual jobs; Restic repository
locks remain enabled. An independent hourly timer checks the last success; failure
or staleness over **30 hours** sends a Resend message to the configured working
mailbox, deduplicated to one message per UTC day. The existing UptimeRobot API check
covers complete VPS/API outages. The watchdog itself runs on the same VPS, so it
does not prove its own availability or replace independent worker heartbeats.

Read `/var/lib/attndio-backup/status.json` and the service journal for status.
To stop future backups without deleting recovery points, disable the two timers.

## Verification and recovery

Focused policy tests: `node --test scripts/tests/backup-retention.test.mjs`.
The explicit R2 integration test `scripts/ops/test-backup-retention.mjs` creates nine
random, dated snapshots under a unique `retention-test-*` prefix. It sets an
artificial quota whose halfway point is below the actual test data size, proves
oldest-snapshot deletion, preservation of seven daily snapshots and exact plaintext
recovery, then purges that test prefix. It never points at `production`. Its dated
proof is saved to `/var/lib/attndio-backup/retention-test-proof.json`.

To recover, load the same repository credentials and encryption password and use
`restic dump <verified-snapshot-id> /attndio.tar` to a private local file. Extract it
into an empty scratch directory. Check the manifest's database and Storage hashes.
Restore the database using PostgreSQL 17 `pg_restore` into an **isolated** Supabase
environment with the required roles/extensions, never the production connection.
Restore Storage file contents using `manifest.json`'s bucket/name mapping. Preserve
the archived attendance encryption and JWT keys. Verify critical-table counts and
encrypted-field readability, and record date, RTO/RPO and failures. The automatic
archive roundtrip is not a substitute for this database/application restore drill.

Storage downloads are not a cross-service transaction: an object changed in place
during the run can fail its size check, and a same-size change may be captured after
the database snapshot. Immutable/versioned object keys are preferable. Backups are
daily recovery points (up to roughly one day's data loss), not PITR.

## Live proof — 2026-11-07

- R2 threshold test: artificial quota 2,377,380 bytes; halfway trigger 1,188,690;
  measured before 1,188,691 and after 1,054,947 bytes. One oldest snapshot removed,
  eight snapshots retained, seven daily recovery points protected. Restored random
  fixture hash matched; the disposable prefix was purged.
- Production archive: 1,382,400 bytes, including one Storage object. Two encrypted
  verified snapshots used 550,511 physical R2 bytes at verification time.
- The archive downloaded from R2 restored into the separate local database
  `attndio_restore_20261107_b`. Counts matched for profiles (1), organizations (0),
  queues (0), tickets (0), payment intents (0), email log (1), language resources (0).
  The database archive and recovered Storage object hashes matched.
- PostgreSQL replay and count verification took 5.04 seconds, excluding archive
  transfer, provisioning and application checks; this is not a full disaster RTO.
  Source snapshot archive timestamp: 2026-11-07T13:04:47.715Z.
- Archived attendance encryption and JWT keys matched the production keys. The
  restored backend accepted administrator login and admin access (both 200), with
  outbound delivery and live bot workers disabled. A synthetic ciphertext stored
  in the scratch database roundtripped with the archived attendance key. There
  were no real attendance records in production to verify.
- Daily and hourly timers are enabled. The healthy-state watchdog passed; a
  separate empty test state triggered a stale-backup email, and the operator
  confirmed its arrival at the working mailbox. Production status stayed healthy.
- A scratch restore starts from an empty database with required extension schemas.
  Drop its empty default `public` schema before replay. Do not use `--clean` against
  absent managed schemas: even `--if-exists` can fail on their table constraints.
  Never apply these scratch-only steps to a populated or production database.

The full O12 gate still includes independent worker heartbeats, broader Sentry
alert-routing evidence and repeat restore drills as real data accumulates.
