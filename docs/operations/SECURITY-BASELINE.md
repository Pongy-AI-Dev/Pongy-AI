# Pongy AI security baseline

Reviewed 2026-12-17 for source version 0.29.6. Native binaries remain subject to rebuild and signature verification. This is an operational inventory, not a certification.

## Data protection

Cloud chat history is encrypted before Firestore storage using AES-256-GCM, with random IVs, authentication tags and Firebase UID account context. Firestore rules must require authenticated, verified users and scope user records to the matching UID. This is not end-to-end encryption: the server decrypts content to process requests. Requested features may send relevant content to configured AI, speech, search or other providers. Browser caches, local SQLite, logs, backups and external provider copies are separate stores; encryption of cloud history does not prove that every copy is encrypted. Provider retention/training terms vary, so do not promise universal zero retention or no training.

## Source-level controls

Helmet security headers/CSP, bounded JSON bodies, Node HTTP timeouts, route-specific Express rate limits, per-account AI concurrency limits, bounded upload processing, account-scoped access, moderation/appeals, encrypted cloud history and configured encrypted snapshots are present in the application. These controls do not replace edge filtering, monitoring, restore drills or independent review. See the [production monitor](PRODUCTION-MONITORING.md), [backup runbook](FIRESTORE-SQLITE-BACKUP.md) and [incident response](INCIDENT-RESPONSE.md).

Developer access is now based on verified account email plus the private `PONGY_DEVELOPER_EMAILS` environment variable; there is no developer allowlist embedded in application source. Production startup fails closed if this list is empty. The key is present in production Render Environment and the deployed service started successfully. Render's service API exposes key names only, not the configured value. Developer access also requires `email_verified = true` and an allowlist match. Client role claims are ignored, and verified developer accounts are excluded from admin moderation actions.

Cross-account deletes return not-found for chats, notes and reminders, while project/library/file data remains scoped to the current account. HTTP regression tests exercise these boundaries with synthetic accounts. Mocked YooKassa/Stripe tests verify that pricing and quantity are computed by the server, provider payment details must match the order, another user cannot inspect the order, and a valid payment is applied idempotently.

The repository CI now runs `node scripts/secret-scan.cjs` over the worktree and reachable Git history. It recognizes selected high-confidence credential formats and suppresses secret values; this is not exhaustive detection. Prompt-injection tests establish that text and tool output do not grant roles, but cannot prove that every model will ignore every malicious instruction. Privileged actions still require server-side authorization. See the [production monitor](PRODUCTION-MONITORING.md), [backup runbook](FIRESTORE-SQLITE-BACKUP.md) and [incident response](INCIDENT-RESPONSE.md).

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

> Pongy AI uses HTTPS, account-scoped access controls, server-side encryption for cloud chat history, encrypted Firestore SQLite snapshots, request limits and abuse-prevention checks. After deployment, the backup retention policy provides three rolling snapshots and seven daily recovery points, with checksum-verified restore into a missing database path. The five-minute rolling schedule runs only while the server process is awake; an idle Render Free instance may be suspended, so the latest completed snapshot may not include the newest changes. Database snapshots do not roll back application source code, which is tracked separately in Git. The service is not end-to-end encrypted: the server processes chat content and may send content needed for a requested feature to the selected external provider. Public network-edge, DNS/WAF, hosting-account and external-provider security also depend on their operators. No online service can guarantee that attacks or outages will never occur.

Never claim “100% secure”, “unhackable”, “unlimited DDoS protection” or “all data is encrypted”.

## AI provider routing controls (unreleased branch)

The task-specific router keeps the dynamic OpenRouter catalogue as the authority for model availability and zero-price eligibility. Curated task orders are seed preferences only: a model must still appear in the live catalogue, pass zero-price checks, support the required modality/tools/context, and be outside cooldown. The seed order is not a measured leaderboard; it must be calibrated with Pongy Benchmark before being described as the best model ranking.

Cloudflare Workers AI text routing is feature-disabled by default and uses a fixed model allowlist. The current draft reserves an estimated Neurons amount before each call and records text/image usage in one atomic SQLite ledger with a conservative 8,000/day aggregate ceiling and per-purpose budgets. The ledger is shared only by processes using that same SQLite database. Keep the service single-instance until a shared cross-instance atomic store and outage behavior have been tested; do not claim global quota enforcement when instances use independent local databases. Missing budget support, exhausted budgets and unknown model IDs fail closed. Use a restricted Workers AI token; never copy a production token into staging or commit any token to Git.

Gemini is blocked by a global explicit compliance gate in every environment. A present API key is not approval. Do not set `GEMINI_COMPLIANCE_APPROVED=true` until an eligible adult operator has reviewed Google's current age, audience and regional terms. The default example remains disabled. No Google or Cloudflare secrets are stored in the repository.

These controls are a draft implementation and are not active in production. CI, live provider tests, shared-store testing and security review are pending.

## HTML parser and dependency audit (unreleased)

HTML extraction and note sanitization use the bounded fixed-selector helper in lib/html-dom.js on parse5 8.1.1. The vulnerable Cheerio/domutils chain has been removed; RSS/XML continues to use the existing SAX parser. Note deletion retains the ownership-safe 404 behavior for a missing or foreign note. The dependency lockfile was regenerated through Node 22 CI with compatible npm audit fix (no --force); the complete dependency audit reported zero vulnerabilities, including Hono 4.13.28. This is branch-only work and does not change production until separately reviewed, merged and deployed.
