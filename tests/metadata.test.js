import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseHtml, elements, getAttr } from '../lib/html-dom.js';

const document = parseHtml(fs.readFileSync('public/index.html', 'utf8'));
const all = tag => elements(document).filter(node => node.tagName === tag);
const find = (tag, attrs = {}) => all(tag).find(node => Object.entries(attrs).every(([name, value]) => getAttr(node, name) === value)) || null;
const attr = (tag, attrs, name) => getAttr(find(tag, attrs), name);

test('search and share descriptions describe Pongy AI, not developer setup', () => {
  const description = attr('meta', { name: 'description' }, 'content');
  assert(description.startsWith('Pongy AI —'));
  assert(description.length >= 100 && description.length <= 180);
  assert(description.includes('напоминания'));
  assert(description.includes('файлами'));
  assert(!description.includes('персональный помощник'));
  assert.equal(attr('meta', { property: 'og:description' }, 'content'), description);
  assert.equal(attr('meta', { name: 'twitter:description' }, 'content'), description);
  assert(!/API|Render|настройк|гаранти/.test(description));
});

test('canonical and preview image use the public HTTPS hostname', () => {
  const image = attr('meta', { property: 'og:image' }, 'content');
  assert.equal(attr('link', { rel: 'canonical' }, 'href'), 'https://pongy-ai.devs.surf/');
  assert.equal(attr('meta', { property: 'og:url' }, 'content'), 'https://pongy-ai.devs.surf/');
  assert.equal(image, 'https://pongy-ai.devs.surf/favicon.png');
  assert.equal(attr('meta', { name: 'twitter:image' }, 'content'), image);
  assert.equal(attr('meta', { property: 'og:type' }, 'content'), 'website');
  assert.equal(attr('meta', { property: 'og:title' }, 'content'), 'Pongy AI');
  assert.equal(attr('meta', { name: 'twitter:title' }, 'content'), 'Pongy AI');
  assert.equal(attr('meta', { property: 'og:image:alt' }, 'content'), 'Логотип Pongy AI');
  assert.equal(attr('meta', { name: 'twitter:card' }, 'content'), 'summary');
  assert.equal(getAttr(all('html')[0], 'lang'), 'en');
  assert.equal(all('meta').some(node => getAttr(node, 'name') === 'robots' && (getAttr(node, 'content') || '').includes('noindex')), false);
});
