import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const origin = 'https://pongy-ai.devs.surf';
const read = (file) => fs.readFileSync(file, 'utf8');

test('robots and sitemap expose only the official public hostname and public information routes', () => {
  const robots = read('public/robots.txt');
  const sitemap = read('public/sitemap.xml');
  assert.match(robots, /Disallow: \/api\//);
  assert.match(robots, /Disallow: \/auth\//);
  assert.ok(robots.includes('Sitemap: ' + origin + '/sitemap.xml'));
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.ok(urls.length >= 8);
  assert.ok(urls.includes(origin + '/'));
  for (const value of urls) {
    const url = new URL(value);
    assert.equal(url.origin, origin);
    assert.ok(!url.pathname.startsWith('/api/'));
    assert.ok(!url.pathname.startsWith('/auth/'));
  }
});

test('homepage metadata describes the product and includes valid structured data', () => {
  const html = read('public/index.html');
  assert.match(html, /rel="canonical" href="https:\/\/pongy-ai\.devs\.surf\//);
  assert.match(html, /name="description"/);
  assert.match(html, /rel="sitemap"/);
  assert.match(html, /href="\/llms\.txt"/);
  assert.match(html, /href="\/icon-system\.css/);
  const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(match, 'JSON-LD not found');
  const schema = JSON.parse(match[1]);
  const application = schema['@graph'].find((item) => item['@type'] === 'SoftwareApplication');
  assert.equal(application.name, 'Pongy AI');
  assert.equal(application.softwareVersion, '0.29.6');
  assert.ok(!application.offers, 'do not invent a price/offer');
});

test('public information pages have distinct canonical URLs and descriptions', () => {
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
  assert.match(read('public/smart-pc.html'), /name="robots" content="noindex,nofollow"/);
  assert.match(read('public/offline.html'), /name="robots" content="noindex,nofollow"/);
});

test('IndexNow key, submitter and main-only workflow are aligned', () => {
  const key = read('public/pongy-ai-indexnow-key.txt').trim();
  assert.match(key, /^[a-f0-9]{32}$/i);
  const script = read('scripts/submit-indexnow.mjs');
  assert.ok(script.includes('public/pongy-ai-indexnow-key.txt'));
  assert.ok(script.includes('public/sitemap.xml'));
  assert.ok(script.includes('api.indexnow.org/indexnow'));
  const workflow = read('.github/workflows/indexnow.yml');
  assert.match(workflow, /branches: \[main\]/);
  assert.match(workflow, /workflow_dispatch:/);
});

test('voice mascot module remains part of the application bundle', () => {
  const html = read('public/index.html');
  assert.match(html, /src="\/voice-mode\.js\?/);
  assert.ok(fs.existsSync('public/voice-mode.js'));
});

test('shared icon system normalizes nested SVG pointer targets and keyboard focus',()=>{
 const css=read('public/icon-system.css');
 assert.match(css,/:where\(button svg, a svg, \[role="button"\] svg\)/);
 assert.match(css,/pointer-events:none/);
 assert.match(css,/stroke-linecap:round/);
 assert.match(css,/focus-visible/);
 assert.match(css,/prefers-reduced-motion:reduce/);
});
