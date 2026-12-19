# Persistent Runtime — current implementation and activation checklist

Status: backend implementation and local fixture coverage are in place, but the feature is **not enabled** in Pongy production. No live Firestore task was written, no Render workflow resource was created, and no model API call was made by the new runner.

## Current architecture

1. The authenticated API accepts a text-only task from a server-verified developer account with a verified Firebase session. It derives the owner UID from that session; the browser cannot choose an owner UID or email.
2. A dedicated Firestore repository stores the task state and private task payload in separate AES-256-GCM envelopes. Only an HMAC owner pseudonym and bounded index fields remain in plaintext. Reads verify authenticated state against those indexes. Writes use Firestore `currentDocument.updateTime` compare-and-set preconditions.
3. The web service reserves Pongy's normal internal quota for each bounded step and settles or refunds that reservation after the step. An exhausted quota terminates the task; a retryable provider failure schedules a bounded retry.
4. The web service starts a Render Workflow with only the task UUID and a deterministic idempotency key. The workflow service calls back to Pongy over HTTPS with a separate high-entropy internal token. Neither prompt, transcript, UID, model key nor file bytes are passed in Render workflow arguments.
5. The runner uses a revision-checked task state machine, a 120-second default worker lease, monotonic fencing tokens, checkpoint sequence numbers, a hard 48-hour deadline and up to six attempts per step. Successful checkpoints reset that step's retry budget. A step is capped at 60 seconds; subsequent steps are separated by a minimum 60-second pause. A flow is bounded to 4,500 advances, within Render's 10,000-step limit.
6. The current executor is deliberately **text-only Plasmon**. It has no web, shell, filesystem, GitHub, device, browser or arbitrary tool access. It can reason, draft and continue long text tasks; it must not claim that external actions happened. This is a safe foundation, not yet the full autonomous multi-agent/tool runtime originally planned.

## Implemented code

- `lib/persistent-task-state.js`: state transitions, 48-hour deadline, lease heartbeat/fencing/recovery, monotonic checkpoints, cancellation and per-step retry limits.
- `lib/persistent-task-store.js`: encrypted Firestore REST repository, owner isolation, update-time CAS, replay-safe creation and worker queue paging.
- `lib/persistent-task-runner.js`: one bounded executor step, quota reservation/settlement, error classification, resume and cancellation checks.
- `lib/persistent-plasmon-executor.js`: one text-only, model-specific Plasmon step with bounded history and output.
- `lib/persistent-task-service.js`: owner-scoped create/status/start/cancel and the internal step entry point.
- `lib/persistent-access.js`: constant-time internal token comparison and server-verified developer/Firebase access policy.
- `lib/render-persistent-workflow.js`: idempotent Render Flow trigger using only the opaque task UUID.
- `workflows/persistent.mjs`: SDK-registered `persist_task` flow; deterministic steps, safe status-only step results and durable sleeps.

The API routes remain gated by the configuration and access checks. The reasoning selector still keeps `persistentAvailable:false`; do not turn it on based only on the tests below.

## Environment variables — all opt-in, currently off

The web service needs these values before it can create or start tasks:

| Variable | Purpose |
|---|---|
| `PERSISTENT_TASK_STORE_ENABLED=true` | Explicit opt-in for the dedicated task store |
| `PERSISTENT_TASK_FIRESTORE_SERVICE_ACCOUNT_JSON` | Dedicated Firebase-project RSA service account JSON; do not reuse backup credentials |
| `PERSISTENT_TASK_ENCRYPTION_KEY` | Independent high-entropy AES envelope key (32+ characters) |
| `PERSISTENT_TASK_OWNER_HASH_KEY` | Different high-entropy HMAC key (32+ characters) |
| `PERSISTENT_WORKFLOW_ENABLED=true` | Explicit opt-in for Render Workflow dispatch |
| `PERSISTENT_EXECUTOR_MODE=text` | Enables the current text-only Plasmon executor; default is `disabled` |
| `PONGY_22_PLASMON_API_KEY` and `PONGY_22_PLASMON_BASE_URL` | Existing server-side Plasmon provider credentials |
| `RENDER_API_KEY` | Dedicated least-privilege Render API key |
| `PONGY_PERSISTENT_WORKFLOW_SLUG` | Exact `workflow-slug/persist_task` identifier from Render |
| `PONGY_WORKFLOW_INTERNAL_TOKEN` | Separate high-entropy internal callback token (32+ characters) |
| `PONGY_WORKFLOW_APP_URL` | HTTPS origin of the Pongy API service |

Do not put any of these secrets in Git, a workflow run argument, a client request or browser storage. The `.env.example` deliberately keeps the flags off and secret values empty.

## Render Workflow deployment

The workflow service is a separate Render resource. Current repo entrypoint is `workflows/persistent.mjs`; runtime is Node, build command is `npm ci`, start command is `node workflows/persistent.mjs`, region should match the Pongy service (Frankfurt). The repository must be pushed before the service is created. The workflow only registers the flow; actual compute happens when a task run starts.

The Render workspace currently has the two Web Services `pongy-server` and `pongy-security-staging`, but no Persistent Workflow resource. Do not trigger a task until the resource is ready and the environment secrets are installed. A Render Workflow may bill compute used by runs; sleeping does not consume compute. The feature is currently text-only and should not be exposed to general users.

Create a fine-grained API key limited to the required Workflow read and run permissions; use the exact slug returned by Render. Keep workflow auto-deploy manual until staging smoke tests pass. The Render API key and internal token must be present in their respective services; the web service needs the former and the workflow service needs the latter and the HTTPS app origin.

## Test and verification status

The targeted Persistent suites cover state transitions, Firestore mock-REST encryption/CAS/owner isolation, workflow trigger/idempotency, text-only Plasmon execution, quota/lease/recovery, cancellation and Firebase/developer isolation. They do not prove a live Firestore write, live Render invocation, or real provider response. A live provider call was intentionally not performed.

The HTTP integration fixture in `tests/persistent-task-api.test.js` starts the real Express app and uses the real Firebase session middleware. Firebase refresh/identity endpoints are fixture responses; Firestore deliberately returns HTTP 503 so the tests exercise the documented signed-session/Firebase-refresh fallback. The fixture verifies create/status/start/cancel, the authenticated internal advance route, constant-time token gate behavior, cross-owner 404 responses, ordinary verified-user denial (403), and default-off behavior (503). It also checks that a successful model step settles exactly one 0.25 quota reservation. This is local middleware and route coverage, **not** a production Firebase/Firestore integration test.

The Plasmon executor regression suite also verifies that history trimming discards only the oldest checkpoint when the context budget is exceeded, preserving the newest saved work.

## Plasmon API compatibility

The public Tooken Club model entry documents `gpt-6.3-astra` for Chat Completions and streaming; it recommends `/v1/responses` for function calling. The current executor intentionally stays on text-only `/v1/chat/completions` and does not send tools. The request maps Pongy reasoning modes to GPT-6.3 Astra `reasoning_effort` values (`low`, `medium`, `high`, `xhigh`); `off` is clamped to `low` because the model does not support disabled reasoning. Sampling fields such as `temperature` and `top_p` are omitted for reasoning requests.

References: [Tooken Club GPT-6.3 Astra](https://tooken.club/models/gpt-6-3-astra), [OpenAI reasoning guide](https://developers.openai.com/api/docs/guides/reasoning?api-mode=chat), [OpenAI deployment checklist](https://developers.openai.com/api/docs/guides/deployment-checklist). These sources establish the advertised endpoint and model parameter contract; they do not prove that the Tooken gateway forwarded a live request successfully. No live key-based request has been made. Validate the gateway parameter passthrough and streaming response in staging before enabling Persistent.

Before enabling the UI, still required:

1. Push the completed code and deploy the workflow resource in a staging branch/resource.
2. Configure the dedicated Firestore service account and independent encryption/HMAC keys; verify its Firestore access policy and run a real create/read/update/delete smoke test using only test data.
3. Configure the Render API key and internal token; verify a live workflow trigger with a non-sensitive test task.
4. Test restart/replay, stale lease recovery, duplicate start idempotency, provider 429/5xx, quota exhaustion, cancellation during a step, deadline expiry and owner isolation against staging.
5. Add a cleanup/reconciliation job for expired/terminal records and restore/rotation procedures for the dedicated encryption key.
6. Implement the user-facing task progress/result UI and decide how completed output should be attached to a chat or Library entry.
7. Add explicitly allowlisted, idempotent tools as separate steps before describing the system as a multi-agent autonomous tool executor. Do not give the current executor arbitrary shell, filesystem or device access.

Until these gates pass, Persistent stays hidden/unavailable to general users and the application continues to report that it is unavailable by design.

## References

- [Render Workflows overview](https://render.com/docs/workflows)
- [Render Workflow SDK for TypeScript](https://render.com/docs/workflows-sdk-typescript)
- [Deploy a Workflow service](https://render.com/tutorials/render-workflows/deploy)
- [Trigger Workflow runs](https://render.com/docs/workflows-running)
- [Firestore PATCH preconditions](https://docs.cloud.google.com/firestore/docs/reference/rest/v1/projects.databases.documents/patch)