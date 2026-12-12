# Cloud history encryption

**Current release line: Pongy AI 0.29.5.**

Pongy AI encrypts Firestore history payloads on the server before writing them to Firestore.

- Cipher: AES-256-GCM.
- Each write uses a fresh 96-bit random IV and an authentication tag.
- The Firebase user ID is authenticated as additional data, so ciphertext cannot be moved between accounts and still decrypt.
- Chat titles, message bodies, saved preferences, file metadata and chunk payloads are inside the encrypted JSON field. The Firestore `updated_at` index remains outside the ciphertext for sorting.
- Older plaintext records remain readable and are lazily rewritten in encrypted form when a user reads or lists them.
- A corrupted tag, wrong account ID or wrong key fails closed; it is never treated as an empty chat.

## Key storage and recovery

The history key must remain stable across restarts and deployments. Its storage depends on the configured backup mode:

- **When Firestore SQLite backup is enabled** (`FIRESTORE_SQLITE_BACKUP_ENABLED=true`), startup loads or initializes the `pongySystem/pongyHistoryEncryptionKey` document. The history key is wrapped with AES-256-GCM using a key derived from `FIRESTORE_BACKUP_ENCRYPTION_KEY`; only the encrypted envelope is stored in Firestore. Startup authenticates and decrypts that envelope before opening the database. If an explicit `HISTORY_ENCRYPTION_KEY` is configured, it must match the key already stored in Firestore or startup fails closed.
- **When Firestore backup mode is disabled**, a generated history key is stored in the protected auth-secrets file beside the database. That file and the database path must be on persistent storage; a Render Free ephemeral filesystem cannot preserve it across instance replacement.

Keep `FIRESTORE_BACKUP_ENCRYPTION_KEY` stable and backed up separately. Losing it makes the wrapped history key and encrypted SQLite snapshots unrecoverable. Do not rotate either encryption key without a planned migration and verification of existing history and snapshots.

See the [Firestore SQLite backup and recovery runbook](../operations/FIRESTORE-SQLITE-BACKUP.md) for environment requirements, restore verification and retention behavior.

## Important limits

This is application-layer encryption at rest, not end-to-end encryption: the server decrypts data to serve the signed-in user and the selected AI provider receives the prompt needed to generate a reply. Browser caches, local SQLite, logs, backups and external provider copies are separate data stores. Provider retention and training terms vary; do not promise universal zero retention or no training.

Numeric tokenizer IDs are not encryption and are not used as a substitute for cryptographic protection.
