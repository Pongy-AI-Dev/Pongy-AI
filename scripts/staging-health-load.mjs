import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const PRODUCTION_HOSTS = new Set(['pongy-ai.devs.surf', 'pongy-server.onrender.com']);
const STAGES = [1, 2, 5, 10, 20];
const REQUEST_TIMEOUT_MS = 5000;
const MAX_P95_MS = 1500;
const MAX_ERROR_RATE = 0.05;
const MAX_CONSECUTIVE_5XX = 3;

export function resolveStagingTarget(env = process.env) {
  if (env.PONGY_LOAD_TEST_APPROVED !== 'YES') throw new Error('Set PONGY_LOAD_TEST_APPROVED=YES only after approving a staging test window.');
  const raw = String(env.PONGY_STAGING_URL || '').trim();
  if (!raw) throw new Error('PONGY_STAGING_URL is required.');
  let parsed;
  try { parsed = new URL(raw); } catch { throw new Error('PONGY_STAGING_URL must be a valid absolute URL.'); }
  if (parsed.username || parsed.password || parsed.search || parsed.hash || !['/', ''].includes(parsed.pathname)) {
    throw new Error('PONGY_STAGING_URL must contain only an origin, without credentials, path, query or fragment.');
  }
  const host = parsed.hostname.toLowerCase();
  const loopback = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host);
  if (PRODUCTION_HOSTS.has(host) || host === 'devs.surf' || host.endsWith('.devs.surf')) throw new Error('Refusing to send load-test traffic to a production Pongy domain.');
  if (loopback) {
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Local staging URL must use HTTP or HTTPS.');
  } else {
    if (parsed.protocol !== 'https:') throw new Error('Remote staging URLs must use HTTPS.');
    if (!/(^|[.-])staging([.-]|$)/i.test(host)) throw new Error('Remote host name must explicitly identify a staging environment.');
  }
  return new URL('/healthz', parsed.origin).toString();
}

function percentile(sorted, fraction) {
  if (!sorted.length) return null;
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)];
}

export function summarizeSamples(samples, durationMs) {
  const latencies = samples.map(x => x.latencyMs).filter(Number.isFinite).sort((a, b) => a - b);
  const statuses = {};
  for (const sample of samples) {
    const key = sample.status === null ? 'network_error' : String(sample.status);
    statuses[key] = (statuses[key] || 0) + 1;
  }
  const requests = samples.length;
  const errors = samples.filter(x => x.status === null || x.status < 200 || x.status >= 300).length;
  return {
    requests,
    requestsPerSecond: durationMs > 0 ? Number((requests / (durationMs / 1000)).toFixed(2)) : 0,
    errorRate: requests ? Number((errors / requests).toFixed(4)) : 0,
    latencyMs: {
      median: percentile(latencies, 0.50),
      p95: percentile(latencies, 0.95),
      p99: percentile(latencies, 0.99),
      max: latencies.length ? latencies[latencies.length - 1] : null
    },
    statuses
  };
}

export async function consumeBoundedHealthBody(response, maxBytes = 16 * 1024) {
  const body = response?.body;
  if (!body || typeof body.getReader !== "function") return 0;
  const reader = body.getReader();
  let bytes = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value?.byteLength || 0;
      if (bytes > maxBytes) {
        try { await reader.cancel(); } catch {}
        throw new Error("Health response exceeded the 16 KiB body limit.");
      }
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }
  return bytes;
}
export async function runStage(url, concurrency, durationMs, {
  fetchImpl = globalThis.fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
  intervalMs = 1000,
  now = () => performance.now()
} = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('A fetch implementation is required.');
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 20) throw new Error('Concurrency must be between 1 and 20.');
  if (!Number.isFinite(durationMs) || durationMs < 1000 || durationMs > 600000) throw new Error('Stage duration must be between 1 second and 10 minutes.');
  const started = now();
  const deadline = started + durationMs;
  const samples = [];
  let stopReason = '';
  let consecutive5xx = 0;
  let stop = false;

  async function worker() {
    while (!stop && now() < deadline) {
      const requestStart = now();
      let status = null;
      try {
        const response = await fetchImpl(url, {
          method: 'GET',
          headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs)
        });
        await consumeBoundedHealthBody(response);
        const responseStatus = Number(response.status);
        status = Number.isInteger(responseStatus) && responseStatus >= 100 && responseStatus <= 599 ? responseStatus : null;
        if (status >= 500) consecutive5xx++;
        else consecutive5xx = 0;
      } catch {
        status = null;
        consecutive5xx = 0;
      }
      const latencyMs = Math.max(0, now() - requestStart);
      samples.push({ status, latencyMs });
      const elapsed = Math.max(1, now() - started);
      const summary = summarizeSamples(samples, elapsed);
      if (consecutive5xx >= MAX_CONSECUTIVE_5XX) {
        stopReason = 'three consecutive 5xx responses';
        stop = true;
      } else if (samples.length >= 20 && summary.errorRate > MAX_ERROR_RATE) {
        stopReason = 'server/network error rate exceeded 5%';
        stop = true;
      } else if (samples.length >= 20 && summary.latencyMs.p95 > MAX_P95_MS) {
        stopReason = 'p95 latency exceeded 1500 ms';
        stop = true;
      }
      if (!stop && now() < deadline) await new Promise(resolve => setTimeout(resolve, intervalMs));
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const elapsedMs = Math.max(1, now() - started);
  return { concurrency, durationMs: elapsedMs, ...summarizeSamples(samples, elapsedMs), stopReason: stopReason || null, guardrailPassed: !stopReason };
}

function boundedSeconds(value, fallback, name) {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 600) throw new Error(name + ' must be an integer from 1 to 600.');
  return n;
}

async function main() {
  const url = resolveStagingTarget();
  const quick = process.env.PONGY_LOAD_PROFILE === 'quick';
  if (process.env.PONGY_LOAD_PROFILE && !['quick', 'full'].includes(process.env.PONGY_LOAD_PROFILE)) throw new Error('PONGY_LOAD_PROFILE must be "quick" or "full".');
  const stageSeconds = boundedSeconds(process.env.PONGY_LOAD_STAGE_SECONDS, quick ? 10 : 60, 'PONGY_LOAD_STAGE_SECONDS');
  const soakSeconds = boundedSeconds(process.env.PONGY_LOAD_SOAK_SECONDS, quick ? 30 : 600, 'PONGY_LOAD_SOAK_SECONDS');
  const maxConcurrency = Number(process.env.PONGY_LOAD_MAX_CONCURRENCY || 20);
  if (![1, 2, 5, 10, 20].includes(maxConcurrency)) throw new Error('PONGY_LOAD_MAX_CONCURRENCY must be one of 1, 2, 5, 10 or 20.');
  const intervalMs = Number(process.env.PONGY_LOAD_INTERVAL_MS || 1000);
  if (!Number.isInteger(intervalMs) || intervalMs < 250 || intervalMs > 5000) throw new Error('PONGY_LOAD_INTERVAL_MS must be between 250 and 5000.');
  const stages = STAGES.filter(n => n <= maxConcurrency);
  const results = [];
  console.log('Target: ' + url + ' (read-only GET /healthz)');
  console.log('Profile: ' + (quick ? 'quick' : 'full') + '; max concurrency: ' + maxConcurrency);
  for (const concurrency of stages) {
    console.log('Starting ramp stage: ' + concurrency + ' client(s), ' + stageSeconds + 's.');
    const result = await runStage(url, concurrency, stageSeconds * 1000, { intervalMs });
    results.push({ stage: 'ramp', ...result });
    console.log(JSON.stringify(results[results.length - 1]));
    if (!result.guardrailPassed) break;
  }
  const last = results[results.length - 1];
  if (last && last.guardrailPassed) {
    console.log('Starting soak stage: ' + last.concurrency + ' client(s), ' + soakSeconds + 's.');
    const result = await runStage(url, last.concurrency, soakSeconds * 1000, { intervalMs });
    results.push({ stage: 'soak', ...result });
    console.log(JSON.stringify(results[results.length - 1]));
  }
  console.log(JSON.stringify({ target: url, results }, null, 2));
  if (results.some(x => !x.guardrailPassed)) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error('[staging-load-test] ' + error.message);
    process.exitCode = 1;
  });
}
