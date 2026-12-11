# Production Redis wiring (reviewed Render Blueprint)

This Blueprint is intentionally separate from `render.yaml`, which provisions the isolated security staging service. It adopts the existing `pongy-server` web service and adds only a private-network reference from `REDIS_URL` to the existing `pongy-rate-limit` Key Value resource.

The expected plan is a single environment-variable reference update on the existing production service. It must retain the current Free plan, Frankfurt region, one instance, Node runtime, npm build/start commands, /healthz health check, existing custom domains, and all existing environment variables. Do not approve the sync if it proposes creating a duplicate web service, changing compute plan/region/instance count, removing current variables/domains, or altering any unrelated production setting.

The Key Value instance is an ephemeral Free counter store, not durable storage. Keep persistence disabled and never place sessions, account records, or user content in it. Shared rate limits fall back to per-instance counters during a Redis outage, which means quotas are temporarily no longer global.
