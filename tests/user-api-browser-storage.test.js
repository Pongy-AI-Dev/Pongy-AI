import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const settings=fs.readFileSync('public/settings-panel.js','utf8');

test('legacy API keys are removed from localStorage before the settings UI becomes available',()=>{
 const match=settings.match(/function purgeLegacyApiKeys\(\)\s*\{[\s\S]*?\n  \}/);
 assert.ok(match,'legacy key cleanup must be present in the settings module');
 const values=new Map([
  ['pongy_api_key:owner@example.test','reversible-obfuscated-secret'],
  ['pongy_api_key:second@example.test','another-reversible-secret'],
  ['pongy_api_meta:owner@example.test','{"provider":"openai","model":"fixture"}'],
  ['pongy_api_consent:owner@example.test','1'],
  ['other-setting','keep']
 ]);
 const localStorage={
  get length(){return values.size;},
  key(index){return [...values.keys()][index]??null;},
  removeItem(key){values.delete(key);}
 };
 vm.runInNewContext(match[0]+';purgeLegacyApiKeys();',{localStorage});
 assert.equal([...values.keys()].some(key=>key.startsWith('pongy_api_key:')),false);
 assert.equal(values.get('pongy_api_meta:owner@example.test'),'{"provider":"openai","model":"fixture"}');
 assert.equal(values.get('pongy_api_consent:owner@example.test'),'1');
 assert.equal(values.get('other-setting'),'keep');
});

test('browser API settings persist only non-secret metadata and consent, never the entered API key',()=>{
 assert.match(settings,/purgeLegacyApiKeys\(\);/);
 assert.match(settings,/The API key is not stored here/);
 assert.match(settings,/stored only on the server using AES-GCM encryption/);
 assert.doesNotMatch(settings,/apiLocal\(\s*["']key["']/);
 assert.doesNotMatch(settings,/localStorage\.setItem\(\s*["']pongy_api_key:/);
 assert.match(settings,/key\.value\s*=\s*["']['"]/);
});
