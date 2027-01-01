# Firestore SQLite recovery

This is an encrypted, versioned backup layer for the existing SQLite database. It is not a replacement SQL engine: the application continues to use SQLite, while Firestore stores encrypted snapshots so a fresh Render Free instance can restore the database before opening it.

## Required Render environment variables

Set these directly in the Render service's Environment page; never commit them or paste them into chat:

- `FIRESTORE_SQLITE_BACKUP_ENABLED=true`
- `FIRESTORE_BACKUP_SERVICE_ACCOUNT_JSON`: complete Google service-account JSON. The service account needs Firestore access to the project's `(default)` database (Cloud Datastore User is sufficient for document reads/writes/deletes).
- `FIRESTORE_BACKUP_ENCRYPTION_KEY`: a separately generated random secret of at least 32 characters. Keep a second copy in a password manager; losing it makes backups unrecoverable.
- `JWT_SECRET` and `SESSION_SECRET`: stable secrets, configured separately in Render.
- `HISTORY_ENCRYPTION_KEY` may remain unset: Pongy generates it on first startup and stores an AES-256-GCM encrypted copy in Firestore, wrapped by `FIRESTORE_BACKUP_ENCRYPTION_KEY`. On later starts it restores the same key before opening history. If an explicit Render value is set later, it must exactly match the stored key. Never rotate `FIRESTORE_BACKUP_ENCRYPTION_KEY` without first migrating the wrapped key and all snapshots.

The backup service account must belong to the same Firebase/Google Cloud project as `FIREBASE_PROJECT_ID`. Firestore Security Rules do not replace IAM for service-account requests; grant only the required database access.

## Persistent history encryption key

When Firestore backup mode is enabled, startup initializes a dedicated `pongySystem/pongyHistoryEncryptionKey` document. The generated history key is encrypted with AES-256-GCM using a key derived from `FIRESTORE_BACKUP_ENCRYPTION_KEY`; only the encrypted envelope is stored in Firestore. Startup retrieves and authenticates this envelope before the app begins using encrypted history. A conflicting explicit `HISTORY_ENCRYPTION_KEY` or an incorrect wrapping key causes startup to fail closed.

This protects the key across Render Free restarts after the first successful initialization. It does not recover an older key that was already lost before initialization. The first successful run must still have access to the existing local secrets file or the original explicit environment key. Keep `FIRESTORE_BACKUP_ENCRYPTION_KEY` in Render and in a separate secure backup; losing it makes the stored history key and SQLite snapshots unrecoverable.

## Behavior

- A backup is encrypted with AES-256-GCM before leaving the server.
- Encrypted bytes are split into Firestore documents below the document size limit.
- A manifest is written last and contains the SHA-256 digest of the original SQLite file.
- Restore verifies the authentication tag, exact byte count and SHA-256 digest before writing the database file.
- Three recent rolling snapshots are retained, providing short-term recovery points. Existing snapshots without a retention label are treated as rolling snapshots for backward compatibility.
- After the two-tier backup update is deployed, one daily snapshot is created when the latest daily point is at least 24 hours old. The seven newest daily snapshots are retained, providing approximately seven days of historical database recovery points in addition to the rolling window.
- Rolling snapshots run every five minutes while the server process is awake. Render Free may suspend an idle service, so this interval is not a promise of continuous execution or zero data loss; startup immediately creates a fresh rolling snapshot and catches up a missing daily point.
- Every new snapshot is read back from Firestore and decrypted before retention cleanup is allowed. The service validates the persisted manifest, authentication tag, exact byte count, SQLite file signature and SHA-256 digest before any older recovery point can be pruned.
- The service also verifies the latest rolling snapshot at startup and at least daily. Each daily point is independently verified before it is reported as successful. Safe logs contain snapshot IDs, retention tier, byte count, part count and checksum, not user content or encryption credentials.
- Firestore quotas and storage limits apply. The 100 MiB per-database safety limit is enforced; large databases or frequent snapshots can exceed free quotas.

## Critical first-deployment warning

For the initial enablement of Firestore backup on a Render Free service, do not deploy until a complete first snapshot of its *currently running* SQLite database has been uploaded and verified. Render Free's filesystem is ephemeral; a deploy can replace the instance and its local database before the new backup code gets a chance to run. The first snapshot must therefore be captured from the currently running instance or by exporting its database before enabling automatic restore.

For an upgrade to an already enabled backup service, preserve `FIRESTORE_BACKUP_ENCRYPTION_KEY`, the service-account configuration and the existing verified Firestore snapshots. The new code treats older manifests without a retention label as rolling snapshots; it does not require re-encrypting existing recovery points. Do not rotate the encryption key as part of this retention update. Confirm at least one current snapshot can be downloaded and verified before rollout.

## Manual backup and restore

With the required environment variables configured in a trusted environment:

- List retained recovery points: `node scripts/firestore-sqlite-backup.mjs list`
- Create an immediate rolling snapshot: `node scripts/firestore-sqlite-backup.mjs backup [database-path] rolling`
- Create a daily recovery point: `node scripts/firestore-sqlite-backup.mjs backup [database-path] daily`
- Restore the newest verified snapshot into a missing database path: `node scripts/firestore-sqlite-backup.mjs restore [database-path]`
- Restore one selected snapshot into a missing database path: `node scripts/firestore-sqlite-backup.mjs restore [database-path] [snapshot-id]`

The restore command refuses to overwrite a non-empty database, even when a snapshot ID is specified. To roll back a database deliberately, preserve the current database first, restore to a separate empty path, validate the restored content, and perform a separately approved cutover. Do not copy a live SQLite database file without its WAL state; use SQLite's online backup API or take the source offline and checkpoint it first.

These snapshots cover the SQLite database and the records stored inside it; they are not copies of the Git repository, application binaries, Render configuration or third-party provider data. Source-code versions are retained by Git history. Database snapshots do not automatically roll application code backward.

## Recovery

A missing local database can be restored from the newest verified Firestore snapshot before the application opens SQLite. Existing non-empty databases are never overwritten. Keep the encryption key and service-account credentials outside the repository.



## Isolated local SQLite restore regression drill — 2027-01-01

tests/firestore-sqlite-backup.test.js now exercises a genuine SQLite round trip using only synthetic data and a mock Firestore REST endpoint. The test creates a temporary SQLite database, inserts sample rows, takes the online SQLite backup, runs encrypted upload/read-back verification against the fixture, restores to a separate missing path, opens the restored database with SQLite, runs PRAGMA integrity_check, and compares the stored rows. It also confirms that a second restore refuses to overwrite the existing database.

This is an isolated application/storage-contract regression test, not a live Firestore emulator or real-project drill. It does not validate production IAM, service-account permissions, project quotas, or real network access. A separate non-production Firebase project/emulator verification remains outstanding; never use production secrets or restore over the live database to satisfy that check.


## Production verification completed 2026-12-11

The production deploy restored a previously verified 528,384-byte Firestore SQLite snapshot before opening the database. The backup verifier then logged `snapshot_verified` for the retrieved snapshot, including a SHA-256 digest. A subsequent five-minute cycle logged `snapshot_created` for a new 528,384-byte encrypted snapshot. At that verification point, production used the earlier three-rolling-snapshot retention policy; the seven-daily-point tier in this runbook is introduced by this follow-up and must not be described as production-active until the update is deployed and verified. This confirms live restore/startup and rolling upload behavior; it is not a separate scratch-database disaster-recovery drill.

## Post-merge production check 2026-12-12

The PR #62 merge commit 458b90e7dde2ad57914e4cb0a8a36a686c285326 reached Render live at 2026-12-12T09:10:54Z. The next scheduled production backup logged snapshot_created at 2026-12-12T09:15:51Z: 528,384 bytes, two parts, SHA-256 5063e41cbe7edc7dccbaa7379aa370b994a0ac3566072239e05f7e0098e9cd6c. This confirms a new encrypted snapshot upload after the deploy. A separate snapshot_verified event was not present in the inspected post-deploy log window, so this check does not claim a new startup restore/read-back verification. A restore into an isolated scratch database remains outstanding.
