# Durable Persistent Runtime — implementation and activation gates

Status: state-machine foundation implemented; durable storage, Render Workflow registration and UI activation are not yet enabled. This document deliberately separates local code readiness from production readiness.

## What the runtime must guarantee

- A task is bound to the authenticated Firebase UID, not an email address supplied by the browser.
- The user request, conversation snapshot and attachment references are stored separately from task metadata. Sensitive payloads must be encrypted at rest; Render Workflow arguments contain only an opaque task ID.
- Every update uses an optimistic revision precondition. Every worker claim gets a monotonically increasing lease version; an expired worker cannot write after a replacement worker has claimed the task.
- Progress checkpoints are append-only by sequence number, and progress cannot move backwards.
- Retries are bounded by attempt count, task deadline and the user's reserved quota. Retryable failures return to a scheduled waiting state; permanent errors fail the task.
- Cancellation is durable and terminal. A completed or cancelled task cannot be silently restarted.
- A task has a hard maximum wall-clock deadline of 48 hours. The workflow runner may sleep or wait, but no compute may continue beyond that deadline.
- Final output is saved to an owner-scoped Pongy chat or Library artifact before completion is reported. The client can close without ending the task.

## Implemented foundation

`lib/persistent-task-state.js` provides pure state transitions for `queued`, `running`, `waiting`, `completed`, `failed` and `cancelled` tasks. It enforces revision conflicts, worker lease fencing, lease recovery, monotonic checkpoint sequence/progress, bounded retries, a 48-hour upper deadline and content-free public status projections.

`tests/persistent-task-state.test.js` currently covers 11 cases: creation, checkpoint/yield/resume, revision and lease fencing, lease recovery, bounded retry, deadline handling, checkpoint order, size limits, cancellation/terminal states, expiry and safe status projection.

This is not yet a durable task store. The state machine alone does not survive process loss; do not enable the Persistent slider or pass `persistentAvailable: true` based only on these tests.

## Intended Render Workflows architecture

1. The authenticated Pongy API verifies the account and developer/Plus entitlement, checks provider availability, and reserves a task budget before accepting work.
2. The API writes an encrypted task payload and task state to durable Firestore storage. Only the opaque task UUID is sent to Render.
3. The API starts a registered flow using an idempotency key derived from the task UUID. Trigger timeouts must not create duplicate runs.
4. The flow invokes bounded task steps. Each step reads the latest revision, claims a lease, performs one bounded unit of work, writes a checkpoint and releases or renews its lease. Tool calls and artifact writes must be idempotent because interrupted steps can replay.
5. The flow uses `ctx.sleep()` for waiting on a retry time or external condition. Sleeping flows consume no compute. The flow can replay from the beginning and reuse completed step results; code outside durable steps must not perform non-idempotent I/O.
6. The flow checks cancellation, remaining deadline and remaining quota before every new model/tool step. The server persists progress so the client can poll or reconnect.
7. On completion, the server writes the final answer/artifact to the user's normal Pongy storage, then marks the task complete. On cancellation, timeout, quota exhaustion or unrecoverable error, it writes a terminal state and safe reason code.

Render Workflows supports individual task/flow runs up to 24 hours (default 2 hours, configurable), and a flow can sleep for 5 seconds to 30 days without compute. A flow replay starts from the beginning and reuses recorded completed steps; all side effects must therefore be repeat-safe. A 48-hour agent should be built from short, bounded tasks and durable flow orchestration, not one long HTTP request or one unbounded worker process.

Official references:
- [Render Workflows overview](https://render.com/docs/workflows)
- [Flows, steps, sleep, replay and determinism](https://render.com/docs/workflows-defining)
- [Triggering flow runs and idempotency](https://render.com/docs/workflows-running)
- [Workflow limits and pricing](https://render.com/docs/workflows-limits)
- [Fine-grained Render API key permissions](https://render.com/docs/api-keys)

## Activation requirements — not yet satisfied

Render workspace inspection found two Web Services only (`pongy-server`, `pongy-security-staging`), no Background Worker and no Workflow resource. The production web service's environment variable names currently do not include `RENDER_API_KEY`, `PONGY_WORKFLOW_TOKEN` or `PONGY_PERSISTENT_WORKFLOW_SLUG`. Values were not read.

Before enabling the feature, complete all of the following:

1. Implement and test a server-only Firestore task repository with authenticated ownership checks, authenticated-encrypted payloads, compare-and-set updates, retention cleanup and a recovery/reconciliation routine. The existing user `CloudStore` requires a Firebase ID token; a background Workflow must not depend on a browser-held or expiring user token.
2. Add the Render Workflow service definition and task/flow entrypoint to this repository. Pin the supported `@renderinc/sdk` version and test local registration, flow replay, step retries, cancellation and idempotent artifact writes.
3. Create a dedicated least-privilege Render API key. It needs only `Workflows: Read` and `Run workflow tasks: Run` for the target workflow; do not use an account-wide or full-access key. Store it as `RENDER_API_KEY` in the Pongy web service, not in Git or browser storage.
4. Configure a separate high-entropy internal workflow token and private API origin for workflow-to-server calls. Store the token as a secret in both services; compare it in constant time and do not accept it from public clients.
5. Create the Render Workflow resource in the same workspace and appropriate region, register its flow, then set the exact workflow slug on the Pongy server. The flow must receive only a task ID; no prompt, transcript, credentials or attachment bytes in Render run arguments or logs.
6. Verify Firestore service-account collection permissions and configure a dedicated task-encryption key (or a separately derived key with documented rotation/recovery). Do not assume the existing SQLite-backup service account/backup key has the required task-store policy without testing it.
7. Add billing/quota accounting for each model/tool step, per-user concurrency, daily ceilings, task cancellation, maximum deadline, retries and cleanup. Cost limits must be enforced server-side and rechecked at every resumed step.
8. Run staging-only integration tests: start, poll, checkpoint, force a worker interruption, resume, simulate provider 429/5xx/timeouts, simulate quota depletion, cancel, verify owner isolation and restore after a fresh process. Only then consider production enablement.

Until these gates pass, Persistent remains unavailable by design. A 48-hour UI label or a long HTTP timeout is not a substitute for durable orchestration.