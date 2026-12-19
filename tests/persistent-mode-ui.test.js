import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const app=fs.readFileSync('public/app.js','utf8');
const policySource=fs.readFileSync('public/ai-choice-policy.js','utf8');

test('Persistent mode control is absent until the durable runtime is enabled',()=>{
 const start=app.indexOf('function reasoningSliderMarkup(');
 const end=app.indexOf('\\nfunction renderChatModelSelector',start);
 assert.ok(start>=0&&end>start,'reasoning slider renderer must exist');
 const renderer=app.slice(start,end);
 assert.ok(app.includes('var persistentTasksAvailable=false;'),'Persistent must remain off without a configured runner');
 assert.ok(renderer.includes('var persistentControl=persistentTasksAvailable?'),'Persistent UI must be gated by runner availability');
 assert.ok(renderer.includes('persistentControl+'),'the gated control must be the only rendered insertion');
 assert.equal((renderer.match(/data-reasoning-persistent/g)||[]).length,1,'Persistent button markup must exist only inside its availability guard');
});

test('saved Persistent selections safely migrate back to Auto while the runtime is unavailable',()=>{
 const window={};
 vm.runInNewContext(policySource,{window,Object});
 const restored=window.PongyAIChoicePolicy.normalize('plasmon','persistent',false,true,1,false);
 assert.equal(restored.agent,'plasmon');
 assert.equal(restored.thinking,'auto');
 assert.equal(restored.changed,true);
});
