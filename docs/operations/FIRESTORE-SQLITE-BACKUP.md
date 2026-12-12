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
- Three recent snapshots are retained; incomplete uploads are not published as manifests.
- The snapshot interval is five minutes. This reduces data loss risk but does not guarantee zero data loss; writes since the latest completed snapshot may be lost after an abrupt termination.
- After upload, the service logs a safe `snapshot_created` event containing only the snapshot ID, byte count, part count and SHA-256. At startup and at least daily, it downloads the latest snapshot, decrypts it, validates its ID and SHA-256, then logs `snapshot_verified`; verification failures are logged as errors and are not reported as successes.
- Firestore quotas and storage limits apply. Large databases or frequent snapshots may exceed the free quota.

## Critical first-deployment warning

Do not deploy this feature to an existing Render Free service until a complete first snapshot of its *currently running* SQLite database has been uploaded and verified. Render Free's filesystem is ephemeral; a deploy can replace the instance and its local database before the new backup code gets a chance to run. The first snapshot must therefore be captured from the currently running instance or by exporting its database before the first deployment. Never enable automatic restore against an empty Firestore backup collection until this migration is complete.

## Manual backup and restore

With the required environment variables configured in a trusted environment:

- Create a snapshot of an accessible SQLite database: `node scripts/firestore-sqlite-backup.mjs backup [database-path]`
- Restore into a missing database path: `node scripts/firestore-sqlite-backup.mjs restore [database-path]`

The restore command refuses to overwrite a non-empty database. Do not copy a live SQLite database file without its WAL state; use SQLite's online backup API or take the source offline and checkpoint it first.

## Recovery

A missing local database can be restored from the newest verified Firestore snapshot before the application opens SQLite. Existing non-empty databases are never overwritten. Keep the encryption key and service-account credentials outside the repository.


## Production verification completed 2026-12-11

The production deploy restored a previously verified 528,384-byte Firestore SQLite snapshot before opening the database. The backup verifier then logged `snapshot_verified` for the retrieved snapshot, including a SHA-256 digest. A subsequent five-minute cycle logged `snapshot_created` for a new 528,384-byte encrypted snapshot. This confirms live restore/startup and upload behavior; it is not a separate scratch-database disaster-recovery drill.


## Post-merge production check 2026-12-12

The PR #62 merge commit `458b90e7dde2ad57914e4cb0a8a36a686c285326` reached Render `live` at `2026-12-12T09:10:54Z`. The next scheduled production backup logged `snapshot_created` at `2026-12-12T09:15:51Z`: 528,384 bytes, two parts, SHA-256 `5063e41cbe7edc7dccbaa7379aa370b994a0ac3566072239e05f7e0098e9cd6c`. This confirms a new encrypted snapshot upload after the deploy. A separate `snapshot_verified` event was not present in the inspected post-deploy log window, so this check does not claim a new startup restore/read-back verification. A restore into an isolated scratch database remains outstanding.
