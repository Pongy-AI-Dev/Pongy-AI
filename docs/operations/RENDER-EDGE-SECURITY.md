# Render edge security and origin protection

Date: 11 December 2026

## What works without DNS control

Render states that all inbound traffic to its public web services passes through its managed edge network, which uses Cloudflare DDoS protection. This protection is automatic for every public-facing Render web service and does not require a customer-owned Cloudflare account or DNS change.

Render's documented protection is strongest against network-layer floods (L3/L4), with heuristic filtering for obvious high-volume HTTP floods. It does not replace application security against targeted Layer 7 behavior such as credential stuffing, repeated expensive API operations, account abuse, slow requests or requests deliberately shaped to look legitimate.

Official references:
- https://render.com/docs/ddos-protection
- https://render.com/articles/how-render-handles-ddos-attacks

## Current Pongy origin controls

The server applies Helmet security headers and a strict Content Security Policy; rejects disallowed cross-origin requests; uses secure cookie settings; applies per-IP global and route-specific rate limits; and sets bounded JSON/upload sizes, upload concurrency and Node HTTP timeouts. Authentication, email, AI, uploads, speech, camera, billing, MCP and OpenAI-compatible endpoints retain dedicated limits.

Authenticated AI operations additionally use an account-scoped minute budget so a single account cannot evade the same AI limit simply by changing IP addresses or opening more devices.

The server uses the Render proxy hop configuration for client IP extraction. Keep TRUST_PROXY aligned with Render's actual proxy topology; never accept arbitrary client-supplied forwarding headers as a trusted identity source.

## Shared rate-limit store

The project supports two shared backends:
- Render Key Value (Valkey), through REDIS_URL.
- Upstash REST, through UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.

Configure only one backend. For a Render-hosted service, prefer the internal Key Value URL and place the datastore in the same region as the web service. Keep the URL in Render environment variables; never commit credentials or connection strings.

This workspace has a dedicated free Render Key Value instance named pongy-rate-limit in Frankfurt. Its plan is Free, external IP allow-list is empty by default, and persistence is Off. This is suitable only for short-lived counters. Free Key Value has no disk persistence and can be restarted or unavailable during platform maintenance; all counter data can be lost. That is acceptable for rate-limit counters because they naturally expire, but it is not acceptable for user history, sessions, purchases or durable account state.

The shared store uses atomic Lua counter operations, TTLs and HMAC-SHA256-derived keys so raw client IPs and account IDs are not written as Redis key names. A bounded circuit breaker avoids repeatedly waiting on an unavailable backend. If the shared store errors, the request is re-checked by the local limiter. This preserves application availability and basic per-instance limits, but during the outage quotas are no longer shared across instances. Monitor the fallback warning and restore the shared backend.

Activation status: the Key Value instance is provisioned, but the web service is not connected until the internal connection URL is set as REDIS_URL in Render. The code change alone does not activate shared counters. Do not enable internal authentication on the datastore until the service has been updated to use an authenticated connection URL.

Official reference:
- https://render.com/docs/key-value
- https://render.com/docs/connecting-to-redis-with-ioredis

## What cannot be enabled without the domain owner

The following require access to the DNS/CDN account serving the custom hostname:
- Customer-managed WAF rules and managed-rule tuning.
- CAPTCHA or bot challenges.
- Custom country, ASN, path or IP blocks at the edge.
- Customer-configured edge rate limits and cache rules.
- Ensuring that all requests to a custom hostname pass through those customer-managed rules.

These are not enabled merely because Render uses Cloudflare internally. No DNS records were changed by this work. Do not describe customer-managed Cloudflare WAF or bot rules as active until the authorized domain owner configures and verifies them.

The Render service's onrender.com hostname remains an additional public entry point. Render's built-in DDoS protection also applies to the hosted service, and Pongy's own origin controls must protect that entry point.

## Validation and operational boundaries

- Run staging load tests only, using the explicit approval guard in scripts/staging-health-load.mjs.
- Review Render CPU, memory, HTTP request, latency, instance-count and datastore connection metrics after a controlled staging run.
- Verify that a Redis outage leaves /healthz available and that local rate limits still reject excess requests.
- Verify cross-instance enforcement only after the web service has been connected to the shared store and at least two test instances have been exercised in staging.
- Do not infer request capacity from a quiet period. CI tests prove the tested code paths, not the service's sustained capacity.
- The current service uses Render Free. Free web services and free Key Value have important limitations and are not an appropriate basis for an uptime/SLA guarantee.


## Controlled staging health check (11 December 2026)

A read-only GET-only check was performed against the isolated Frankfurt staging service `pongy-security-staging.onrender.com`. It used the guarded `scripts/staging-health-load.mjs` runner, quick profile, 10-second ramp stages, a 30-second soak, and the script's hard stop conditions. No production host was targeted and no account, login, AI, upload, billing or write endpoints were exercised.

The first ramp reached 20 clients and stopped automatically because p95 exceeded the 1,500 ms guardrail. All 303 requests in that run returned HTTP 200; no HTTP/network errors occurred.

| Ramp concurrency | Requests | Error rate | p95 |
|---:|---:|---:|---:|
| 1 | 9 | 0% | 465 ms |
| 2 | 18 | 0% | 409 ms |
| 5 | 45 | 0% | 453 ms |
| 10 | 81 | 0% | 927 ms |
| 20 | 150 | 0% | 1,800 ms — automatic stop |

A second run capped at 10 clients completed its 30-second soak:

| Stage | Requests | Error rate | p95 | p99 |
|---|---:|---:|---:|---:|
| 10-client ramp | 83 | 0% | 774 ms | 846 ms |
| 10-client soak | 247 | 0% | 777 ms | 1,159 ms |

Render metrics during the check showed staging CPU peaking around 0.033 CPU units and memory around 100 MB. Render did not return HTTP request/latency series for this service in the queried interval. These are observations from one Free, single-instance staging service and a health-only workload; they are not a production capacity estimate, an AI/API load test, a DDoS simulation, an uptime/SLA guarantee, or evidence of cross-instance rate-limit sharing.

The staging service has no production secrets, uses `MAINTENANCE_MODE=true`, and has no `REDIS_URL`. Consequently this check exercised the local per-instance limiter only; it did not exercise the newly provisioned Key Value backend. The Key Value resource is available in Frankfurt but production/staging shared-counter activation remains pending the internal connection URL being added securely as `REDIS_URL` to the intended service. Do not copy the staging test's results into a product capacity claim.
