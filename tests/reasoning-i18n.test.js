import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync('public/app.js','utf8');
const start=source.indexOf('var REASONING_TEXT=');
const end=source.indexOf(';\nfunction reasoningText',start)+1;
assert.ok(start>=0&&end>start,'reasoning translation dictionary must exist');
const sandbox={};
vm.runInNewContext(source.slice(start,end)+';globalThis.translations=REASONING_TEXT;',sandbox);
const translations=sandbox.translations;
const languages=['en','ru','es','de','fr','nl'];
const labels=['auto','off','low','medium','high','extra_high','ultra','max','persistent','speed','reset','quota'];
const descriptions=['autoDesc','lowDesc','mediumDesc','highDesc','extra_highDesc','ultraDesc','maxDesc','persistentDesc','persistentUnavailable','speedDesc'];

test('reasoning controls contain every label and description in all six interface languages',()=>{
 for(const lang of languages){
  assert.ok(translations[lang],lang+' translation is missing');
  for(const key of [...labels,...descriptions]){
   assert.equal(typeof translations[lang][key],'string',lang+'.'+key+' must be a string');
   assert.ok(translations[lang][key].trim().length>0,lang+'.'+key+' must not be empty');
  }
 }
});

test('each language has a localized Off label and a distinct persistent availability explanation',()=>{
 for(const lang of languages){
  assert.ok(translations[lang].off,lang+' has no Off label');
  assert.ok(translations[lang].persistentUnavailable.length>24,lang+' has no useful Persistent availability explanation');
 }
});

test('reasoning labels and quota descriptions do not silently fall back to raw translation keys',()=>{
 for(const lang of languages){
  for(const key of [...labels,...descriptions])assert.notEqual(translations[lang][key],key,lang+'.'+key+' fell back to its raw key');
 }
});
