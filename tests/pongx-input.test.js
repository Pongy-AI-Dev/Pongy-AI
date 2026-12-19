import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source=fs.readFileSync('pongx/bin/pongx.js','utf8');

test('PongX normalizes readline results before returning them to command handlers',()=>{
 assert.match(source,/const ask=async prompt=>\{const message=String\(prompt\?\?''\)/);
 assert.match(source,/return typeof value==='string'\?value:''/);
 assert.match(source,/try\{const value=await rl\.question\(''\);return typeof value==='string'\?value:'';\}catch\{return '';\}/);
});

test('the interactive command loop checks the input type before calling trim',()=>{
 assert.match(source,/if\(typeof prompt!=='string'\)break;const line=prompt\.trim\(\)/);
});

test('the prompt helper treats closed or unavailable input as an empty answer rather than throwing undefined.trim',()=>{
 assert.match(source,/catch\{return '';\}/);
 assert.match(source,/if\(typeof prompt!=='string'\)break;const line=prompt\.trim\(\)/);
});
