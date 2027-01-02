import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ORIGIN = 'https://pongy-ai.devs.surf';
const KEY_FILE = path.join('public', 'pongy-ai-indexnow-key.txt');
const SITEMAP_FILE = path.join('public', 'sitemap.xml');
const INDEXNOW_API = 'https://api.indexnow.org/indexnow';

export function parsePublicSitemap(sitemap) {
  const urls = String(sitemap)
    .split('<loc>')
    .slice(1)
    .map((part) => part.split('</loc>')[0].trim())
    .filter(Boolean);

  if (!urls.length) throw new Error('Sitemap does not contain any URLs.');
  const host = new URL(ORIGIN).host;

  for (const value of urls) {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.host !== host || url.username || url.password) {
      throw new Error('Sitemap contains a URL outside the configured HTTPS host.');
    }
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) {
      throw new Error('Sitemap must not contain private API or authentication URLs.');
    }
  }
  return urls;
}

async function fetchText(fetchImpl, url) {
  const response = await fetchImpl(url, {
    method: 'GET',
    redirect: 'error',
    headers: { 'User-Agent': 'PongyAI-IndexNow/1.0' },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    throw new Error('Public discovery asset is not live yet (HTTP ' + response.status + ').');
  }
  return response.text();
}

export async function submitIndexNow({
  fetchImpl = fetch,
  cwd = process.cwd(),
  attempts = 12,
  delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = (message) => process.stdout.write(message + String.fromCharCode(10)),
} = {}) {
  const [keyText, sitemap] = await Promise.all([
    fs.readFile(path.resolve(cwd, KEY_FILE), 'utf8'),
    fs.readFile(path.resolve(cwd, SITEMAP_FILE), 'utf8'),
  ]);
  const key = keyText.trim();
  if (!/^[a-f0-9]{32}$/i.test(key)) throw new Error('IndexNow key file is invalid.');

  const urls = parsePublicSitemap(sitemap);
  let liveVerified = false;
  let lastError;

  // Render deploys asynchronously after a push. Never notify engines until
  // both public assets are served by production and match this commit.
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const [liveKey, liveSitemap] = await Promise.all([
        fetchText(fetchImpl, ORIGIN + '/pongy-ai-indexnow-key.txt'),
        fetchText(fetchImpl, ORIGIN + '/sitemap.xml'),
      ]);
      if (liveKey.trim() !== key) {
        throw new Error('The public IndexNow key does not match the deployed key yet.');
      }
      const liveUrls = parsePublicSitemap(liveSitemap);
      if (JSON.stringify(liveUrls) !== JSON.stringify(urls)) {
        throw new Error('The public sitemap does not match the current release yet.');
      }
      liveVerified = true;
      break;
    } catch (error) {
      lastError = error;
      if (attempt === attempts) break;
      await delay(Math.min(30000, 5000 * attempt));
    }
  }

  if (!liveVerified) {
    throw new Error(
      'IndexNow submission was withheld because production assets did not verify: ' +
      (lastError?.message || 'verification failed')
    );
  }

  const response = await fetchImpl(INDEXNOW_API, {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      host: new URL(ORIGIN).host,
      key,
      keyLocation: ORIGIN + '/pongy-ai-indexnow-key.txt',
      urlList: urls,
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (response.status !== 200 && response.status !== 202) {
    throw new Error('IndexNow returned HTTP ' + response.status + '.');
  }
  log('IndexNow accepted ' + urls.length + ' public URLs (HTTP ' + response.status + ').');
  return { accepted: true, count: urls.length, status: response.status };
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath && pathToFileURL(invokedPath).href === import.meta.url) {
  submitIndexNow().catch((error) => {
    process.stderr.write('IndexNow submission failed: ' + (error?.message || 'Unknown error') + String.fromCharCode(10));
    process.exitCode = 1;
  });
}
