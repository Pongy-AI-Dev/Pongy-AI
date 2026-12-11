# Pongy AI security baseline

Reviewed 2026-12-11. This is an operational inventory, not a certification.

## Data protection

Cloud chat history is encrypted before Firestore storage using AES-256-GCM, with random IVs, authentication tags and Firebase UID account context. Firestore rules must require authenticated, verified users and scope user records to the matching UID. This is not end-to-end encryption: the server decrypts content to process requests. Requested features may send relevant content to configured AI, speech, search or other providers. Browser caches, local SQLite, logs, backups and external provider copies are separate stores; encryption of cloud history does not prove that every copy is encrypted. Provider retention/training terms vary, so do not promise universal zero retention or no training.

## Source-level controls

Helmet security headers/CSP, bounded JSON bodies, Node HTTP timeouts, route-specific Express rate limits, per-account AI concurrency limits, bounded upload processing, account-scoped access, moderation/appeals, encrypted cloud history and configured encrypted snapshots are present in the application. These controls do not replace edge filtering, monitoring, restore drills or independent review. See the [production monitor](PRODUCTION-MONITORING.md), [backup runbook](FIRESTORE-SQLITE-BACKUP.md) and [incident response](INCIDENT-RESPONSE.md).

High-signal request diagnostics cover server errors, rate-limit and oversized-request responses, authentication failures, and requests taking at least one second. They contain the method, coarse route group, status, duration and a validated CF-Ray ID when present; they exclude query strings, request bodies, client IPs and arbitrary header values. This supports correlation with Render without adding user content to routine request logs.

## Infrastructure actions requiring operator access

| Area | Evidence/status | Required action |
|---|---|---|
| Platform DDoS | Render automatically routes public web-service traffic through its edge DDoS protection; network-layer floods are filtered and high-volume HTTP floods receive heuristic filtering | No DNS ownership or user-side proxy change is required for this baseline protection. It does not provide user-managed WAF rules or guarantee blocking targeted, legitimate-looking API abuse. Keep application rate limits and abuse controls enabled. |
| Shared quotas | Redis/Valkey shared-counter implementation and two-instance tests are present; production activation is pending a private REDIS_URL reference and live verification | Link the existing Render Key Value store and verify counters/fallback logs before scaling replicas |
| Trusted proxy | Configurable; Render defaults to one hop | Verify actual proxy chain; never trust arbitrary forwarded headers |
| Durable storage | Render Free filesystem is ephemeral | Keep encrypted backups off-instance and test restoration |
| Monitoring | GitHub Actions polls both production health endpoints every 15 minutes and opens one incident issue on failure; Render HTTP latency/request metrics are not currently exposed in the retrieved metrics | Validate the first scheduled run and GitHub notifications; use an external pager if on-call paging is required |
| Audit | Independent review not evidenced | Arrange external security review before certification claims |

Render platform DDoS protection is documented for public web services and is automatic; do not imply that Pongy owns or configures that edge network. Do not claim a user-managed WAF/custom edge rules, shared Redis quotas before configuration, multi-region failover, tested RTO/RPO or certification without evidence.

## Release gate

Require green Node, Chromium, Firefox, WebKit, dependency audit, manifest-integrity and account-isolation checks. Verify Firestore rules, backup encryption/restore, trusted proxy/WAF, rate limits, privacy notice and rollback. Load tests must use staging, synthetic data and explicit approval.

## User-facing security statement

> Pongy AI uses HTTPS, account-scoped access controls, server-side encryption for cloud chat history, encrypted configured backup snapshots, request limits and abuse-prevention checks. The service is not end-to-end encrypted: the server processes chat content and may send content needed for a requested feature to the selected external provider. Public network-edge, DNS/WAF, hosting-account and external-provider security also depend on their operators. No online service can guarantee that attacks or outages will never occur.

Never claim “100% secure”, “unhackable”, “unlimited DDoS protection” or “all data is encrypted”.
