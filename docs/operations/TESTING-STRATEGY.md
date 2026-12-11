# Pongy AI testing plan

## Goals

Keep default pull-request checks deterministic, affordable and useful. Test each behavior once at the narrowest reliable layer, then add browser coverage only for behavior that depends on a real browser or crosses feature boundaries. A failure from the test harness is a CI failure; a provider/model outage is diagnostic data, not a reason to fail the whole model-health report.

## Required pull-request checks

1. `npm run check` — repository structure, source references, JavaScript/JSON syntax and release-integrity checks where requested.
2. `npm test` — unit and HTTP integration tests. Keep Node's test concurrency at one until the shared SQLite/temp-directory/network assumptions are audited; raising concurrency blindly can create flaky resource contention.
3. `npm run test:ui` — Playwright browser suites on Chromium, Firefox and WebKit. Existing feature-specific suites remain the source of truth for their own controls and flows. The deep responsive reflow test adds a distinct stress case (long tokens/URLs, mixed RTL/LTR text, tables/code, eight viewport profiles and 200% text scaling) rather than repeating feature assertions.
4. Production dependency audit — `npm audit --omit=dev --audit-level=moderate`.

## Safe CI efficiency improvements

- Use the npm cache configured by setup-node and install with `npm ci --prefer-offline --no-audit --no-fund`; dependency auditing already has its own job, so repeating npm's implicit audit during every install is unnecessary.
- Cache Playwright browser downloads per OS, engine and package-lock hash. Keep the three browser engines separate so cache entries cannot mask a missing browser binary.
- Keep browser suites sequential within each engine for now. Each suite starts its own server/browser context and several use isolated temporary databases, media devices or filesystem artifacts. Do not introduce parallel execution until shared ports, artifact names, cleanup and CPU/memory pressure are audited.
- Keep all three browser engines in the PR matrix. Do not replace cross-browser coverage with a Chromium-only pass to make CI appear faster.
- Keep model API probes out of normal PR CI; default checks must not unexpectedly spend provider quota.

## Provider/model availability (opt-in)

The manual Provider model health workflow probes the eight exact targets currently configured for execution: Pongy Standard and seven underlying model candidates. Each receives one short request with a 16-token output cap, a 15-second timeout, 250 ms spacing and no retries. Results are saved as a short-lived artifact. Missing keys are `not_configured`; provider responses are classified into statuses such as `ok`, `model_not_found`, `auth_error`, `rate_limited`, `provider_unavailable`, `timeout`, `network_error`, `request_rejected` and `empty_response`. None of those per-model outcomes fails the health report. Invalid target configuration or a broken test harness still fails.

The other catalogue entries remain `catalogue_only` until exact model IDs, provider protocols and request parameters are verified. Catalogue membership is not proof of API availability. The 500-task quality benchmark is a separate, deliberately slower workflow; it requires repeated tasks and independent blind review and must never be conflated with a health probe.

## Private-file isolation

HTTP tests must verify both unauthenticated denial and cross-account denial for file listing, preview, download and lifecycle operations. Another account should receive the same not-found response as a nonexistent file, so the endpoint does not reveal whether the private ID exists. Local database queries must remain scoped by user_id; cloud document paths and Firestore rules must remain scoped by Firebase UID. Public site assets, public benchmark methodology and synthetic benchmark fixtures are intentionally public and are not user uploads.

## Dependency policy

Do not add a package for a task already covered by Node.js built-ins or the existing Playwright stack. Keep package.json and package-lock.json synchronized whenever dependencies change, review production and development dependency risk separately, and do not weaken the audit level to hide findings.
