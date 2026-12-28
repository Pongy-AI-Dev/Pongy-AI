import fs from 'node:fs/promises';

const ORIGIN = 'https://pongy-ai.devs.surf';
const KEY_FILE = 'public/pongy-ai-indexnow-key.txt';
const SITEMAP_FILE = 'public/sitemap.xml';
const API_URL = 'https://api.indexnow.org/indexnow';

async function main() {
  const [keyText, sitemap] = await Promise.all([
    fs.readFile(KEY_FILE, 'utf8'),
    fs.readFile(SITEMAP_FILE, 'utf8'),
  ]);
  const key = keyText.trim();
  if (!/^[a-f0-9]{32}$/i.test(key)) throw new Error('IndexNow key file is invalid.');

  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1].trim());
  if (!urls.length) throw new Error('Sitemap does not contain any URLs.');
  const expectedHost = new URL(ORIGIN).host;
  for (const value of urls) {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.host !== expectedHost) {
      throw new Error('Sitemap contains a URL outside the configured HTTPS host.');
    }
  }

  const response = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      host: expectedHost,
      key,
      keyLocation: ORIGIN + '/pongy-ai-indexnow-key.txt',
      urlList: urls,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (response.status !== 200 && response.status !== 202) {
    const detail = (await response.text()).slice(0, 400);
    throw new Error('IndexNow returned HTTP ' + response.status + (detail ? ': ' + detail : ''));
  }
  process.stdout.write('IndexNow accepted ' + urls.length + ' public URLs (HTTP ' + response.status + ').\n');
}

main().catch((error) => {
  process.stderr.write('IndexNow submission failed: ' + (error?.message || 'Unknown error') + '\n');
  process.exitCode = 1;
});
