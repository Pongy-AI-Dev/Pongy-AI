# Security Policy

## Supported Versions

Security fixes are provided for the latest supported Pongy AI release line.

| Version | Supported |
| --- | --- |
| 0.29.x | Yes (current release line) |
| Older versions | No; upgrade to the latest release |

## Reporting a Vulnerability

Please do not publish exploitable details in a public issue or discussion.

Use GitHub's private vulnerability reporting for this repository when it is available:
https://github.com/Pongy-AI-Dev/Pongy-AI/security/advisories/new

If private reporting is unavailable, contact the maintainers through the official contact channel listed by the Pongy AI Dev organization and request a private security-reporting route. Include the affected version, impact, reproduction steps, and any relevant logs with secrets removed.

The maintainers aim to acknowledge a report within three business days and provide a status update at least every seven days while it is being investigated. Fix timelines depend on severity, exploitability, and release risk. Please allow time for a coordinated fix before public disclosure.

Do not include passwords, API keys, access tokens, private user data, or production database contents in a report.

## Availability and DDoS protection

Operational references: [security baseline](docs/operations/SECURITY-BASELINE.md), [controlled load testing](docs/operations/LOAD-TESTING.md), and [incident response](docs/operations/INCIDENT-RESPONSE.md). These separate source-level controls from infrastructure actions requiring operator access.


The application has layered origin-side safeguards: per-IP Express rate limits, stricter limits for authentication, mail, AI chat, billing, uploads, speech and camera routes; per-account AI concurrency limits; bounded upload concurrency and cleanup; JSON body-size limits; and bounded Node.js HTTP header, request and keep-alive timeouts.

The built-in rate-limit counters use process-local memory. They protect a single running instance, but are not a shared quota across multiple Render instances. Do not treat them as network-layer DDoS protection.

For production, place the public DNS hostname behind Cloudflare (proxied DNS), keep its DDoS protection and managed WAF rules enabled, and add conservative rate-limiting rules for expensive POST endpoints such as `/api/chat`, `/v1/chat/completions`, `/mcp`, authentication and upload routes. Tune edge thresholds against real traffic and shared-IP users; do not cache authenticated `/api/*` or `/auth/*` responses. Verify the trusted proxy hop count before setting `TRUST_PROXY`; never trust arbitrary client-supplied forwarding headers.

Before scaling Pongy beyond one application instance, configure a shared Redis-compatible rate-limit store and verify that all replicas use the same counters. Cloudflare/WAF, shared counters and Render infrastructure settings require explicit account-level configuration; source-code changes alone cannot enable them. Validate protection using controlled staging traffic only.
