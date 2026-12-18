import test from 'node:test';
import assert from 'node:assert/strict';
import { createPersistentTask, transitionPersistentTask, publicPersistentTaskStatus } from '../lib/persistent-task-state.js';
import { createPersistentTaskService } from '../lib/persistent-task-service.js';

const OWNER='firebase-user-service-123',EMAIL='developer@example.test',NOW=1_800_000_000_000;
function makeStore(){const docs=new Map();let sequence=0;return {docs,async create(task,payload){if(docs.has(task.id))throw Error('duplicate');const row={task:structuredClone(task),payload:structuredClone(payload),updateTime:'u'+(++sequence)};docs.set(task.id,row);return structuredClone(row);},async get(id,owner){const row=docs.get(id);return row?.task.ownerId===owner?structuredClone(row):null;},async getForWorker(id){const row=docs.get(id);return row?structuredClone(row):null;},async save(task,payload,{ownerId,expectedUpdateTime}){const row=docs.get(task.id);if(!row||row.task.ownerId!==ownerId)throw Object.assign(Error('missing'),{code:'TASK_NOT_FOUND',status:404});if(row.updateTime!==expectedUpdateTime||task.revision!==row.task.revision+1)throw Object.assign(Error('conflict'),{code:'TASK_REVISION_CONFLICT',status:409});publicPersistentTaskStatus(task);const saved={task:structuredClone(task),payload:structuredClone(payload),updateTime:'u'+(++sequence)};docs.set(task.id,saved);return structuredClone(saved);}};}
function service({start=async id=>({accepted:true,runId:'flow_'+id}),...extra}={}){const store=makeStore(),workflow={start},api=createPersistentTaskService({store,workflow,...extra});return {store,workflow,api};}

test('creates an owner-bound encrypted task payload and starts the flow with the task ID only',async()=>{
 const {store,api,workflow}=service();let started;workflow.start=async id=>{started=id;return {accepted:true,runId:'flow_123'};};
 const result=await api.create({ownerId:OWNER,email:EMAIL,prompt:'Prepare a careful project plan.',profile:'coding',locale:'ru'});
 assert.equal(result.task.status,'queued');assert.equal(result.workflowStarted,true);assert.equal(result.runId,'flow_123');assert.equal(started,result.task.id);
 const row=await store.get(result.task.id,OWNER);assert.equal(row.payload.prompt,'Prepare a careful project plan.');assert.equal(row.payload.ownerId,OWNER);assert.equal(row.payload.email,EMAIL);
 assert.equal(JSON.stringify(result).includes('project plan'),false);
});

test('rejects invalid owners, untrusted account fields, blank prompts and oversized prompts',async()=>{
 const {api}=service();
 await assert.rejects(()=>api.create({ownerId:'../bad',email:EMAIL,prompt:'Do work'}),{code:'PERSISTENT_OWNER_INVALID'});
 await assert.rejects(()=>api.create({ownerId:OWNER,email:'not-an-email',prompt:'Do work'}),{code:'PERSISTENT_ACCOUNT_INVALID'});
 await assert.rejects(()=>api.create({ownerId:OWNER,email:EMAIL,prompt:'  '}),{code:'PERSISTENT_PROMPT_INVALID'});
 await assert.rejects(()=>api.create({ownerId:OWNER,email:EMAIL,prompt:'x'.repeat(12_001)}),{code:'PERSISTENT_PROMPT_INVALID'});
 await assert.rejects(()=>api.create({ownerId:OWNER,email:EMAIL,prompt:'Do work',profile:'image'}),{code:'PERSISTENT_PROFILE_INVALID'});
});

test('keeps task queued when Render trigger fails and safely allows retry with the same task ID',async()=>{
 const {api,workflow}=service();let calls=0;workflow.start=async id=>{calls++;if(calls===1)throw Object.assign(Error('private api key detail'),{code:'RENDER_WORKFLOW_UNAVAILABLE'});return {accepted:true,runId:'flow_retried'};};
 const created=await api.create({ownerId:OWNER,email:EMAIL,prompt:'Keep this task queued.'});assert.equal(created.workflowStarted,false);assert.equal(created.task.status,'queued');
 const retried=await api.start(OWNER,created.task.id);assert.equal(retried.started,true);assert.equal(retried.runId,'flow_retried');assert.equal(calls,2);
});

test('owner can retrieve completed result, but another owner cannot enumerate or read it',async()=>{
 const {store,api}=service();const created=await api.create({ownerId:OWNER,email:EMAIL,prompt:'private task'}),row=await store.get(created.task.id,OWNER);
 const t=row.task.createdAt;const running=transitionPersistentTask(row.task,{type:'claim'},{expectedRevision:row.task.revision,now:t+1});const claimed=await store.save(running,row.payload,{ownerId:OWNER,expectedUpdateTime:row.updateTime});const complete=transitionPersistentTask(claimed.task,{type:'complete',leaseVersion:claimed.task.leaseVersion,resultRef:{kind:'report',id:row.task.id}},{expectedRevision:claimed.task.revision,now:t+2});
 await store.save(complete,{...claimed.payload,result:'Finished result'},{ownerId:OWNER,expectedUpdateTime:claimed.updateTime});
 assert.equal((await api.get(OWNER,created.task.id)).result,'Finished result');assert.equal(await api.get('another-firebase-user',created.task.id),null);
});

test('owner cancellation is durable and terminal; foreign owner cannot cancel',async()=>{
 let time=NOW+1;const store=makeStore(),workflow={start:async()=>({accepted:true})},api=createPersistentTaskService({store,workflow,advanceOptions:{now:()=>time}});
 const created=await api.create({ownerId:OWNER,email:EMAIL,prompt:'cancel me'});
 assert.equal(await api.cancel('another-firebase-user',created.task.id),null);
 const cancelled=await api.cancel(OWNER,created.task.id);assert.equal(cancelled.changed,true);assert.equal(cancelled.task.status,'cancelled');
 const again=await api.cancel(OWNER,created.task.id);assert.equal(again.changed,false);assert.equal(again.task.status,'cancelled');
});

test('start and cancel return 404 for foreign or missing task IDs',async()=>{
 const {api}=service();assert.equal(await api.get(OWNER,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),null);assert.equal(await api.start(OWNER,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),null);assert.equal(await api.cancel(OWNER,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),null);
});
