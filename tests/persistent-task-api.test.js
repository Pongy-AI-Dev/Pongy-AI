import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { loadConfig } from '../lib/config.js';
import { FirebaseAuth } from '../lib/firebase.js';
import { createApp } from '../server.js';
import { publicPersistentTaskStatus } from '../lib/persistent-task-state.js';

const IDENTITIES = [
  { uid: 'firebase-owner-0001', email: 'admin@example.test', refreshToken: 'refresh-owner-0001', developer: true },
  { uid: 'firebase-owner-0002', email: 'second-admin@example.test', refreshToken: 'refresh-owner-0002', developer: true },
  { uid: 'firebase-user-0003', email: 'ordinary-user@example.test', refreshToken: 'refresh-user-0003', developer: false }
];

function createMemoryTaskStore() {
  const documents = new Map();
  let sequence = 0;
  return {
    documents,
    async create(task, payload) {
      if (documents.has(task.id)) throw new Error('Duplicate task');
      const row = { task: structuredClone(task), payload: structuredClone(payload), updateTime: 'u' + (++sequence) };
      documents.set(task.id, row);
      return structuredClone(row);
    },
    async get(id, ownerId) {
      const row = documents.get(id);
      return row?.task.ownerId === ownerId ? structuredClone(row) : null;
    },
    async getForWorker(id) {
      const row = documents.get(id);
      return row ? structuredClone(row) : null;
    },
    async save(task, payload, { ownerId, expectedUpdateTime }) {
      const row = documents.get(task.id);
      if (!row || row.task.ownerId !== ownerId) {
        throw Object.assign(new Error('Task not found'), { code: 'TASK_NOT_FOUND', status: 404 });
      }
      if (row.updateTime !== expectedUpdateTime || task.revision !== row.task.revision + 1) {
        throw Object.assign(new Error('Task revision conflict'), { code: 'TASK_REVISION_CONFLICT', status: 409 });
      }
      publicPersistentTaskStatus(task);
      const saved = { task: structuredClone(task), payload: structuredClone(payload), updateTime: 'u' + (++sequence) };
      documents.set(task.id, saved);
      return structuredClone(saved);
    }
  };
}

function createFirebaseFixtureFetch() {
  const byRefresh = new Map(IDENTITIES.map(identity => [identity.refreshToken, identity]));
  const byUid = new Map(IDENTITIES.map(identity => [identity.uid, identity]));
  return async (url, options = {}) => {
    const target = String(url);
    if (target.includes('securetoken.googleapis.com')) {
      const refreshToken = new URLSearchParams(String(options.body || '')).get('refresh_token');
      const identity = byRefresh.get(refreshToken);
      if (!identity) return Response.json({ error: { message: 'INVALID_REFRESH_TOKEN' } }, { status: 400 });
      const payload = {
        aud: 'fixture-project',
        iss: 'https://securetoken.google.com/fixture-project',
        sub: identity.uid
      };
      const idToken = 'eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.' + Buffer.from(JSON.stringify(payload)).toString('base64url') + '.fixture-signature';
      return Response.json({ id_token: idToken, refresh_token: refreshToken, expires_in: '3600', user_id: identity.uid });
    }
    if (target.includes('identitytoolkit.googleapis.com/v1/accounts:lookup')) {
      let uid = '';
      try { uid = JSON.parse(Buffer.from(JSON.parse(String(options.body || '{}')).idToken.split('.')[1], 'base64url').toString('utf8')).sub; } catch {}
      const identity = byUid.get(uid);
      if (!identity) return Response.json({ error: { message: 'INVALID_ID_TOKEN' } }, { status: 400 });
      return Response.json({ users: [{ localId: identity.uid, email: identity.email, emailVerified: true, createdAt: '1700000000000' }] });
    }
    if (target.includes('firestore.googleapis.com')) {
      return Response.json({ error: { message: 'temporary fixture outage' } }, { status: 503 });
    }
    throw new Error('Unexpected fixture request: ' + target);
  };
}

async function makeFixture({ persistent = false } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pongy-persistent-api-'));
  const env = {
    DATA_DIR: directory,
    RENDER: 'true',
    NODE_ENV: 'test',
    FRONTEND_URL: 'https://fixture.example',
    FIREBASE_API_KEY: 'fixture-firebase-key',
    FIREBASE_PROJECT_ID: 'fixture-project',
    FIREBASE_FIRESTORE_ENABLED: 'true',
    JWT_SECRET: 'persistent-api-fixture-jwt-secret-'.repeat(2),
    SESSION_SECRET: 'persistent-api-fixture-session-secret-'.repeat(2)
  };
  const config = loadConfig(env, directory);
  config.developerEmails = IDENTITIES.filter(identity => identity.developer).map(identity => identity.email);
  const fetchImpl = createFirebaseFixtureFetch();
  const firebase = new FirebaseAuth(config, fetchImpl);
  let taskStore;
  const workflowCalls = [];
  const workflow = {
    async start(taskId) {
      workflowCalls.push(taskId);
      return { accepted: true, runId: 'run-' + workflowCalls.length };
    }
  };
  const persistentExecutor = async ({ task }) => ({
    complete: true,
    progress: 100,
    summary: 'Completed',
    text: 'Persistent task completed: ' + task.id
  });
  let dependencies;
  if (persistent) {
    config.persistentTaskStoreEnabled = true;
    config.persistentWorkflowEnabled = true;
    config.persistentExecutorMode = 'text';
    config.persistentWorkflowInternalToken = 'fixture-internal-token-' + 'x'.repeat(32);
    taskStore = createMemoryTaskStore();
    dependencies = { persistentTaskStore: taskStore, persistentWorkflow: workflow, persistentPlasmonExecutor: persistentExecutor };
  }
  const runtime = createApp({ config, fetchImpl, dependencies });
  const tokens = new Map();
  for (const identity of IDENTITIES) {
    const inserted = runtime.db.prepare('INSERT INTO users(email,email_verified,firebase_uid) VALUES(?,1,?)').run(identity.email, identity.uid);
    const userId = Number(inserted.lastInsertRowid);
    const token = jwt.sign({
      id: userId,
      v: 0,
      fuid: identity.uid,
      fr: firebase.seal(identity.refreshToken, identity.uid),
      sid: 'fixture-session-' + identity.uid,
      email: identity.email
    }, config.jwtSecret, { algorithm: 'HS256', issuer: 'pongy-server', audience: 'pongy-web', expiresIn: '30d' });
    tokens.set(identity.uid, token);
  }
  const server = await new Promise(resolve => {
    const instance = runtime.app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  let ipSequence = 10;
  return {
    base, config, runtime, server, taskStore, workflowCalls, tokens,
    async request(uid, route, init = {}) {
      const headers = new Headers(init.headers || {});
      if (uid) headers.set('Cookie', 'pongy_session=' + tokens.get(uid));
      headers.set('X-Forwarded-For', '198.51.100.' + ipSequence++);
      if (uid && init.method && init.method !== 'GET') headers.set('Origin', base);
      if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
      return fetch(base + route, { ...init, headers });
    },
    async close() {
      await new Promise(resolve => server.close(resolve));
      runtime.close();
      fs.rmSync(directory, { recursive: true, force: true });
    }
  };
}

test('Persistent HTTP routes enforce Firebase developer ownership and execute only authenticated workflow steps', async t => {
  const fixture = await makeFixture({ persistent: true });
  t.after(() => fixture.close());
  assert.ok(fixture.runtime.persistentTaskService, 'Persistent service should exist only with all feature gates enabled');

  const nonDeveloper = await fixture.request(IDENTITIES[2].uid, '/api/persistent-tasks', {
    method: 'POST', body: JSON.stringify({ prompt: 'A normal verified account must not access the developer runtime.' })
  });
  assert.equal(nonDeveloper.status, 403);
  assert.equal((await nonDeveloper.json()).code, 'PERSISTENT_ACCOUNT_REQUIRED');
  assert.equal(fixture.taskStore.documents.size, 0, 'Non-developer requests must not create durable tasks');

  const createdResponse = await fixture.request(IDENTITIES[0].uid, '/api/persistent-tasks', {
    method: 'POST', body: JSON.stringify({ prompt: 'Prepare a compact project outline.', profile: 'general', locale: 'en' })
  });
  assert.equal(createdResponse.status, 202);
  assert.match(createdResponse.headers.get('cache-control') || '', /no-store/i);
  const created = await createdResponse.json();
  assert.equal(created.workflowStarted, true);
  assert.equal(created.task.status, 'queued');
  assert.equal(JSON.stringify(created).includes('compact project outline'), false, 'Create response must not expose the private prompt');
  const taskId = created.task.id;

  const ownerRead = await fixture.request(IDENTITIES[0].uid, '/api/persistent-tasks/' + taskId);
  assert.equal(ownerRead.status, 200);
  assert.equal((await ownerRead.json()).task.id, taskId);

  const foreignRead = await fixture.request(IDENTITIES[1].uid, '/api/persistent-tasks/' + taskId);
  assert.equal(foreignRead.status, 404, 'A different verified developer must not discover the task');
  const foreignStart = await fixture.request(IDENTITIES[1].uid, '/api/persistent-tasks/' + taskId + '/start', { method: 'POST' });
  assert.equal(foreignStart.status, 404, 'A different owner must not start the task');
  const ownerStart = await fixture.request(IDENTITIES[0].uid, '/api/persistent-tasks/' + taskId + '/start', { method: 'POST' });
  assert.equal(ownerStart.status, 202);

  const foreignCancel = await fixture.request(IDENTITIES[1].uid, '/api/persistent-tasks/' + taskId + '/cancel', { method: 'POST' });
  assert.equal(foreignCancel.status, 404, 'A different owner must not cancel the task');
  const ownerCancel = await fixture.request(IDENTITIES[0].uid, '/api/persistent-tasks/' + taskId + '/cancel', { method: 'POST' });
  assert.equal(ownerCancel.status, 200);
  assert.equal((await ownerCancel.json()).task.status, 'cancelled');

  const secondCreated = await fixture.request(IDENTITIES[0].uid, '/api/persistent-tasks', {
    method: 'POST', body: JSON.stringify({ prompt: 'Create a second short project outline.' })
  });
  assert.equal(secondCreated.status, 202);
  const secondTask = await secondCreated.json();
  const internalPath = '/api/internal/persistent-tasks/' + secondTask.task.id + '/advance';
  const rejected = await fixture.request(null, internalPath, { method: 'POST', headers: { 'x-pongy-workflow-token': 'wrong-token' }, body: '{}' });
  assert.equal(rejected.status, 401);
  assert.equal((await rejected.json()).code, 'PONGY_WORKFLOW_AUTH_FAILED');

  const advanced = await fixture.request(null, internalPath, {
    method: 'POST', headers: { 'x-pongy-workflow-token': fixture.config.persistentWorkflowInternalToken }, body: '{}'
  });
  assert.equal(advanced.status, 200);
  assert.equal((await advanced.json()).status, 'completed');
  const completed = await fixture.request(IDENTITIES[0].uid, '/api/persistent-tasks/' + secondTask.task.id);
  assert.equal(completed.status, 200);
  const finalTask = await completed.json();
  assert.equal(finalTask.task.status, 'completed');
  assert.match(finalTask.result, /^Persistent task completed:/);
  const quota = fixture.runtime.db.prepare('SELECT n FROM message_weekly WHERE account = ?').get(IDENTITIES[0].email);
  assert.equal(quota?.n, 0.25, 'A successful Persistent step must settle its bounded quota reservation');
  const reservations = fixture.runtime.db.prepare('SELECT state, cost FROM message_reservations WHERE account = ?').all(IDENTITIES[0].email);
  assert.deepEqual(reservations, [{ state: 'completed', cost: 0.25 }]);
});

test('Persistent remains unavailable with the default-off configuration and rejects unauthenticated workflow triggers', async t => {
  const fixture = await makeFixture();
  t.after(() => fixture.close());
  assert.equal(fixture.runtime.persistentTaskService, null);
  assert.equal(fixture.config.persistentTaskStoreEnabled, false);
  assert.equal(fixture.config.persistentWorkflowEnabled, false);

  const create = await fixture.request(IDENTITIES[0].uid, '/api/persistent-tasks', {
    method: 'POST', body: JSON.stringify({ prompt: 'This must remain disabled.' })
  });
  assert.equal(create.status, 503);
  assert.equal((await create.json()).code, 'PERSISTENT_NOT_AVAILABLE');

  const trigger = await fixture.request(null, '/api/internal/persistent-tasks/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/advance', {
    method: 'POST', body: '{}'
  });
  assert.equal(trigger.status, 401);
  assert.equal((await trigger.json()).code, 'PONGY_WORKFLOW_AUTH_FAILED');
});