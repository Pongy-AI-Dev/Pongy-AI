import { flow } from '@renderinc/sdk/workflows';

const TASK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TERMINAL = new Set(['completed', 'failed', 'cancelled']);
const MIN_SLEEP_MS = 60_000;
const MAX_SLEEP_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_ADVANCES = 4_500;
const RESPONSE_LIMIT = 8 * 1024;

function safeStatus(value) {
  if (!value || typeof value !== 'object' ||
      !['queued', 'running', 'waiting', 'completed', 'failed', 'cancelled'].includes(value.status) ||
      !Number.isInteger(value.progress) || value.progress < 0 || value.progress > 100 ||
      !Number.isInteger(value.attempts) || value.attempts < 0 ||
      !Number.isInteger(value.revision) || value.revision < 1) {
    throw new Error('Persistent task service returned an invalid status.');
  }
  const waitMs = Number(value.waitMs || 0);
  if (!Number.isSafeInteger(waitMs) || waitMs < 0 || waitMs > MAX_SLEEP_MS) {
    throw new Error('Persistent task service returned an invalid wait interval.');
  }
  const failureCode = typeof value.failureCode === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(value.failureCode)
    ? value.failureCode : '';
  return {
    status: value.status,
    progress: value.progress,
    attempts: value.attempts,
    revision: value.revision,
    waitMs,
    failureCode
  };
}

async function readJsonBounded(response) {
  if (!response.body) return null;
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > RESPONSE_LIMIT) {
        await reader.cancel().catch(() => {});
        throw new Error('Persistent task status response exceeded its limit.');
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  if (!bytes) return null;
  return JSON.parse(Buffer.concat(chunks, bytes).toString('utf8'));
}

export function createPersistentWorkflowAdvance({
  appUrl = process.env.PONGY_WORKFLOW_APP_URL,
  internalToken = process.env.PONGY_WORKFLOW_INTERNAL_TOKEN,
  fetchImpl = fetch,
  timeoutMs = 20_000
} = {}) {
  if (typeof appUrl !== 'string' || !appUrl.trim()) {
    throw new TypeError('PONGY_WORKFLOW_APP_URL is required.');
  }
  let origin;
  try { origin = new URL(appUrl); }
  catch { throw new TypeError('PONGY_WORKFLOW_APP_URL must be a valid URL.'); }
  const localHttp = ['localhost', '127.0.0.1'].includes(origin.hostname) && origin.protocol === 'http:';
  if (origin.protocol !== 'https:' && !localHttp) {
    throw new TypeError('PONGY_WORKFLOW_APP_URL must use HTTPS.');
  }
  if (origin.username || origin.password || origin.search || origin.hash || origin.pathname !== '/') {
    throw new TypeError('PONGY_WORKFLOW_APP_URL must contain only an origin.');
  }
  if (typeof internalToken !== 'string' || internalToken.length < 32) {
    throw new TypeError('PONGY_WORKFLOW_INTERNAL_TOKEN must contain at least 32 characters.');
  }
  if (typeof fetchImpl !== 'function' || !Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 30_000) {
    throw new TypeError('Persistent workflow transport settings are invalid.');
  }
  const endpoint = new URL('/api/internal/persistent-tasks/', origin);
  return async taskId => {
    if (typeof taskId !== 'string' || !TASK_ID.test(taskId)) {
      throw new TypeError('Persistent task ID must be a UUID.');
    }
    let response;
    try {
      response = await fetchImpl(new URL(encodeURIComponent(taskId) + '/advance', endpoint), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          'x-pongy-workflow-token': internalToken
        },
        body: '{}',
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'error'
      });
    } catch {
      const error = new Error('Pongy task service is temporarily unreachable.');
      error.code = 'PONGY_TASK_SERVICE_UNAVAILABLE';
      error.retryable = true;
      throw error;
    }
    if (response.status === 429 || response.status >= 500) {
      await response.body?.cancel().catch(() => {});
      const error = new Error('Pongy task service is temporarily busy.');
      error.code = response.status === 429 ? 'PONGY_TASK_SERVICE_RATE_LIMITED' : 'PONGY_TASK_SERVICE_UNAVAILABLE';
      error.retryable = true;
      throw error;
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      const error = new Error(response.status === 401 || response.status === 403
        ? 'Pongy task service rejected workflow authentication.'
        : response.status === 404
          ? 'Persistent task was not found.'
          : 'Pongy task service rejected the workflow step.');
      error.code = response.status === 401 || response.status === 403 ? 'PONGY_WORKFLOW_AUTH_FAILED'
        : response.status === 404 ? 'PERSISTENT_TASK_NOT_FOUND' : 'PONGY_TASK_STEP_REJECTED';
      error.retryable = false;
      throw error;
    }
    let payload;
    try { payload = await readJsonBounded(response); }
    catch {
      const error = new Error('Pongy task service returned an invalid status response.');
      error.code = 'PONGY_TASK_STATUS_INVALID';
      error.retryable = true;
      throw error;
    }
    return safeStatus(payload);
  };
}

export async function runPersistentTaskFlow(ctx, taskId, { advance, maxAdvances = MAX_ADVANCES } = {}) {
  if (typeof taskId !== 'string' || !TASK_ID.test(taskId)) {
    throw new TypeError('Persistent task ID must be a UUID.');
  }
  const runAdvance = advance || createPersistentWorkflowAdvance();
  if (typeof runAdvance !== 'function') {
    throw new TypeError('Persistent task advance function is required.');
  }
  if (!Number.isInteger(maxAdvances) || maxAdvances < 1 || maxAdvances > MAX_ADVANCES) {
    throw new TypeError('Persistent workflow advance limit is invalid.');
  }

  let latest = null;
  for (let index = 0; index < maxAdvances; index += 1) {
    latest = await ctx.step('advance-' + index, () => runAdvance(taskId), {
      retry: { maxRetries: 3, waitDurationMs: 1_000, backoffScaling: 2 }
    });
    latest = safeStatus(latest);
    if (TERMINAL.has(latest.status)) {
      return { status: latest.status, progress: latest.progress, revision: latest.revision, failureCode: latest.failureCode };
    }
    if (latest.waitMs > 0) {
      await ctx.sleep(Math.max(MIN_SLEEP_MS, Math.min(MAX_SLEEP_MS, latest.waitMs)));
    } else if (latest.status === 'waiting') {
      await ctx.sleep(MIN_SLEEP_MS);
    }
  }

  // Do not silently claim completion when the bounded flow iteration budget is reached.
  return {
    status: latest?.status || 'waiting',
    progress: latest?.progress || 0,
    revision: latest?.revision || 1,
    failureCode: 'workflow_advance_limit'
  };
}

export const persistentTaskFlow = flow(
  { name: 'persist_task', plan: 'flex', timeoutSeconds: 24 * 60 * 60 },
  async (ctx, taskId) => runPersistentTaskFlow(ctx, taskId)
);

export const persistentWorkflowConstants = Object.freeze({
  name: 'persist_task',
  flowSlugSuffix: '/persist_task',
  maxAdvances: MAX_ADVANCES,
  maxRunDurationSeconds: 24 * 60 * 60,
  maxSleepMs: MAX_SLEEP_MS,
  stepRetryCount: 3
});
