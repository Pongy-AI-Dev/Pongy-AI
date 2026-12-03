# Firestore SQLite recovery

This is an encrypted, versioned backup layer for the existing SQLite database. It is not a replacement SQL engine: the application continues to use SQLite, while Firestore stores encrypted snapshots so a fresh Render Free instance can restore the database before opening it.

## Required Render environment variables

Set these directly in the Render service's Environment page; never commit them or paste them into chat:

- `FIRESTORE_SQLITE_BACKUP_ENABLED=true`
- `FIRESTORE_BACKUP_SERVICE_ACCOUNT_JSON`: complete Google service-account JSON. The service account needs Firestore access to the project's `(default)` database (Cloud Datastore User is sufficient for document reads/writes/deletes).
- `FIRESTORE_BACKUP_ENCRYPTION_KEY`: a separately generated random secret of at least 32 characters. Keep a second copy in a password manager; losing it makes backups unrecoverable.
- `JWT_SECRET`, `SESSION_SECRET`, and `HISTORY_ENCRYPTION_KEY`: stable secrets, configured separately in Render.

The backup service account must belong to the same Firebase/Google Cloud project as `FIREBASE_PROJECT_ID`. Firestore Security Rules do not replace IAM for service-account requests; grant only the required database access.

## Behavior

- A backup is encrypted with AES-256-GCM before leaving the server.
- Encrypted bytes are split into Firestore documents below the document size limit.
- A manifest is written last and contains the SHA-256 digest of the original SQLite file.
- Restore verifies the authentication tag, exact byte count and SHA-256 digest before writing the database file.
- Three recent snapshots are retained; incomplete uploads are not published as manifests.
- The snapshot interval is five minutes. This reduces data loss risk but does not guarantee zero data loss; writes since the latest completed snapshot may be lost after an abrupt termination.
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
