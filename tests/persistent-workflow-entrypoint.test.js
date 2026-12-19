import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPersistentWorkflowAdvance,
  runPersistentTaskFlow,
  persistentWorkflowConstants
} from '../workflows/persistent.mjs';

const TASK_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const TOKEN = 'workflow-internal-token-fixture-0123456789-abcdefgh';
const status = (overrides = {}) => ({status:'running',progress:20,attempts:1,revision:2,waitMs:0,failureCode:'',...overrides});
const response = (value, code=200) => new Response(value===null?null:JSON.stringify(value),{status:code,headers:{'content-type':'application/json'}});

function mockContext(){
 const steps=[],sleeps=[];
 return {steps,sleeps,async step(name,fn,options){steps.push({name,options});return fn();},async sleep(ms){sleeps.push(ms);}};
}

test('creates only an HTTPS internal task endpoint and sends just the opaque task UUID',async()=>{
 let request;
 const advance=createPersistentWorkflowAdvance({appUrl:'https://pongy-server.onrender.com',internalToken:TOKEN,fetchImpl:async(url,init)=>{request={url:String(url),init,body:JSON.parse(init.body)};return response(status());}});
 const result=await advance(TASK_ID);
 assert.equal(request.url,'https://pongy-server.onrender.com/api/internal/persistent-tasks/'+TASK_ID+'/advance');
 assert.equal(request.init.method,'POST');assert.equal(request.init.redirect,'error');
 assert.equal(request.init.headers['x-pongy-workflow-token'],TOKEN);
 assert.deepEqual(request.body,{});assert.deepEqual(result,status());
});

test('requires a strong internal token and a trusted HTTPS app origin',()=>{
 for(const value of ['','not-a-url','http://example.com','https://user:pass@example.com','https://example.com/path','https://example.com/?x=1']){
  assert.throws(()=>createPersistentWorkflowAdvance({appUrl:value,internalToken:TOKEN}),/PONGY_WORKFLOW_APP_URL/);
 }
 assert.throws(()=>createPersistentWorkflowAdvance({appUrl:'https://example.com',internalToken:'short'}),/PONGY_WORKFLOW_INTERNAL_TOKEN/);
 assert.throws(()=>createPersistentWorkflowAdvance({appUrl:'https://example.com',internalToken:TOKEN,timeoutMs:100}),/transport/);
});

test('rejects malformed task IDs before sending a request',async()=>{
 let calls=0;const advance=createPersistentWorkflowAdvance({appUrl:'https://example.com',internalToken:TOKEN,fetchImpl:async()=>{calls++;return response(status());}});
 await assert.rejects(()=>advance('../'+TASK_ID),/UUID/);assert.equal(calls,0);
});

test('sanitizes non-success responses and marks retryable versus permanent errors',async()=>{
 const limited=createPersistentWorkflowAdvance({appUrl:'https://example.com',internalToken:TOKEN,fetchImpl:async()=>response({private:'secret'},429)});
 await assert.rejects(()=>limited(TASK_ID),e=>e.retryable===true&&e.code==='PONGY_TASK_SERVICE_RATE_LIMITED'&&!e.message.includes('secret'));
 const auth=createPersistentWorkflowAdvance({appUrl:'https://example.com',internalToken:TOKEN,fetchImpl:async()=>response({private:'secret'},403)});
 await assert.rejects(()=>auth(TASK_ID),e=>e.retryable===false&&e.code==='PONGY_WORKFLOW_AUTH_FAILED'&&!e.message.includes('secret'));
});

test('workflow completes on a terminal task and stores no user content in step values',async()=>{
 const ctx=mockContext(),advance=async()=>status({status:'completed',progress:100,attempts:2,revision:8,waitMs:0});
 const result=await runPersistentTaskFlow(ctx,TASK_ID,{advance});
 assert.deepEqual(result,{status:'completed',progress:100,revision:8,failureCode:''});
 assert.equal(ctx.steps.length,1);assert.equal(ctx.steps[0].name,'advance-0');
 assert.equal(JSON.stringify(result).includes('prompt'),false);
});

test('workflow sleeps only for bounded wait states and resumes with deterministic step names',async()=>{
 const ctx=mockContext();let i=0;
 const advance=async()=>++i===1?status({status:'waiting',waitMs:3000}):status({status:'completed',progress:100,revision:3});
 const result=await runPersistentTaskFlow(ctx,TASK_ID,{advance,maxAdvances:3});
 assert.equal(result.status,'completed');assert.deepEqual(ctx.sleeps,[60000]);
 assert.deepEqual(ctx.steps.map(s=>s.name),['advance-0','advance-1']);
 assert.deepEqual(ctx.steps[0].options,{retry:{maxRetries:3,waitDurationMs:1000,backoffScaling:2}});
});

test('workflow does not loop beyond its configured advance budget or claim a false completion',async()=>{
 const ctx=mockContext();let i=0;const advance=async()=>{i++;return status({revision:i});};
 const result=await runPersistentTaskFlow(ctx,TASK_ID,{advance,maxAdvances:3});
 assert.equal(i,3);assert.equal(result.status,'running');assert.equal(result.failureCode,'workflow_advance_limit');
});

test('workflow constants match Render limits and the registered flow name',()=>{
 assert.equal(persistentWorkflowConstants.name,'persist_task');
 assert.equal(persistentWorkflowConstants.maxRunDurationSeconds,86400);
 assert.ok(persistentWorkflowConstants.maxAdvances*2<10000);
 assert.ok(persistentWorkflowConstants.maxSleepMs<=30*24*60*60*1000);
});
