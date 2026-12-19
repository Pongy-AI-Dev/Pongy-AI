import { randomUUID } from 'node:crypto';

export const PERSISTENT_TASK_MAX_DURATION_MS = 48 * 60 * 60 * 1000;
export const PERSISTENT_TASK_MAX_CHECKPOINT_BYTES = 24 * 1024;
export const PERSISTENT_TASK_MAX_RESULT_REF_BYTES = 4096;
export const PERSISTENT_TASK_STATES = Object.freeze([
  'queued', 'running', 'waiting', 'completed', 'failed', 'cancelled'
]);

const TERMINAL = new Set(['completed', 'failed', 'cancelled']);
const CODE = /^[a-z][a-z0-9_]{0,63}$/;
const OWNER_ID = /^[A-Za-z0-9:_-]{1,128}$/;
const TASK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const plainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const byteLength = value => Buffer.byteLength(JSON.stringify(value), 'utf8');

function taskError(code, message) {
  return Object.assign(new Error(message), { code, status: 409 });
}
function safeObject(value, maxBytes, code, label) {
  if (!plainObject(value)) throw taskError(code, `${label} must be a plain object.`);
  let encoded;
  try { encoded = JSON.stringify(value); }
  catch { throw taskError(code, `${label} must be JSON serializable.`); }
  if (Buffer.byteLength(encoded, 'utf8') > maxBytes) throw taskError(code, `${label} exceeds its size limit.`);
  return JSON.parse(encoded);
}
function assertTask(task) {
  if (!plainObject(task) || !TASK_ID.test(String(task.id || '')) ||
      !OWNER_ID.test(String(task.ownerId || '')) ||
      !PERSISTENT_TASK_STATES.includes(task.status) ||
      !Number.isSafeInteger(task.revision) || task.revision < 1 ||
      !Number.isSafeInteger(task.createdAt) || !Number.isSafeInteger(task.updatedAt) ||
      !Number.isSafeInteger(task.deadlineAt) || task.deadlineAt <= task.createdAt ||
      task.deadlineAt - task.createdAt > PERSISTENT_TASK_MAX_DURATION_MS ||
      task.updatedAt < task.createdAt ||
      !Number.isInteger(task.attempts) || task.attempts < 0 ||
      !Number.isInteger(task.maxAttempts) || task.maxAttempts < 1 || task.maxAttempts > 12 || task.attempts > task.maxAttempts ||
      !Number.isInteger(task.leaseVersion) || task.leaseVersion < task.attempts ||
      !Number.isSafeInteger(task.leaseUntil) || !Number.isSafeInteger(task.wakeAt)) {
    throw taskError('TASK_STATE_INVALID', 'Persistent task state is invalid.');
  }
  if (!plainObject(task.checkpoint) || !Number.isInteger(task.checkpoint.seq) || task.checkpoint.seq < 0 ||
      !Number.isInteger(task.checkpoint.progress) || task.checkpoint.progress < 0 || task.checkpoint.progress > 100 ||
      typeof task.checkpoint.stage !== 'string' || !CODE.test(task.checkpoint.stage) ||
      !plainObject(task.checkpoint.data) || byteLength(task.checkpoint.data) > PERSISTENT_TASK_MAX_CHECKPOINT_BYTES) {
    throw taskError('TASK_CHECKPOINT_INVALID', 'Persistent task checkpoint is invalid.');
  }
  if (task.sourceChatId && (typeof task.sourceChatId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(task.sourceChatId))) {
    throw taskError('TASK_STATE_INVALID', 'Persistent task source reference is invalid.');
  }
  if (task.status === 'running') {
    if (task.leaseUntil <= 0 || task.leaseUntil > task.deadlineAt || task.wakeAt !== 0) {
      throw taskError('TASK_STATE_INVALID', 'Running task must have one bounded worker lease.');
    }
  } else if (task.leaseUntil !== 0) {
    throw taskError('TASK_STATE_INVALID', 'Only a running task may retain a worker lease.');
  }
  if (task.status === 'waiting') {
    if (task.wakeAt < task.createdAt || task.wakeAt >= task.deadlineAt) {
      throw taskError('TASK_STATE_INVALID', 'Waiting task must have a valid wake time before its deadline.');
    }
  } else if (task.wakeAt !== 0) {
    throw taskError('TASK_STATE_INVALID', 'Only a waiting task may have a wake time.');
  }
  if (task.status === 'completed') {
    if (!plainObject(task.resultRef) || !['chat_message', 'file', 'report'].includes(task.resultRef.kind) ||
        typeof task.resultRef.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(task.resultRef.id) ||
        !Number.isSafeInteger(task.completedAt) || task.completedAt < task.createdAt || task.checkpoint.progress !== 100) {
      throw taskError('TASK_STATE_INVALID', 'Completed task must point to a saved result.');
    }
  }
  if (task.status === 'failed' && (typeof task.failureCode !== 'string' || !CODE.test(task.failureCode) ||
      !Number.isSafeInteger(task.failedAt) || task.failedAt < task.createdAt)) {
    throw taskError('TASK_STATE_INVALID', 'Failed task must include a safe failure code.');
  }
  if (task.status === 'cancelled' && (typeof task.cancelCode !== 'string' || !CODE.test(task.cancelCode))) {
    throw taskError('TASK_STATE_INVALID', 'Cancelled task must include a safe cancellation code.');
  }
}
function assertRevision(task, expectedRevision) {
  if (!Number.isInteger(expectedRevision) || expectedRevision !== task.revision) {
    throw taskError('TASK_REVISION_CONFLICT', 'Persistent task was updated by another worker. Reload before retrying.');
  }
}
function assertLease(task, leaseVersion, now) {
  if (!Number.isInteger(leaseVersion) || leaseVersion !== task.leaseVersion) {
    throw taskError('TASK_LEASE_STALE', 'This worker no longer owns the persistent task lease.');
  }
  if (!Number.isSafeInteger(task.leaseUntil) || task.leaseUntil <= now) {
    throw taskError('TASK_LEASE_EXPIRED', 'This worker lease has expired and must be recovered before writing.');
  }
}
function validLeaseDuration(leaseMs) {
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 1_000 || leaseMs > 15 * 60_000) {
    throw taskError('TASK_EVENT_INVALID', 'Worker lease must be between one second and 15 minutes.');
  }
  return leaseMs;
}
function checkpointValue(previous, input) {
  const value = safeObject(input, PERSISTENT_TASK_MAX_CHECKPOINT_BYTES, 'TASK_CHECKPOINT_INVALID', 'Checkpoint');
  if (!Number.isInteger(value.seq) || value.seq <= previous.seq) {
    throw taskError('TASK_CHECKPOINT_ORDER', 'Checkpoint sequence must increase monotonically.');
  }
  if (typeof value.stage !== 'string' || !CODE.test(value.stage)) {
    throw taskError('TASK_CHECKPOINT_INVALID', 'Checkpoint stage is invalid.');
  }
  if (!Number.isInteger(value.progress) || value.progress < previous.progress || value.progress > 100) {
    throw taskError('TASK_PROGRESS_REGRESSION', 'Task progress cannot move backwards or exceed 100.');
  }
  if (value.data !== undefined && !plainObject(value.data)) {
    throw taskError('TASK_CHECKPOINT_INVALID', 'Checkpoint data must be an object.');
  }
  return {
    seq: value.seq,
    stage: value.stage,
    progress: value.progress,
    data: value.data === undefined ? {} : safeObject(value.data, PERSISTENT_TASK_MAX_CHECKPOINT_BYTES - 256, 'TASK_CHECKPOINT_INVALID', 'Checkpoint data')
  };
}
function withRevision(task, patch, now) {
  return { ...task, ...patch, revision: task.revision + 1, updatedAt: now };
}
function assertRunning(task, event) {
  if (task.status !== 'running') throw taskError('TASK_TRANSITION_INVALID', `Cannot ${event} a task in state ${task.status}.`);
}

/**
 * Creates metadata only. The request transcript and any private attachments must
 * live in a separately encrypted durable payload store, never in Render Workflow args.
 */
export function createPersistentTask({
  ownerId,
  sourceChatId = '',
  id = randomUUID(),
  now = Date.now(),
  maxDurationMs = PERSISTENT_TASK_MAX_DURATION_MS,
  maxAttempts = 6
} = {}) {
  if (!OWNER_ID.test(String(ownerId || ''))) throw new TypeError('A Firebase owner UID is required.');
  if (!TASK_ID.test(String(id || ''))) throw new TypeError('A UUID task ID is required.');
  if (!Number.isSafeInteger(now) || now < 1) throw new TypeError('A valid creation timestamp is required.');
  if (!Number.isSafeInteger(maxDurationMs) || maxDurationMs < 60_000 || maxDurationMs > PERSISTENT_TASK_MAX_DURATION_MS) {
    throw new TypeError('Persistent task duration must be between one minute and 48 hours.');
  }
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 12) throw new TypeError('Persistent task attempts must be between 1 and 12.');
  if (sourceChatId && (typeof sourceChatId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(sourceChatId))) {
    throw new TypeError('Source chat ID is invalid.');
  }
  return {
    schema: 1,
    id,
    ownerId,
    sourceChatId,
    status: 'queued',
    createdAt: now,
    updatedAt: now,
    deadlineAt: now + maxDurationMs,
    revision: 1,
    attempts: 0,
    maxAttempts,
    leaseVersion: 0,
    leaseUntil: 0,
    wakeAt: 0,
    checkpoint: { seq: 0, stage: 'queued', progress: 0, data: {} },
    resultRef: null,
    failureCode: '',
    cancelCode: ''
  };
}

/**
 * Applies one optimistic, fenced state transition. The caller must persist the
 * returned object with a Firestore updateTime/revision precondition.
 */
export function transitionPersistentTask(task, event, { expectedRevision, now = Date.now() } = {}) {
  assertTask(task);
  assertRevision(task, expectedRevision);
  if (!plainObject(event) || typeof event.type !== 'string') throw taskError('TASK_EVENT_INVALID', 'Persistent task event is invalid.');
  if (!Number.isSafeInteger(now) || now < task.createdAt) throw taskError('TASK_TIME_INVALID', 'Persistent task time is invalid.');

  if (event.type === 'cancel') {
    if (TERMINAL.has(task.status)) throw taskError('TASK_TERMINAL', 'A completed or stopped task cannot be cancelled.');
    const reason = event.reasonCode || 'user_cancelled';
    if (typeof reason !== 'string' || !CODE.test(reason)) throw taskError('TASK_EVENT_INVALID', 'Cancellation reason is invalid.');
    return withRevision(task, { status: 'cancelled', cancelCode: reason, leaseUntil: 0, wakeAt: 0 }, now);
  }

  if (event.type === 'expire') {
    if (TERMINAL.has(task.status)) return task;
    if (now < task.deadlineAt) throw taskError('TASK_NOT_EXPIRED', 'Persistent task has not reached its deadline.');
    return withRevision(task, { status: 'failed', failureCode: 'deadline_exceeded', failedAt: now, leaseUntil: 0, wakeAt: 0 }, now);
  }

  if (TERMINAL.has(task.status)) throw taskError('TASK_TERMINAL', 'A completed or stopped task is immutable.');
  if (now >= task.deadlineAt) throw taskError('TASK_DEADLINE_EXCEEDED', 'Persistent task deadline has elapsed.');

  switch (event.type) {
    case 'claim': {
      if (!['queued', 'waiting'].includes(task.status)) throw taskError('TASK_TRANSITION_INVALID', `Cannot claim a task in state ${task.status}.`);
      if (task.status === 'waiting' && task.wakeAt > now) throw taskError('TASK_NOT_DUE', 'Persistent task is waiting for its next scheduled step.');
      if (task.attempts >= task.maxAttempts) throw taskError('TASK_ATTEMPTS_EXHAUSTED', 'Persistent task has exhausted its attempt budget.');
      const leaseMs = validLeaseDuration(event.leaseMs ?? 120_000);
      return withRevision(task, {
        status: 'running', attempts: task.attempts + 1, leaseVersion: task.leaseVersion + 1,
        leaseUntil: Math.min(task.deadlineAt, now + leaseMs), wakeAt: 0,
        startedAt: task.startedAt || now, failureCode: ''
      }, now);
    }
    case 'renew': {
      assertRunning(task, 'renew'); assertLease(task, event.leaseVersion, now);
      const leaseMs = validLeaseDuration(event.leaseMs ?? 120_000);
      return withRevision(task, { leaseUntil: Math.min(task.deadlineAt, Math.max(task.leaseUntil, now + leaseMs)) }, now);
    }
    case 'checkpoint': {
      assertRunning(task, 'checkpoint'); assertLease(task, event.leaseVersion, now);
      return withRevision(task, { checkpoint: checkpointValue(task.checkpoint, event.checkpoint) }, now);
    }
    case 'yield': {
      assertRunning(task, 'yield'); assertLease(task, event.leaseVersion, now);
      const wakeAt = event.wakeAt;
      if (!Number.isSafeInteger(wakeAt) || wakeAt <= now || wakeAt > task.deadlineAt) throw taskError('TASK_WAKE_TIME_INVALID', 'Next wake time must be after now and before the task deadline.');
      const checkpoint = event.checkpoint ? checkpointValue(task.checkpoint, event.checkpoint) : task.checkpoint;
      return withRevision(task, { status: 'waiting', attempts: 0, wakeAt, leaseUntil: 0, checkpoint, failureCode: '' }, now);
    }
    case 'recover_lease': {
      if (task.status !== 'running') throw taskError('TASK_TRANSITION_INVALID', 'Only a running task can recover an expired worker lease.');
      if (!Number.isSafeInteger(task.leaseUntil) || task.leaseUntil <= 0 || task.leaseUntil > now) throw taskError('TASK_LEASE_ACTIVE', 'Worker lease has not expired.');
      if (task.attempts >= task.maxAttempts) return withRevision(task, { status: 'failed', wakeAt: 0, leaseUntil: 0, failureCode: 'attempts_exhausted', failedAt: now }, now);
      return withRevision(task, { status: 'waiting', wakeAt: now, leaseUntil: 0, failureCode: 'worker_lease_expired' }, now);
    }
    case 'fail': {
      assertRunning(task, 'fail'); assertLease(task, event.leaseVersion, now);
      const code = event.failureCode || 'worker_failed';
      if (typeof code !== 'string' || !CODE.test(code)) throw taskError('TASK_EVENT_INVALID', 'Failure code is invalid.');
      const retryAfterMs = event.retryAfterMs ?? 0;
      if (!Number.isSafeInteger(retryAfterMs) || retryAfterMs < 0 || retryAfterMs > 60 * 60_000) throw taskError('TASK_EVENT_INVALID', 'Retry delay is invalid.');
      const mayRetry = event.retryable === true && task.attempts < task.maxAttempts && now + retryAfterMs < task.deadlineAt;
      return withRevision(task, mayRetry
        ? { status: 'waiting', wakeAt: now + retryAfterMs, leaseUntil: 0, failureCode: code }
        : { status: 'failed', wakeAt: 0, leaseUntil: 0, failureCode: code, failedAt: now }, now);
    }
    case 'complete': {
      assertRunning(task, 'complete'); assertLease(task, event.leaseVersion, now);
      const resultRef = safeObject(event.resultRef, PERSISTENT_TASK_MAX_RESULT_REF_BYTES, 'TASK_RESULT_INVALID', 'Result reference');
      if (typeof resultRef.kind !== 'string' || !['chat_message', 'file', 'report'].includes(resultRef.kind) ||
          typeof resultRef.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(resultRef.id)) {
        throw taskError('TASK_RESULT_INVALID', 'Result reference must identify a supported owned artifact.');
      }
      return withRevision(task, { status: 'completed', attempts: 0, checkpoint: { seq: task.checkpoint.seq + 1, stage: 'completed', progress: 100, data: {} }, resultRef, completedAt: now, leaseUntil: 0, wakeAt: 0 }, now);
    }
    default: throw taskError('TASK_EVENT_INVALID', 'Unsupported persistent task event.');
  }
}

/** Safe, content-free status projection for the authenticated task owner. */
export function publicPersistentTaskStatus(task) {
  assertTask(task);
  return {
    id: task.id,
    status: task.status,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    deadlineAt: task.deadlineAt,
    attempts: task.attempts,
    maxAttempts: task.maxAttempts,
    revision: task.revision,
    progress: task.checkpoint.progress,
    stage: task.checkpoint.stage,
    resultAvailable: task.status === 'completed' && !!task.resultRef,
    failureCode: task.failureCode || ''
  };
}

export function isPersistentTaskTerminal(status) {
  return TERMINAL.has(status);
}
