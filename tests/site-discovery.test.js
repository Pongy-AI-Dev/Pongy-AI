import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parsePublicSitemap } from '../scripts/submit-indexnow.mjs';

const origin = 'https://pongy-ai.devs.surf';
const read = (file) => fs.readFileSync(file, 'utf8');

test('robots explicitly allow public search and AI retrieval while protecting private paths', () => {
  const robots = read('public/robots.txt');
  for (const bot of ['Googlebot', 'Bingbot', 'OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User']) {
    assert.ok(robots.includes('User-agent: ' + bot));
  }
  for (const route of ['/api/', '/auth/']) assert.ok(robots.includes('Disallow: ' + route));
  assert.ok(robots.includes('User-agent: GPTBot\nDisallow: /'));
  assert.ok(robots.includes('User-agent: ClaudeBot\nDisallow: /'));
  assert.ok(robots.includes('User-agent: Google-Extended\nAllow: /'));
  assert.ok(robots.includes('Sitemap: ' + origin + '/sitemap.xml'));
});

test('sitemap contains only the official public hostname and excludes private routes', () => {
  const urls = parsePublicSitemap(read('public/sitemap.xml'));
  assert.ok(urls.length >= 8);
  assert.ok(urls.includes(origin + '/'));
  for (const value of urls) {
    const url = new URL(value);
    assert.equal(url.origin, origin);
    assert.ok(!url.pathname.startsWith('/api/'));
    assert.ok(!url.pathname.startsWith('/auth/'));
  }
  assert.throws(() => parsePublicSitemap('<urlset><url><loc>https://evil.example/x</loc></url></urlset>'), /outside the configured HTTPS host/);
  assert.throws(() => parsePublicSitemap('<urlset><url><loc>http://pongy-ai.devs.surf/x</loc></url></urlset>'), /outside the configured HTTPS host/);
});

test('homepage metadata describes the product and includes structured data and a PWA manifest', () => {
  const html = read('public/index.html');
  assert.ok(html.includes('<meta name="google-site-verification" content="bbvrn4MTdZGgx5NkAjN8RvANFeaDmdWpxW15hj3Z4a4" />'), 'Google Search Console verification tag is missing');
  assert.ok(html.includes('<meta name="yandex-verification" content="c50e3e558019b13e" />'), 'Yandex Webmaster verification tag is missing');
  assert.ok(html.includes('rel="canonical" href="' + origin + '/"'));
  assert.ok(html.includes('name="description"'));
  assert.ok(html.includes('rel="sitemap"'));
  assert.ok(html.includes('href="/llms.txt"'));
  assert.ok(html.includes('rel="manifest" href="/site.webmanifest"'));

  const marker = '<script type="application/ld+json">';
  const start = html.indexOf(marker);
  assert.ok(start >= 0, 'JSON-LD not found');
  const end = html.indexOf('</script>', start);
  const schema = JSON.parse(html.slice(start + marker.length, end));
  const application = schema['@graph'].find((item) => item['@type'] === 'SoftwareApplication');
  assert.equal(application.name, 'Pongy AI');
  assert.equal(application.softwareVersion, '0.29.6');
  assert.ok(!application.offers, 'do not invent a price/offer');

  const manifest = JSON.parse(read('public/site.webmanifest'));
  assert.equal(manifest.name, 'Pongy AI');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192'));
  assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512'));
});

test('all public information pages have distinct canonical URLs and descriptions', () => {
  const pages = [
    ['public/about.html', '/about'],
    ['public/guide.html', '/guide'],
    ['public/security.html', '/security'],
    ['public/privacy.html', '/privacy'],
    ['public/terms.html', '/terms'],
    ['public/copyright.html', '/copyright'],
    ['public/reviews.html', '/reviews'],
    ['public/support.html', '/support'],
    ['public/benchmark.html', '/benchmark'],
  ];
  for (const [file, route] of pages) {
    const html = read(file);
    assert.ok(html.includes('name="description"'), file + ': description missing');
    assert.ok(html.includes('rel="canonical" href="' + origin + route + '"'), file + ': canonical missing');
  }
  assert.ok(read('public/smart-pc.html').includes('name="robots" content="noindex,nofollow"'));
  assert.ok(read('public/offline.html').includes('name="robots" content="noindex,nofollow"'));
});

test('IndexNow key, submitter and workflow are aligned and main-only', () => {
  const key = read('public/pongy-ai-indexnow-key.txt').trim();
  assert.match(key, /^[a-f0-9]{32}$/i);
  const script = read('scripts/submit-indexnow.mjs');
  assert.ok(script.includes("ORIGIN = '" + origin + "'"));
  assert.ok(script.includes("'/pongy-ai-indexnow-key.txt'"));
  assert.ok(script.includes("'/sitemap.xml'"));
  assert.ok(script.includes('api.indexnow.org/indexnow'));
  assert.ok(script.includes('liveKey.trim() !== key'));
  const workflow = read('.github/workflows/indexnow.yml');
  assert.ok(workflow.includes('branches: [main]'));
  assert.ok(workflow.includes("if: github.ref == 'refs/heads/main'"));
  assert.ok(workflow.includes('workflow_dispatch:'));
});

test('voice mascot module remains part of the application bundle', () => {
  const html = read('public/index.html');
  assert.ok(html.includes('src="/voice-mode.js?'));
  assert.ok(fs.existsSync('public/voice-mode.js'));
});


test('IndexNow posts only after the production key and sitemap exactly match this release', async () => {
  const { submitIndexNow } = await import('../scripts/submit-indexnow.mjs');
  const key = read('public/pongy-ai-indexnow-key.txt').trim();
  const sitemap = read('public/sitemap.xml');
  const calls = [];
  let posted;

  const fetchImpl = async (input, options = {}) => {
    const url = String(input);
    calls.push({url, method: options.method || 'GET'});
    if (url.endsWith('/pongy-ai-indexnow-key.txt')) return new Response(key, {status: 200});
    if (url.endsWith('/sitemap.xml')) return new Response(sitemap, {status: 200});
    if (url === 'https://api.indexnow.org/indexnow') {
      posted = JSON.parse(options.body);
      return new Response(null, {status: 202});
    }
    throw new Error('Unexpected URL in IndexNow test.');
  };

  const result = await submitIndexNow({
    fetchImpl,
    cwd: process.cwd(),
    attempts: 1,
    delay: async () => {},
    log: () => {},
  });

  assert.equal(result.accepted, true);
  assert.equal(result.status, 202);
  assert.equal(result.count, parsePublicSitemap(sitemap).length);
  assert.deepEqual(calls.map((item) => item.method), ['GET', 'GET', 'POST']);
  assert.equal(posted.host, 'pongy-ai.devs.surf');
  assert.equal(posted.key, key);
  assert.equal(posted.keyLocation, origin + '/pongy-ai-indexnow-key.txt');
  assert.deepEqual(posted.urlList, parsePublicSitemap(sitemap));
});

test('IndexNow withholds notification if the public production key is not deployed yet', async () => {
  const { submitIndexNow } = await import('../scripts/submit-indexnow.mjs');
  const sitemap = read('public/sitemap.xml');
  const calls = [];
  const fetchImpl = async (input, options = {}) => {
    const url = String(input);
    calls.push({url, method: options.method || 'GET'});
    if (url.endsWith('/pongy-ai-indexnow-key.txt')) return new Response('not-the-deployed-key', {status: 200});
    if (url.endsWith('/sitemap.xml')) return new Response(sitemap, {status: 200});
    if (url === 'https://api.indexnow.org/indexnow') return new Response(null, {status: 202});
    throw new Error('Unexpected URL in IndexNow test.');
  };

  await assert.rejects(
    submitIndexNow({
      fetchImpl,
      cwd: process.cwd(),
      attempts: 1,
      delay: async () => {},
      log: () => {},
    }),
    /IndexNow submission was withheld/
  );
  assert.equal(calls.some((item) => item.method === 'POST'), false);
});

test('public product profile is substantive, accurate and uses the official support channel',()=>{
  const about=read('public/about.html');
  for(const phrase of ['Pongy AI','программным кодом','маршрутизации','Веб-приложение','Windows','Android','pongy.support@gmail.com','/privacy','/security','/guide']) {
    assert.ok(about.includes(phrase),'About page is missing '+phrase);
  }
  assert.ok(!about.includes('tel:'));
  assert.ok(!about.includes('support@pongy' + '.ai'));
  const llms=read('public/llms.txt');
  assert.ok(llms.includes('Official support: pongy.support@gmail.com'));
  assert.ok(llms.includes('not a proprietary general-purpose language model'));
  assert.ok(llms.includes('https://pongy-ai.devs.surf/about'));
});
