# Controlled load-testing procedure

Use an isolated staging deployment with synthetic accounts and content. Never load-test production, real user data, live AI/speech providers, email, OAuth or payment routes. Obtain written approval from the staging owner and agree a test window. This procedure measures application capacity; it is not a DDoS simulation.

## Repository staging runner

The repository includes scripts/staging-health-load.mjs and the npm command load:staging. It sends only read-only GET /healthz requests; it does not call chat, upload, speech, billing, email or provider routes. A run uses concurrency stages 1, 2, 5, 10 and 20 (up to the selected maximum), reports latency percentiles and status distribution, and stops when guardrails are exceeded: three consecutive 5xx responses, error rate above 5%, or p95 above 1500 ms.

The target must be approved explicitly. The known production Pongy hosts are blocked. Remote targets require HTTPS and a hostname that clearly identifies staging. The tool also checks the local approval flag, so approval is not inferred from the URL alone.

### Quick local smoke run

Start a local Pongy server, then run in PowerShell:

~~~powershell
$env:PONGY_LOAD_TEST_APPROVED = 'YES'
$env:PONGY_STAGING_URL = 'http://127.0.0.1:3000'
$env:PONGY_LOAD_PROFILE = 'quick'
npm run load:staging
~~~

### Approved staging run

Set the full HTTPS staging origin and keep the approval explicit:

~~~powershell
$env:PONGY_LOAD_TEST_APPROVED = 'YES'
$env:PONGY_STAGING_URL = 'https://pongy-staging.example.net'
$env:PONGY_LOAD_PROFILE = 'quick'
npm run load:staging
~~~

The quick profile uses 10-second ramp stages and a 30-second soak. The full profile is the default when PONGY_LOAD_PROFILE is unset: 60-second ramp stages and a 10-minute soak. The stage duration, soak duration, maximum concurrency and per-client request interval can be tuned through PONGY_LOAD_STAGE_SECONDS, PONGY_LOAD_SOAK_SECONDS, PONGY_LOAD_MAX_CONCURRENCY and PONGY_LOAD_INTERVAL_MS. Do not raise those values without an agreed test plan and stop conditions.

Do not point this tool at the public production site. The approval flag is an additional guard, not a substitute for written approval from the staging owner.

## Extended staging test procedure

1. Baseline: one client for 60 seconds against read-only /healthz.
2. Ramp: increase concurrency gradually (1, 2, 5, 10, 20 clients), observing each level for 60 seconds.
3. Soak: hold the highest stable staging concurrency for 10 minutes.
4. Recovery: stop traffic and verify latency, memory, queues and database operations return to baseline.
5. Feature tests: use mocks/stubs and synthetic accounts; do not call paid/external providers.

Stop immediately on unexpected errors, restarts, rising memory, database lock waits or agreed latency/error guardrails.

Record commit SHA, runtime, staging plan/instance count, concurrency, request rate, duration, median/p95/p99 latency, throughput, status distribution, CPU, memory, event-loop delay, SQLite lock waits, restarts, rate-limit behavior, operator and rollback reference. Collect CPU/memory and HTTP latency from the hosting metrics separately; the runner measures endpoint latency, not host CPU or memory.

Acceptance: no crash, unhandled exception, cross-account exposure or read-only side effect; no sustained memory growth; p95/error rates within agreed staging thresholds; automatic recovery; and one aggregate quota across replicas if multi-instance mode is enabled. These are proposed gates, not measured performance claims. Publish actual results before stating a supported user count.
