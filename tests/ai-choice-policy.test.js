import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync('public/ai-choice-policy.js','utf8');
function policy(){const window={};vm.runInNewContext(source,{window,Object});return window.PongyAIChoicePolicy;}

test('Plus model and Max mode are restricted to Plus',()=>{const p=policy();assert.equal(p.requiresPaid('extra','medium'),true);assert.equal(p.requiresPaid('standard','max'),true);assert.equal(p.requiresPaid('standard','high'),false);});
test('expired Plus subscription returns model and Max to safe free choices',()=>{const p=policy(),v=p.normalize('extra','extra',false,false,1,false);assert.equal(v.agent,'standard');assert.equal(v.thinking,'ultra');assert.equal(v.changed,true);});
test('active Plus model retains Max while ordinary modes remain available',()=>{const p=policy(),v=p.normalize('extra','max',true,false,1,false),free=p.normalize('standard','high',false,false,1,false),flash=p.normalize('flash','middle',false,false,1,false),legacy=p.normalize('low','middle',false,false,1,false);assert.equal(v.agent,'extra');assert.equal(v.thinking,'max');assert.equal(v.changed,false);assert.equal(free.agent,'standard');assert.equal(free.thinking,'high');assert.equal(free.changed,false);assert.equal(flash.thinking,'medium');assert.equal(legacy.agent,'low');});
test('older agent aliases migrate to the current model profiles',()=>{const p=policy();for(const id of ['reasoning','coding','vision']){const result=p.normalize(id,'middle',false,false,1,false);assert.equal(result.agent,id);assert.equal(result.thinking,'medium');}assert.equal(p.normalize('low','extra',false,false,1,false).thinking,'ultra');});
test('new users default to Pongy 2 Lattice and Auto; legacy Boson remains selectable',()=>{const p=policy();assert.equal(p.normalize(undefined,undefined,false,false).agent,'standard');assert.equal(p.normalize(undefined,undefined,false,false).thinking,'auto');assert.equal(p.normalize('low','auto',false,false).agent,'low');});
test('Plasmon remains exclusive to verified developers',()=>{const p=policy();assert.equal(p.normalize('plasmon','auto',false,false,1,false).agent,'standard');assert.equal(p.normalize('plasmon','auto',false,true,1,false).agent,'plasmon');assert.equal(p.normalize('plasmon','auto',true,false,1,false).agent,'standard');});
test('Persistent requires the developer model and a real runtime',()=>{const p=policy();assert.equal(p.normalize('plasmon','persistent',false,true,1,false).thinking,'auto');assert.equal(p.normalize('plasmon','persistent',false,true,1,true).thinking,'persistent');assert.equal(p.normalize('standard','persistent',false,true,1,true).thinking,'auto');});
test('speed boost migrates only to supported 1x, 1.5x, 2x and 3x values',()=>{const p=policy();assert.deepEqual([1,1.5,2,3,7,'fast'].map(p.normalizeSpeed),[1,1.5,2,3,1,1]);assert.equal(p.normalize('standard','auto',false,false,3).speedMultiplier,3);});
