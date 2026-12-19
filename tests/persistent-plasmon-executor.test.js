import test from 'node:test';
import assert from 'node:assert/strict';
import { createPersistentPlasmonExecutor, persistentPlasmonExecutorConstants } from '../lib/persistent-plasmon-executor.js';
import { PLASMON_PREFIX } from '../lib/text-provider.js';

const config={plasmonApiKey:'test-key',plasmonBaseUrl:'https://tooken.example/v1',plasmonModel:'gpt-6.3-astra'};
const task={id:'9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',ownerId:'firebase-user-123456'};
const payload={ownerId:task.ownerId,prompt:'Prepare a careful implementation plan.',profile:'coding',history:[]};
const checkpoint={seq:0,stage:'queued',progress:0,data:{}};
const output=value=>'```json\n'+JSON.stringify(value)+'\n```';

function fakeAI(result){const calls={models:[],completion:[]};return {calls,async models(...args){calls.models.push(args);return [PLASMON_PREFIX+config.plasmonModel,'openrouter/free'];},async agentCompletion(...args){calls.completion.push(args);return typeof result==='function'?result(...args):result;}};}

test('uses only the explicitly configured Plasmon route and returns a bounded step',async()=>{
 const ai=fakeAI(output({complete:false,progress:25,stage:'planning',summary:'Plan outline',text:'First section',waitMs:5000}));
 const execute=createPersistentPlasmonExecutor({ai,config});
 const result=await execute({task,payload,checkpoint,signal:new AbortController().signal});
 assert.equal(result.complete,false);assert.equal(result.progress,25);assert.equal(result.stage,'planning');
 assert.equal(ai.calls.models[0][5],'plasmon');assert.equal(ai.calls.models[0][6],PLASMON_PREFIX+config.plasmonModel);assert.equal(ai.calls.completion[0][0],PLASMON_PREFIX+config.plasmonModel);
});

test('continues from encrypted checkpoint history without repeating old text',async()=>{
 const ai=fakeAI(output({complete:true,progress:100,stage:'completed',summary:'Done',text:'Final answer'}));
 const execute=createPersistentPlasmonExecutor({ai,config});
 await execute({task,payload:{...payload,history:[{seq:1,stage:'research',text:'Earlier saved research'}]},checkpoint:{seq:1,stage:'research',progress:30,data:{}},signal:new AbortController().signal});
 const prompt=ai.calls.completion[0][1].map(m=>m.content).join('\n');
 assert.ok(prompt.includes('Earlier saved research'));assert.ok(prompt.includes('Continue from the saved checkpoint history'));
});

test('never sends task owner ID or credentials to the model prompt',async()=>{
 const ai=fakeAI(output({complete:true,progress:100,stage:'completed',text:'Done'}));
 await createPersistentPlasmonExecutor({ai,config})({task,payload,checkpoint,signal:new AbortController().signal});
 const serialized=JSON.stringify(ai.calls.completion[0][1]);
 assert.equal(serialized.includes(task.ownerId),false);assert.equal(serialized.includes(config.plasmonApiKey),false);
});

test('falls back to a safe final text result when Plasmon returns plain text',async()=>{
 const result=await createPersistentPlasmonExecutor({ai:fakeAI('Here is the final result.'),config})({task,payload,checkpoint,signal:new AbortController().signal});
 assert.equal(result.complete,true);assert.equal(result.progress,100);assert.equal(result.text,'Here is the final result.');
});

test('rejects mismatched owner, missing prompt and invalid model output',async()=>{
 const execute=createPersistentPlasmonExecutor({ai:fakeAI(output({complete:false,progress:10,stage:'planning',text:'next'})),config});
 await assert.rejects(()=>execute({task,payload:{...payload,ownerId:'other-user'},checkpoint}),{code:'PERSISTENT_PAYLOAD_INVALID'});
 await assert.rejects(()=>execute({task,payload:{...payload,prompt:''},checkpoint}),{code:'PERSISTENT_PAYLOAD_INVALID'});
 const invalid=createPersistentPlasmonExecutor({ai:fakeAI(output({complete:false,progress:0,stage:'invalid stage',text:'next'})),config});
 await assert.rejects(()=>invalid({task,payload,checkpoint}),{code:'PERSISTENT_MODEL_OUTPUT_INVALID'});
});

test('fails fast when Plasmon is not configured or task step was cancelled',async()=>{
 assert.throws(()=>createPersistentPlasmonExecutor({ai:fakeAI('text'),config:{}}),/not configured/);
 const controller=new AbortController();controller.abort();
 await assert.rejects(()=>createPersistentPlasmonExecutor({ai:fakeAI('text'),config})({task,payload,checkpoint,signal:controller.signal}),{code:'PERSISTENT_STEP_CANCELLED'});
});

test('declares text-only capability instead of suggesting tool access',()=>{
 assert.equal(persistentPlasmonExecutorConstants.provider,'plasmon-direct');
 assert.ok(persistentPlasmonExecutorConstants.maxOutputChars<=28_000);
});

test('retains the newest checkpoints when history exceeds the context budget',async()=>{
 const ai=fakeAI(output({complete:true,progress:100,stage:'completed',text:'Final answer'}));
 const history=Array.from({length:8},(_,index)=>({seq:index+1,stage:'stage_'+(index+1),text:'x'.repeat(9000)}));
 await createPersistentPlasmonExecutor({ai,config})({task,payload:{...payload,history},checkpoint:{seq:8,stage:'stage_8',progress:90,data:{}},signal:new AbortController().signal});
 const messages=ai.calls.completion[0][1].filter(message=>message.role==='assistant').map(message=>message.content);
 assert.equal(messages.length,7,'only the oldest oversized checkpoint should be trimmed');
 assert.ok(messages.some(message=>message.startsWith('Checkpoint 2 (stage_2):')));
 assert.ok(messages.some(message=>message.startsWith('Checkpoint 8 (stage_8):')));
 assert.ok(!messages.some(message=>message.startsWith('Checkpoint 1 (stage_1):')));
});