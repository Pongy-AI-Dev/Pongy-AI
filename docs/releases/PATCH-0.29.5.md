# Pongy AI 0.29.5 — Firestore backup retention follow-up

Updated: 2026-12-12
Application version remains **0.29.5**. This follow-up changes server-side backup retention and recovery tooling; it does not change Windows or Android binaries.

## Backup and recovery changes

- Retain three recent rolling SQLite snapshots and seven daily recovery points in Firestore.
- Preserve backward compatibility: snapshots created before the retention label existed are treated as rolling points.
- Read the persisted manifest and encrypted parts back from Firestore, decrypt with AES-256-GCM, and verify the SQLite signature, exact byte count and SHA-256 before pruning any previous recovery point.
- If read-back verification fails, do not prune older snapshots; best-effort remove only the failed new manifest and its parts.
- Refuse a caller-supplied snapshot ID that already exists.
- Add a CLI to list retained points and restore the newest or a selected point into a missing database path. Restore never overwrites an existing database.
- Keep source-code rollback separate: Git history retains project versions; Firestore snapshots contain SQLite application data, not source code, installers or Render configuration.

## Production rollout status

Production logs from 2026-12-12 confirm that the currently deployed service creates and verifies five-minute rolling snapshots. At that time the deployed code retained three rolling points. The seven-daily-point retention policy and selected-snapshot CLI become production-active only after this follow-up is deployed and verified.

The service runs its schedule only while the process is awake. Render Free can suspend an idle service, so five-minute snapshots do not mean continuous execution or zero data loss. Preserve the existing FIRESTORE_BACKUP_ENCRYPTION_KEY and service-account configuration during rollout; existing snapshots are compatible and do not need to be re-encrypted.

## Verification scope

This follow-up is not a disaster-recovery certification. A separate scratch-database restore drill remains required after deployment. Physical-device checks, interactive GitHub OAuth, live external speech-provider requests, and native Windows Smart PC E2E checks remain separate release checks.
