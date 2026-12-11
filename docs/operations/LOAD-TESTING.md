# Controlled load-testing procedure

Use an isolated staging deployment with synthetic accounts and content. Never load-test production, real user data, live AI/speech providers, email, OAuth or payment routes. Obtain written approval and a test window. This procedure measures application capacity; it is not a DDoS simulation.

## Stages

1. Baseline: one client for 60 seconds against read-only /healthz.
2. Ramp: increase concurrency gradually (1, 2, 5, 10, 20 clients), observing each level for 60 seconds.
3. Soak: hold the highest stable staging concurrency for 10 minutes.
4. Recovery: stop traffic and verify latency, memory, queues and database operations return to baseline.
5. Feature tests: use mocks/stubs and synthetic accounts; do not call paid/external providers.

Stop immediately on unexpected errors, restarts, rising memory, database lock waits or agreed latency/error guardrails.

Record commit SHA, runtime, staging plan/instance count, concurrency, request rate, duration, median/p95/p99 latency, throughput, status distribution, CPU, memory, event-loop delay, SQLite lock waits, restarts, rate-limit behavior, operator and rollback reference.

Acceptance: no crash, unhandled exception, cross-account exposure or read-only side effect; no sustained memory growth; p95/error rates within agreed staging thresholds; automatic recovery; and one aggregate quota across replicas if multi-instance mode is enabled. These are proposed gates, not measured performance claims. Publish actual results before stating a supported user count.
