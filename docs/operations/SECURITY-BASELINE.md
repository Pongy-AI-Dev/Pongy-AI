# Pongy AI security baseline

Reviewed 2026-12-12 for application version 0.29.5. This is an operational inventory, not a certification.

## Data protection

Cloud chat history is encrypted before Firestore storage using AES-256-GCM, with random IVs, authentication tags and Firebase UID account context. Firestore rules must require authenticated, verified users and scope user records to the matching UID. This is not end-to-end encryption: the server decrypts content to process requests. Requested features may send relevant content to configured AI, speech, search or other providers. Browser caches, local SQLite, logs, backups and external provider copies are separate stores; encryption of cloud history does not prove that every copy is encrypted. Provider retention/training terms vary, so do not promise universal zero retention or no training.

## Source-level controls

Helmet security headers/CSP, bounded JSON bodies, Node HTTP timeouts, route-specific Express rate limits, per-account AI concurrency limits, bounded upload processing, account-scoped access, moderation/appeals, encrypted cloud history and configured encrypted snapshots are present in the application. These controls do not replace edge filtering, monitoring, restore drills or independent review. See the [production monitor](PRODUCTION-MONITORING.md), [backup runbook](FIRESTORE-SQLITE-BACKUP.md) and [incident response](INCIDENT-RESPONSE.md).

High-signal request diagnostics cover server errors, rate-limit and oversized-request responses, authentication failures, and requests taking at least one second. They contain the method, coarse route group, status, duration and a validated CF-Ray ID when present; they exclude query strings, request bodies, client IPs and arbitrary header values. This supports correlation with Render without adding user content to routine request logs.

## Infrastructure actions requiring operator access

| Area | Evidence/status | Required action |
|---|---|---|
| Platform DDoS | Render automatically routes public web-service traffic through its edge DDoS protection; network-layer floods are filtered and high-volume HTTP floods receive heuristic filtering | No DNS ownership or user-side proxy change is required for this baseline protection. It does not provide user-managed WAF rules or guarantee blocking targeted, legitimate-looking API abuse. Keep application rate limits and abuse controls enabled. |
| Shared quotas | The existing Render Key Value (Valkey/Redis) is connected to production through private REDIS_URL; staging also uses the same store. Production remains a single Free instance. Staging health and limiter requests completed without shared-store fallback warnings. | Keep one instance until a real multi-instance shared-counter drill has been completed; monitor shared-store fallback logs. |
| Trusted proxy | Configurable; Render defaults to one hop | Verify actual proxy chain; never trust arbitrary forwarded headers |
| Durable storage | Encrypted Firestore snapshots are enabled. Production startup restored a previously verified 528,384-byte SQLite snapshot; a new 528,384-byte encrypted snapshot was then uploaded. Production logs confirm five-minute rolling snapshots. The currently deployed retention policy has three rolling points; this follow-up adds seven daily points and selected-snapshot restore, which are not production-active until this update is deployed and verified. Render Free local storage remains ephemeral. | Deploy and verify the updated two-tier retention code, then run a separate scratch-database recovery drill. Snapshots only execute while the service process is awake; recent writes since the latest completed point may still be lost. |
| Monitoring | GitHub Actions polls both production health endpoints every 15 minutes. A manual run successfully checked both hostnames and reported no incident. Render HTTP request/latency metric series are empty in the current metrics output. | Confirm GitHub notification preferences and keep the scheduled workflow active; use an external pager if on-call paging is required. |
| Audit | Independent review not evidenced | Arrange external security review before certification claims |

Render platform DDoS protection is documented for public web services and is automatic; do not imply that Pongy owns or configures that edge network. Do not claim a user-managed WAF/custom edge rules, shared Redis quotas before configuration, multi-region failover, tested RTO/RPO or certification without evidence.

## Release gate

Require green Node, Chromium, Firefox, WebKit, dependency audit, manifest-integrity and account-isolation checks. Verify Firestore rules, backup encryption/restore, trusted proxy/WAF, rate limits, privacy notice and rollback. Load tests must use staging, synthetic data and explicit approval.

## User-facing security statement

> Pongy AI uses HTTPS, account-scoped access controls, server-side encryption for cloud chat history, encrypted Firestore SQLite snapshots, request limits and abuse-prevention checks. The backup retention policy provides three rolling snapshots and seven daily recovery points, with checksum-verified restore into a missing database path. The five-minute rolling schedule runs only while the server process is awake; an idle Render Free instance may be suspended, so the latest completed snapshot may not include the newest changes. Database snapshots do not roll back application source code, which is tracked separately in Git. The service is not end-to-end encrypted: the server processes chat content and may send content needed for a requested feature to the selected external provider. Public network-edge, DNS/WAF, hosting-account and external-provider security also depend on their operators. No online service can guarantee that attacks or outages will never occur.

Never claim “100% secure”, “unhackable”, “unlimited DDoS protection” or “all data is encrypted”.
