# Pongy AI security baseline

Reviewed 2026-12-11. This is an operational inventory, not a certification.

## Data protection

Cloud chat history is encrypted before Firestore storage using AES-256-GCM, with random IVs, authentication tags and Firebase UID account context. Firestore rules must require authenticated, verified users and scope user records to the matching UID. This is not end-to-end encryption: the server decrypts content to process requests. Requested features may send relevant content to configured AI, speech, search or other providers. Browser caches, local SQLite, logs, backups and external provider copies are separate stores; encryption of cloud history does not prove that every copy is encrypted. Provider retention/training terms vary, so do not promise universal zero retention or no training.

## Source-level controls

Helmet security headers/CSP, bounded JSON bodies, Node HTTP timeouts, route-specific Express rate limits, per-account AI concurrency limits, bounded upload processing, account-scoped access, moderation/appeals, encrypted cloud history and configured encrypted snapshots are present in the application. These controls do not replace edge filtering, monitoring, restore drills or independent review.

## Infrastructure actions requiring operator access

| Area | Evidence/status | Required action |
|---|---|---|
| DDoS/WAF | Active edge WAF is not proven by repository source | DNS owner must proxy hostname and enable managed WAF/DDoS rules |
| Shared quotas | Express counters are process-local | Configure shared Redis-compatible rate-limit store before multiple replicas |
| Trusted proxy | Configurable; Render defaults to one hop | Verify actual proxy chain; never trust arbitrary forwarded headers |
| Durable storage | Render Free filesystem is ephemeral | Keep encrypted backups off-instance and test restoration |
| Monitoring | Health endpoint exists; full alerting unverified | Configure latency/error/CPU/memory/disk alerts and incident contact |
| Audit | Independent review not evidenced | Arrange external security review before certification claims |

Do not claim active Cloudflare/WAF, Redis quotas, multi-region failover, tested RTO/RPO or certification until configuration and evidence exist.

## Release gate

Require green Node, Chromium, Firefox, WebKit, dependency audit, manifest-integrity and account-isolation checks. Verify Firestore rules, backup encryption/restore, trusted proxy/WAF, rate limits, privacy notice and rollback. Load tests must use staging, synthetic data and explicit approval.

## User-facing security statement

> Pongy AI uses HTTPS, account-scoped access controls, server-side encryption for cloud chat history, encrypted configured backup snapshots, request limits and abuse-prevention checks. The service is not end-to-end encrypted: the server processes chat content and may send content needed for a requested feature to the selected external provider. Public network-edge, DNS/WAF, hosting-account and external-provider security also depend on their operators. No online service can guarantee that attacks or outages will never occur.

Never claim “100% secure”, “unhackable”, “unlimited DDoS protection” or “all data is encrypted”.
