import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync('public/smart-pc-panel.js','utf8');
const aliasStart=source.indexOf('const aliases=');
const wakeStart=source.indexOf('function wake(text)');
const wakeEnd=source.indexOf('\nfunction post(',wakeStart);
assert.ok(aliasStart>=0&&wakeStart>aliasStart&&wakeEnd>wakeStart);
const prelude=source.slice(aliasStart,source.indexOf(';',aliasStart)+1);
const functionSource=source.slice(wakeStart,wakeEnd);
const sandbox={};
vm.runInNewContext(prelude+'\n'+functionSource+'\nglobalThis.wake=wake;',sandbox);

test('Smart PC wake parser accepts valid text and ignores missing or empty results',()=>{
 assert.equal(sandbox.wake(undefined),null);
 assert.equal(sandbox.wake(null),null);
 assert.equal(sandbox.wake(42),null);
 assert.equal(sandbox.wake(''),null);
 assert.equal(sandbox.wake('   '),null);
 assert.equal(sandbox.wake('hello there'),null);
 assert.equal(sandbox.wake('Pongy open calculator'),'open calculator');
 assert.equal(sandbox.wake('Понги открой калькулятор'),'открой калькулятор');
});

test('Vosk transcript callback checks the alternative and transcript before trim',()=>{
 assert.match(source,/typeof v\?\.\[0\]\?\.transcript==='string'\?v\[0\]\.transcript\.trim\(\):''/);
 assert.match(source,/if\(!text\)continue/);
});

test('manual send normalizes null and non-string values before trim',()=>{
 assert.match(source,/async function send\(text\)\{text=typeof text==='string'\?text\.trim\(\):''/);
});
