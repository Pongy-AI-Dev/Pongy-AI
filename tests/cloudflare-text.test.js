import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { mountCloudflareBudget } from '../lib/cloudflare-image.js';
import {
  aiConfigured, cloudflareTextCandidates, cloudflareTextEnabled,
  completionRequest, textProvider, CLOUDFLARE_AI_PREFIX, CLOUDFLARE_AI_MODELS
} from '../lib/text-provider.js';

function setupBudget(config, initialTime = Date.UTC(2026, 11, 30, 12)) {
  const db = new Database(':memory:');
  let currentTime = initialTime;
  mountCloudflareBudget(config, db, () => currentTime);
  return { db, config, setTime(value) { currentTime = value; } };
}

function enabledConfig(budget = { reserveNeurons: () => true }) {
  return {
    cloudflareTextEnabled: true,
    cloudflareToken: 'fixture-cloudflare-token',
    cloudflareAccountId: 'a'.repeat(32),
    cloudflareTextDailyNeuronBudget: 4000,
    cloudflareAiDailyNeuronBudget: 8000,
    cloudflareBudget: budget,
    maxOutputTokens: 2048,
    codingOutputTokens: 4096,
    frontendUrl: 'https://pongy.example'
  };
}

test('Cloudflare text inference is disabled unless token, account, budget and explicit flag are present', () => {
  assert.equal(cloudflareTextEnabled({}), false);
  assert.equal(cloudflareTextEnabled({ ...enabledConfig(), cloudflareTextEnabled: false }), false);
  assert.equal(cloudflareTextEnabled({ ...enabledConfig(), cloudflareToken: '' }), false);
  assert.equal(cloudflareTextEnabled({ ...enabledConfig(), cloudflareAccountId: 'bad' }), false);
  assert.equal(cloudflareTextEnabled({ ...enabledConfig(), cloudflareBudget: null }), false);
  assert.equal(aiConfigured({ ...enabledConfig(), cloudflareTextEnabled: true }), true);
});

test('Cloudflare exposes only the allowlisted free Workers AI models and keeps vision routing separate', () => {
  const config = enabledConfig();
  assert.deepEqual(cloudflareTextCandidates(config), [
    CLOUDFLARE_AI_PREFIX + CLOUDFLARE_AI_MODELS.glm,
    CLOUDFLARE_AI_PREFIX + CLOUDFLARE_AI_MODELS.gemma
  ]);
  assert.deepEqual(cloudflareTextCandidates(config, { vision: true }), [
    CLOUDFLARE_AI_PREFIX + CLOUDFLARE_AI_MODELS.gemma
  ]);
  assert.deepEqual(cloudflareTextCandidates(config, { tools: true }), [
    CLOUDFLARE_AI_PREFIX + CLOUDFLARE_AI_MODELS.glm,
    CLOUDFLARE_AI_PREFIX + CLOUDFLARE_AI_MODELS.gemma
  ]);
  assert.deepEqual(cloudflareTextCandidates(config, { vision: true, minContext: 300000 }), []);
  assert.deepEqual(cloudflareTextCandidates(config, { video: true, vision: true }), [
    CLOUDFLARE_AI_PREFIX + CLOUDFLARE_AI_MODELS.gemma
  ], 'Gemma can analyze browser-generated video contact sheets');
  assert.equal(textProvider(CLOUDFLARE_AI_PREFIX + CLOUDFLARE_AI_MODELS.glm), 'cloudflare');
});

test('Cloudflare OpenAI-compatible request uses the official account endpoint and reserves Neurons first', () => {
  let reservation;
  const config = enabledConfig({ reserveNeurons: (purpose, units) => { reservation = { purpose, units }; return true; } });
  const request = completionRequest(config, CLOUDFLARE_AI_PREFIX + CLOUDFLARE_AI_MODELS.glm,
    [{ role: 'user', content: 'Explain a small JavaScript function.' }], [], { profile: 'general' });
  assert.equal(request.url, 'https://api.cloudflare.com/client/v4/accounts/' + config.cloudflareAccountId + '/ai/v1/chat/completions');
  assert.equal(request.options.headers.Authorization, 'Bearer fixture-cloudflare-token');
  const body = JSON.parse(request.options.body);
  assert.equal(body.model, CLOUDFLARE_AI_MODELS.glm);
  assert.equal(body.stream, true);
  assert.equal(reservation.purpose, 'text');
  assert.ok(Number.isSafeInteger(reservation.units) && reservation.units > 0);
});

test('Cloudflare rejects arbitrary model identifiers and fails closed when the Neurons budget is exhausted', () => {
  const config = enabledConfig();
  assert.throws(() => completionRequest(config, CLOUDFLARE_AI_PREFIX + '@cf/attacker/model', []), /not enabled/);
  const exhausted = enabledConfig({ reserveNeurons: () => false });
  assert.throws(
    () => completionRequest(exhausted, CLOUDFLARE_AI_PREFIX + CLOUDFLARE_AI_MODELS.glm, [{ role: 'user', content: 'test' }]),
    error => error.code === 'CLOUDFLARE_NEURON_BUDGET_EXHAUSTED'
  );
});

test('shared Neurons ledger enforces aggregate and per-purpose budgets atomically', () => {
  const config = {
    cloudflareAccountId: 'b'.repeat(32),
    cloudflareAiDailyNeuronBudget: 100,
    cloudflareTextDailyNeuronBudget: 80,
    cloudflareImageDailyNeuronBudget: 40,
    cloudflareImageDailyLimit: 10,
    cloudflareImageSteps: 4
  };
  const { db } = setupBudget(config);
  try {
    assert.equal(config.cloudflareBudget.reserveNeurons('text', 70), true);
    assert.equal(config.cloudflareBudget.reserveNeurons('image', 30), true);
    assert.equal(config.cloudflareBudget.reserveNeurons('text', 1), false, 'aggregate cap must be shared');
    assert.equal(config.cloudflareBudget.reserveNeurons('image', 11), false, 'image-purpose cap must be enforced');
    assert.equal(db.prepare('SELECT SUM(neurons) AS total FROM cloudflare_ai_neuron_budget').get().total, 100);
  } finally { db.close(); }
});

test('Neurons reservations reset at UTC midnight without resetting the previous day record', () => {
  const config = {
    cloudflareAccountId: 'c'.repeat(32),
    cloudflareAiDailyNeuronBudget: 100,
    cloudflareTextDailyNeuronBudget: 100,
    cloudflareImageDailyNeuronBudget: 100,
    cloudflareImageDailyLimit: 10,
    cloudflareImageSteps: 4
  };
  const start = Date.UTC(2026, 11, 30, 23, 59, 59);
  const { db, setTime } = setupBudget(config, start);
  try {
    assert.equal(config.cloudflareBudget.reserveNeurons('text', 90), true);
    assert.equal(config.cloudflareBudget.reserveNeurons('text', 20), false);
    setTime(Date.UTC(2026, 11, 31, 0, 0, 1));
    assert.equal(config.cloudflareBudget.reserveNeurons('text', 90), true);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cloudflare_ai_neuron_budget').get().n, 2);
  } finally { db.close(); }
});

test('Cloudflare image reservations consume the same shared Neurons budget as text', () => {
  const config = {
    cloudflareAccountId: 'd'.repeat(32),
    cloudflareAiDailyNeuronBudget: 100,
    cloudflareTextDailyNeuronBudget: 80,
    cloudflareImageDailyNeuronBudget: 40,
    cloudflareImageDailyLimit: 10,
    cloudflareImageSteps: 4
  };
  const { db } = setupBudget(config);
  try {
    assert.equal(config.cloudflareBudget.reserve(), true);
    const used = db.prepare("SELECT neurons FROM cloudflare_ai_neuron_budget WHERE purpose='image'").get().neurons;
    assert.equal(used, 39);
    assert.equal(config.cloudflareBudget.reserveNeurons('text', 61), true);
    assert.equal(config.cloudflareBudget.reserveNeurons('text', 1), false);
  } finally { db.close(); }
});
