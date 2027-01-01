# Security Policy

Current project source version: **0.29.6**. The Windows/Android binaries must be rebuilt and verified before treating 0.29.6 as a published native release. This policy describes the current release line; it is not a security certification or an independent penetration-test report.

## Supported Versions

Security fixes are provided for the latest supported Pongy AI release line.

| Version | Supported |
| --- | --- |
| **0.29.6** | **Yes - current supported source/server patch line** |
| 0.29.5 | Security fixes are provided in 0.29.6; upgrade. |
| 0.29.x (other patch releases) | Upgrade to 0.29.6 for current fixes |
| Older versions | No; upgrade to 0.29.6 |

## Reporting a Vulnerability

Please do not publish exploitable details in a public issue or discussion.

Use GitHub's private vulnerability reporting for this repository when it is available:
https://github.com/Pongy-AI-Dev/Pongy-AI/security/advisories/new

If private reporting is unavailable, contact the maintainers through the official contact channel listed by the Pongy AI Dev organization and request a private security-reporting route. Include the affected version, impact, reproduction steps, and any relevant logs with secrets removed.

The maintainers aim to acknowledge a report within three business days and provide a status update at least every seven days while it is being investigated. Fix timelines depend on severity, exploitability, and release risk. Please allow time for a coordinated fix before public disclosure.

Do not include passwords, API keys, access tokens, private user data, or production database contents in a report.

## AI model catalogue and provider routing

The signed-in `GET /api/ai/models` endpoint exposes only a bounded set of public model metadata currently marked free by the provider: model IDs, display names, short descriptions, context size, advertised capabilities and a coarse service-side availability state. It does not return provider API keys, Firebase tokens, account credentials or private provider configuration. The authenticated response is marked `Cache-Control: no-store`.

A model ID saved by the browser is a preference, not trusted provider configuration. The server validates it against the current free-compatible catalogue and request requirements before dispatch. Image input, function-tool support, context limits and model cooldowns are enforced server-side. If a preference becomes paid, disappears, or is incompatible/unavailable, the request returns to the automatic eligible route. A free listing is provider metadata, not a guarantee of uptime, quota, latency or future pricing. Unit tests and the model-catalogue route do not prove that the configured provider account currently has balance or can complete a live request.

## AI model routing and provider compliance

The server must treat the live model catalogue, price metadata and capability metadata as authoritative. Curated task-specific rankings are hints, not proof of quality or availability. Every OpenRouter route must pass the free-only and zero-price checks; no paid route may be enabled through browser-supplied values. Cloudflare Workers AI text models are restricted to a server-side allowlist and an explicit default-off feature flag. Text and image inference share an atomic Neurons ledger; the draft default aggregate ceiling is 8,000/day, below the provider's 10,000/day Free allocation. The ledger is only shared across processes that use the same SQLite database; horizontal scaling is prohibited until an atomic cross-instance store and outage behavior are verified.

Gemini API remains disabled by default and is gated in every environment by an operator-controlled compliance approval. An API key or nominal free quota does not constitute permission. Do not activate Gemini until an eligible adult operator has independently verified the current Google age, audience and EEA/UK/Swiss regional terms. Do not store provider secrets in Git, issues, PRs, logs or benchmark fixtures. Staging must use separate restricted credentials, never copied production keys.

These are draft controls on an unmerged feature branch and are not active in production until separately reviewed, merged and deployed.

## Availability and DDoS protection

Pongy AI is hosted on Render. Render provides managed edge DDoS mitigation for public web services, including Free services. This platform protection does not require the application owner to control DNS or configure a separate Cloudflare account. It is not a guarantee against every targeted application-layer request.

Operational references: [security baseline](docs/operations/SECURITY-BASELINE.md), [hardening follow-up report](docs/releases/SECURITY-HARDENING-0.29.5.md), [controlled load testing](docs/operations/LOAD-TESTING.md), [incident response](docs/operations/INCIDENT-RESPONSE.md), [production monitoring](docs/operations/PRODUCTION-MONITORING.md) and [cloud-history encryption](docs/guides/SECURITY-ENCRYPTION.md). These separate source-level controls from infrastructure actions requiring operator access.

Pongy applies layered origin-side controls: per-IP global and route-specific Express rate limits (including authentication, email, AI, uploads, speech, camera, billing, MCP and OpenAI-compatible routes); account-scoped AI request/concurrency quotas; bounded upload and processing concurrency; request, JSON-body and upload-size limits with cleanup; origin/CSRF checks; Helmet/CSP security headers; and Node.js HTTP header, request and keep-alive timeouts.

The project supports shared rate-limit counters through Render Key Value (Valkey/Redis-compatible) or Upstash REST. With REDIS_URL configured, counters are shared across app instances. If the shared store fails, requests fall back to local per-instance counters and the service remains available. During that fallback, quotas are no longer global. If no shared backend is configured, rate-limit counters use process-local memory and protect only the current running instance. The free Key Value instance is ephemeral and is suitable only for short-lived counters; do not store user content, sessions, refresh tokens, purchases or other durable data in it.

Render's built-in DDoS protection is not the same as a customer-managed WAF. Custom WAF rules, CAPTCHA/bot challenges, country/ASN blocks and customer-configured edge rate limits require control of the DNS/CDN account serving the hostname. They cannot be activated by a repository change. Do not claim that such customer-managed controls are enabled unless the authorized domain owner has configured and verified them. The Render onrender.com origin hostname remains publicly reachable, so Pongy's own protections must remain active regardless of which hostname a request uses.

Before scaling beyond one instance, verify that every instance uses the same shared counter store and that fallback alerts are monitored. Run load tests against a dedicated staging service only. Measure request rate, p95/p99 latency, status codes, CPU, memory, connection counts and behavior during Redis failure. Never run an unbounded load test against production. Render Free services and free Key Value have availability and persistence limitations; do not promise an SLA or zero downtime on that plan.

## Security guarantees and limitations

Security statements must describe controls that are implemented and tested, not absolute outcomes.

Developer-only routes use a verified account plus the server-side `PONGY_DEVELOPER_EMAILS` allowlist. Production startup fails closed if that private variable is absent. The key is now present in production Render Environment; the service API exposes key names only, not the configured value. The server independently requires `email_verified = true` and an allowlist match before granting developer access. Do not commit the allowlist to source control or expose developer identities in public contact UI.

User-object routes must scope reads, writes and deletes to the authenticated user. Cross-account object identifiers should return the same not-found response as nonexistent identifiers. The regression suite now includes two-account HTTP coverage for files, chats, notes, projects, library entries and reminders. Billing tests use mocked provider responses to verify that client-supplied amounts, quantities, discounts or success flags cannot grant products; live payments remain disabled unless an operator explicitly configures a provider.

`npm run security:scan` scans the worktree and reachable Git history for a limited set of high-confidence credential signatures. It intentionally suppresses matched values. It is a useful CI guard, not an exhaustive secret detector: generic passwords, unrecognized formats, encrypted secrets and some custom provider tokens may not be detected. Any confirmed exposed credential must be revoked or rotated at its provider; deleting the text from the latest commit is insufficient.

Prompt injection remains a model-behavior risk. Messages, uploaded content, file text, webpage text and tool results are untrusted task data and cannot grant roles or authorize privileged routes. Never rely on a system prompt or model decision alone for access control; privileged operations must use server-side authorization and validation. Pongy AI is not end-to-end encrypted: the server processes authenticated content and sends selected prompts or files to the configured AI provider when a feature requires it. Cloud-history encryption at rest does not mean that the application server or the AI provider cannot process the content. Provider retention and training policies vary by provider and account plan.

The automated suite covers important authorization, account-isolation, authentication, input-validation, encryption and failure-handling paths. Passing CI is not a penetration test, independent security audit, disaster-recovery exercise or proof of capacity under attack. Report vulnerabilities privately using the channel above.

## 0.29.5 production verification notes

- The production service is on Render Free with one instance. Render-managed edge DDoS mitigation is provided by the platform; customer-managed WAF, CAPTCHA, country/ASN rules and DNS/CDN policy are not configured by this project.
- Shared Redis-compatible counters are configured for the production service. If the shared backend becomes unavailable, the application falls back to local per-instance counters; global quota enforcement is then temporarily reduced. Free Key Value is ephemeral and is used only for short-lived counters.
- The production health workflow probes the Render origin and configured custom hostname every 15 minutes. It is an automated health/issue monitor, not an on-call pager or SLA.
- Firestore snapshot restore and subsequent rolling snapshot creation were observed in production logs. That verification predates the two-tier update and reflects the earlier three-rolling-point policy. Seven daily points and selected-snapshot restore become production-active only after the backup follow-up is deployed and verified. Render Free local storage remains ephemeral; the snapshot interval leaves a non-zero recovery-point window.
- A green CI run does not replace physical-device testing, interactive OAuth, multi-instance Redis consistency testing, isolated disaster-recovery drills or an independent security audit.

See the [0.29.5 verification report](docs/releases/TEST-0.29.5.md) and [production monitoring runbook](docs/operations/PRODUCTION-MONITORING.md).
