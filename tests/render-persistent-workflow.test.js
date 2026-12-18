import test from 'node:test';
import assert from 'node:assert/strict';
import { RenderPersistentWorkflowClient, renderPersistentWorkflowConstants } from '../lib/render-persistent-workflow.js';

const TASK_ID='9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const SLUG='pongy-persistent/persist_task';
const API_KEY='render-api-key-fixture-0123456789';
const response=(status,body=null,headers={})=>new Response(body===null?null:JSON.stringify(body),{status,headers:{'content-type':'application/json',...headers}});
function client(fetchImpl,extra={}){return new RenderPersistentWorkflowClient({apiKey:API_KEY,flowSlug:SLUG,fetchImpl,sleepImpl:async()=>{},...extra});}

test('starts the documented Render Flow endpoint with only an opaque task ID',async()=>{
 let request;
 const result=await client(async(url,init)=>{request={url,init,body:JSON.parse(init.body)};return response(202,{id:'frn_abc123',status:'pending'});}).start(TASK_ID);
 assert.equal(request.url,'https://api.render.com/v1/flow-runs');
 assert.equal(request.init.method,'POST');assert.equal(request.init.redirect,'error');
 assert.equal(request.init.headers.Authorization,'Bearer '+API_KEY);
 assert.equal(request.body.flow,SLUG);assert.deepEqual(request.body.input,{taskId:TASK_ID});
 assert.equal(request.body.idempotencyKey,'pongy-persistent-task-'+TASK_ID);
 assert.deepEqual(Object.keys(request.body).sort(),['flow','idempotencyKey','input']);
 assert.deepEqual(result,{accepted:true,status:202,flowSlug:SLUG,taskId:TASK_ID,runId:'frn_abc123',idempotencyKey:'pongy-persistent-task-'+TASK_ID,attempts:1});
 assert.equal(renderPersistentWorkflowConstants.api,'https://api.render.com/v1/flow-runs');
});

test('accepts an empty 202 response without inventing a flow run ID',async()=>{
 const result=await client(async()=>response(202)).start(TASK_ID);
 assert.equal(result.accepted,true);assert.equal(result.runId,null);
});

test('retries transient HTTP failures with the exact same idempotency key',async()=>{
 const bodies=[],waits=[];let calls=0;
 const value=client(async(_url,init)=>{bodies.push(JSON.parse(init.body));return ++calls===1?response(503,{error:'private infra detail'}):response(202,{id:'frn_recovered'});},{sleepImpl:async ms=>waits.push(ms)});
 const result=await value.start(TASK_ID);
 assert.equal(result.attempts,2);assert.equal(calls,2);assert.deepEqual(waits,[150]);
 assert.equal(bodies[0].idempotencyKey,bodies[1].idempotencyKey);
 assert.deepEqual(bodies[0].input,bodies[1].input);
});

test('retries a transient network failure without exposing the API key',async()=>{
 let calls=0;const value=client(async()=>{if(++calls===1)throw new Error('socket error with '+API_KEY);return response(202);});
 const result=await value.start(TASK_ID);assert.equal(result.accepted,true);assert.equal(calls,2);
});

test('uses Retry-After for a short 429 and returns a bounded retry delay for a long one',async()=>{
 let calls=0,waits=[];const value=client(async()=>++calls===1?response(429,null,{'retry-after':'1'}):response(202),{sleepImpl:async ms=>waits.push(ms)});
 assert.equal((await value.start(TASK_ID)).accepted,true);assert.deepEqual(waits,[1000]);
 let longCalls=0;const long=client(async()=>{longCalls++;return response(429,null,{'retry-after':'5'});});
 await assert.rejects(()=>long.start(TASK_ID),e=>e.code==='RENDER_WORKFLOW_RATE_LIMITED'&&e.retryAfterMs===5000);
 assert.equal(longCalls,1);
});

test('does not retry authorization, permission or missing workflow errors and sanitizes messages',async()=>{
 for(const [status,code] of [[401,'RENDER_WORKFLOW_AUTH_FAILED'],[403,'RENDER_WORKFLOW_AUTH_FAILED'],[404,'RENDER_WORKFLOW_NOT_FOUND']]){
  let calls=0;const value=client(async()=>{calls++;return response(status,{message:'secret details '+API_KEY});});
  await assert.rejects(()=>value.start(TASK_ID),e=>e.code===code&&!e.message.includes(API_KEY)&&!e.message.includes('secret details'));
  assert.equal(calls,1);
 }
});

test('validates task UUID, API key, flow slug and bounded transport options',async()=>{
 let calls=0;const fetchImpl=async()=>{calls++;return response(202);};
 await assert.rejects(()=>client(fetchImpl).start('../'+TASK_ID),{code:'TASK_ID_INVALID'});
 assert.equal(calls,0);
 for(const value of [undefined,'','not a slug','workflow only','workflow/flow?query'])assert.throws(()=>new RenderPersistentWorkflowClient({apiKey:API_KEY,flowSlug:value}),/PONGY_PERSISTENT_WORKFLOW_SLUG/);
 assert.throws(()=>new RenderPersistentWorkflowClient({apiKey:'short',flowSlug:SLUG}),/RENDER_API_KEY/);
 assert.throws(()=>new RenderPersistentWorkflowClient({apiKey:API_KEY,flowSlug:SLUG,timeoutMs:100}),/timeout/);
 assert.throws(()=>new RenderPersistentWorkflowClient({apiKey:API_KEY,flowSlug:SLUG,maxAttempts:4}),/attempts/);
});

test('treats a 202 oversized response as accepted without retaining its body',async()=>{
 const huge='{"id":"'+('x'.repeat(20_000))+'"}';
 const result=await client(async()=>new Response(huge,{status:202,headers:{'content-type':'application/json'}})).start(TASK_ID);
 assert.equal(result.accepted,true);assert.equal(result.runId,null);
});
