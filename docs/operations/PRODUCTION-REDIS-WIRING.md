# Production Redis wiring (reviewed Render Blueprint)

This Blueprint is intentionally separate from `render.yaml`, which provisions the isolated security staging service. It adopts the existing `pongy-server` web service and adds only a private-network reference from `REDIS_URL` to the existing `pongy-rate-limit` Key Value resource.

The reviewed Render Blueprint was approved on 2026-12-11. It added only the private REDIS_URL reference to the existing pongy-server service; the production deploy for commit c433acc completed live at 19:16:53 UTC. On 2026-12-12, the PR #62 merge commit `458b90e7dde2ad57914e4cb0a8a36a686c285326` also deployed successfully and reached `live` at 09:10:54 UTC (Render deploy `dep-dcegunou01pc73d87phg`). The production plan remains Free in Frankfurt with one instance, and existing domains/environment variables were retained. Staging was also redeployed on the final Redis branch and reached live. Do not scale production until a real multi-instance counter-sharing drill has been completed.

The Key Value instance is an ephemeral Free counter store, not durable storage. Keep persistence disabled and never place sessions, account records, or user content in it. Shared rate limits fall back to per-instance counters during a Redis outage, which means quotas are temporarily no longer global.


## Verification completed 2026-12-11

- Production and staging both have the REDIS_URL environment-variable name configured; secret values were not exported or copied into source.
- Four staging requests to the GitHub OAuth start route passed through the shared rate-limit middleware without server errors or a shared-store fallback warning. The isolated staging service intentionally has no GitHub OAuth credentials, so the route returns its expected not-configured response after the limiter.
- A staging GET-only health test completed 84 requests at up to five concurrent clients, all HTTP 200, with zero errors. This verifies health responsiveness, not Redis cross-replica counter consistency.
- No production scaling was performed.
