import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveStagingTarget, summarizeSamples, runStage, consumeBoundedHealthBody } from '../scripts/staging-health-load.mjs';

test('load test requires explicit approval and a staging URL', () => {
  assert.throws(() => resolveStagingTarget({}), /PONGY_LOAD_TEST_APPROVED/);
  assert.throws(() => resolveStagingTarget({ PONGY_LOAD_TEST_APPROVED: 'YES' }), /PONGY_STAGING_URL/);
});

test('load test blocks known production Pongy domains', () => {
  for (const host of ['https://pongy-ai.devs.surf', 'https://pongy-server.onrender.com', 'https://api.devs.surf']) {
    assert.throws(() => resolveStagingTarget({ PONGY_LOAD_TEST_APPROVED: 'YES', PONGY_STAGING_URL: host }), /production Pongy domain/);
  }
});

test('remote targets must use HTTPS and explicitly say staging', () => {
  assert.throws(() => resolveStagingTarget({ PONGY_LOAD_TEST_APPROVED: 'YES', PONGY_STAGING_URL: 'http://staging.example.com' }), /HTTPS/);
  assert.throws(() => resolveStagingTarget({ PONGY_LOAD_TEST_APPROVED: 'YES', PONGY_STAGING_URL: 'https://example.com' }), /identify a staging environment/);
  assert.throws(() => resolveStagingTarget({ PONGY_LOAD_TEST_APPROVED: 'YES', PONGY_STAGING_URL: 'https://notstaging.example.com' }), /identify a staging environment/);
  assert.equal(resolveStagingTarget({ PONGY_LOAD_TEST_APPROVED: 'YES', PONGY_STAGING_URL: 'https://staging.example.com' }), 'https://staging.example.com/healthz');
});

test('local loopback is allowed without remote staging hostname', () => {
  assert.equal(resolveStagingTarget({ PONGY_LOAD_TEST_APPROVED: 'YES', PONGY_STAGING_URL: 'http://127.0.0.1:3000' }), 'http://127.0.0.1:3000/healthz');
});

test('target rejects credentials, paths, query strings and fragments', () => {
  for (const url of [
    'https://user:pass@staging.example.com',
    'https://staging.example.com/api',
    'https://staging.example.com?token=x',
    'https://staging.example.com#fragment'
  ]) {
    assert.throws(() => resolveStagingTarget({ PONGY_LOAD_TEST_APPROVED: 'YES', PONGY_STAGING_URL: url }), /origin/);
  }
});

test('load results report latency percentiles and status distribution', () => {
  const summary = summarizeSamples([
    { status: 200, latencyMs: 10 },
    { status: 200, latencyMs: 20 },
    { status: 503, latencyMs: 40 },
    { status: null, latencyMs: 50 }
  ], 2000);
  assert.equal(summary.requests, 4);
  assert.equal(summary.requestsPerSecond, 2);
  assert.equal(summary.errorRate, 0.5);
  assert.equal(summary.latencyMs.median, 20);
  assert.equal(summary.latencyMs.p95, 50);
  assert.deepEqual(summary.statuses, { '200': 2, '503': 1, network_error: 1 });
});

test('health response bodies are fully drained and strictly bounded', async () => {
  const reader = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(16 * 1024 + 1)); controller.close(); } });
  await assert.rejects(consumeBoundedHealthBody({ body: reader }), /16 KiB/);
  assert.equal(await consumeBoundedHealthBody({ status: 200 }), 0);
});

test('load result treats all non-2xx responses as failed health checks', () => {
  const summary = summarizeSamples([
    { status: 200, latencyMs: 5 },
    { status: 404, latencyMs: 6 },
    { status: 429, latencyMs: 7 },
    { status: 503, latencyMs: 8 }
  ], 1000);
  assert.equal(summary.errorRate, 0.75);
});

test('staging health runner only sends GET requests and respects configured concurrency', async () => {
  let active = 0, maximum = 0, calls = 0;
  const result = await runStage('http://127.0.0.1:3000/healthz', 2, 1000, {
    intervalMs: 250,
    fetchImpl: async (_url, options) => {
      assert.equal(options.method, 'GET');
      active++;
      maximum = Math.max(maximum, active);
      calls++;
      await new Promise(resolve => setTimeout(resolve, 10));
      active--;
      return { status: 200 };
    }
  });
  assert.ok(calls >= 4);
  assert.ok(maximum <= 2);
  assert.equal(result.guardrailPassed, true);
  assert.equal(result.concurrency, 2);
});
