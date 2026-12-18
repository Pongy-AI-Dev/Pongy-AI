import test from 'node:test';
import assert from 'node:assert/strict';
import { createPersistentTask, transitionPersistentTask, publicPersistentTaskStatus } from '../lib/persistent-task-state.js';
import { advancePersistentTask } from '../lib/persistent-task-runner.js';

const BASE=1_800_000_000_000,OWNER='firebase-user-runner-123';
function memoryStore({task=createPersistentTask({ownerId:OWNER,now:BASE}),payload={prompt:'private request'}}={}){
 const docs=new Map([[task.id,{task,payload,updateTime:'u1'}]]);let counter=1;
 return {
  docs,
  async getForWorker(id){const value=docs.get(id);return value?structuredClone(value):null;},
  async get(id,ownerId){const value=docs.get(id);return value?.task.ownerId===ownerId?structuredClone(value):null;},
  async save(next,payloadValue,{ownerId,expectedUpdateTime}={}){
   const current=docs.get(next.id);if(!current)throw Object.assign(new Error('missing'),{code:'TASK_NOT_FOUND',status:404});
   if(current.task.ownerId!==ownerId||next.ownerId!==ownerId)throw Object.assign(new Error('owner'),{code:'TASK_OWNER_MISMATCH',status:403});
   if(current.updateTime!==expectedUpdateTime||next.revision!==current.task.revision+1)throw Object.assign(new Error('conflict'),{code:'TASK_REVISION_CONFLICT',status:409});
   publicPersistentTaskStatus(next);const saved={task:structuredClone(next),payload:structuredClone(payloadValue),updateTime:'u'+(++counter)};docs.set(next.id,saved);return structuredClone(saved);
  }
 };
}
function claim(task,now=BASE+1){return transitionPersistentTask(task,{type:'claim',leaseMs:120_000},{expectedRevision:task.revision,now});}
const deps=(store,{now=()=>BASE+100,reserve=async()=>({allowed:true,id:'reservation-1'}),settle=async()=>{},execute=async()=>({complete:true,text:'finished result',progress:100,stage:'completed'})}={})=>({taskId:[...store.docs.keys()][0],store,now,reserve,settle,execute});

test('claims a queued task, executes one step, stores result and completes exactly once',async()=>{
 const store=memoryStore(),settlements=[];const args=deps(store,{settle:async(r,v)=>settlements.push([r,v]),execute:async()=>({complete:true,text:'final report',progress:100,stage:'completed',summary:'Finished'})});
 const result=await advancePersistentTask(args);const saved=await store.getForWorker(args.taskId);
 assert.equal(result.status,'completed');assert.equal(result.progress,100);assert.equal(result.resultAvailable,true);
 assert.equal(saved.payload.result,'final report');assert.equal(saved.task.resultRef.id,args.taskId);assert.equal(settlements.length,1);assert.equal(settlements[0][1].success,true);
 const again=await advancePersistentTask(args);assert.equal(again.status,'completed');assert.equal(settlements.length,1);
});

test('commits one intermediate checkpoint, yields and schedules the next step',async()=>{
 const store=memoryStore(),args=deps(store,{now:()=>BASE+100,execute:async()=>({complete:false,text:'planning result',stage:'planning',progress:25,summary:'Created the plan',waitMs:10_000})});
 const result=await advancePersistentTask(args),saved=await store.getForWorker(args.taskId);
 assert.equal(result.status,'waiting');assert.equal(result.progress,25);assert.equal(saved.task.checkpoint.seq,1);assert.equal(saved.task.checkpoint.stage,'planning');
 assert.equal(saved.task.wakeAt,BASE+60_100);assert.equal(saved.payload.history[0].text,'planning result');
});

test('does not execute before a waiting task reaches its wake time',async()=>{
 let task=createPersistentTask({ownerId:OWNER,now:BASE});const first=claim(task,BASE+1);task=transitionPersistentTask(first,{type:'yield',leaseVersion:first.leaseVersion,wakeAt:BASE+30_000,checkpoint:{seq:1,stage:'waiting',progress:10}},{expectedRevision:first.revision,now:BASE+2});
 const store=memoryStore({task}),args=deps(store,{now:()=>BASE+3,execute:async()=>{throw new Error('must not run');}});
 const result=await advancePersistentTask(args);assert.equal(result.status,'waiting');assert.equal(result.waitMs,29_997);
});

test('does not steal an active worker lease',async()=>{
 const store=memoryStore(),task=store.docs.values().next().value.task,claimed=claim(task,BASE+1);
 await store.save(claimed,{prompt:'private request'},{ownerId:OWNER,expectedUpdateTime:'u1'});
 let executed=0;const args=deps(store,{now:()=>BASE+5,execute:async()=>{executed++;return {complete:true,text:'x',progress:100};}});
 const result=await advancePersistentTask(args);assert.equal(result.status,'running');assert.equal(executed,0);assert.ok(result.waitMs>0);
});

test('recovers an expired lease and runs the next fenced attempt',async()=>{
 const store=memoryStore(),task=store.docs.values().next().value.task,claimed=claim(task,BASE+1);
 await store.save(claimed,{prompt:'private request'},{ownerId:OWNER,expectedUpdateTime:'u1'});
 let executed=0;const args=deps(store,{now:()=>BASE+120_002,execute:async()=>{executed++;return {complete:true,text:'recovered',progress:100};}});
 const result=await advancePersistentTask(args);const saved=await store.getForWorker(args.taskId);
 assert.equal(executed,1);assert.equal(result.status,'completed');assert.equal(saved.task.attempts,0);assert.equal(saved.task.leaseVersion,2);
});

test('expires a task at the hard deadline without executing a model step',async()=>{
 const task=createPersistentTask({ownerId:OWNER,now:BASE,maxDurationMs:60_000}),store=memoryStore({task});let executed=0;
 const args=deps(store,{now:()=>BASE+60_000,execute:async()=>{executed++;return {complete:true,text:'late',progress:100};}});
 const result=await advancePersistentTask(args),saved=await store.getForWorker(args.taskId);
 assert.equal(executed,0);assert.equal(result.status,'failed');assert.equal(result.failureCode,'deadline_exceeded');assert.equal(saved.task.failedAt,BASE+60_000);
});

test('quota depletion terminates the task and refunds no nonexistent reservation',async()=>{
 const store=memoryStore();let executed=0,settled=0;const args=deps(store,{reserve:async()=>({allowed:false}),settle:async()=>settled++,execute:async()=>{executed++;return {complete:true,text:'x',progress:100};}});
 const result=await advancePersistentTask(args);assert.equal(result.status,'failed');assert.equal(result.failureCode,'quota_exhausted');assert.equal(executed,0);assert.equal(settled,0);
});

test('settles transient provider failure as a retryable waiting state',async()=>{
 const store=memoryStore();let settleValue;const args=deps(store,{now:()=>BASE+200,settle:async(_r,v)=>{settleValue=v;},execute:async()=>{throw Object.assign(new Error('private provider response'),{code:'AI_RATE_LIMIT',status:429,retryable:true,retryAfterMs:12_000});}});
 const result=await advancePersistentTask(args),saved=await store.getForWorker(args.taskId);
 assert.equal(result.status,'waiting');assert.equal(result.failureCode,'ai_rate_limit');assert.equal(result.waitMs,12_000);assert.equal(saved.task.wakeAt,BASE+12_200);assert.equal(settleValue.success,false);
});

test('settles permanent executor failures and keeps provider detail out of public status',async()=>{
 const store=memoryStore();const args=deps(store,{now:()=>BASE+200,execute:async()=>{throw Object.assign(new Error('private endpoint https://secret.example'),{code:'BAD_INPUT',status:400});}});
 const result=await advancePersistentTask(args),saved=await store.getForWorker(args.taskId);
 assert.equal(result.status,'failed');assert.equal(result.failureCode,'bad_input');assert.equal(JSON.stringify(result).includes('secret.example'),false);assert.equal(saved.task.failedAt,BASE+200);
});

test('returns cancellation if another actor cancels the task while a step is executing',async()=>{
 const store=memoryStore();let done=false;const args=deps(store,{now:()=>BASE+200,execute:async({task})=>{
  const current=await store.getForWorker(task.id),cancelled=transitionPersistentTask(current.task,{type:'cancel',reasonCode:'user_cancelled'},{expectedRevision:current.task.revision,now:BASE+199});await store.save(cancelled,current.payload,{ownerId:OWNER,expectedUpdateTime:current.updateTime});done=true;return {complete:true,text:'should not commit',progress:100};
 }});
 const result=await advancePersistentTask(args),saved=await store.getForWorker(args.taskId);
 assert.equal(done,true);assert.equal(result.status,'cancelled');assert.equal(saved.payload.result,undefined);
});

test('rejects invalid executor output without committing a checkpoint',async()=>{
 const store=memoryStore(),args=deps(store,{execute:async()=>({complete:false,text:'',stage:'bad stage',progress:50})});
 const result=await advancePersistentTask(args);
 const saved=await store.getForWorker(args.taskId);assert.equal(result.status,'failed');assert.equal(result.failureCode,'persistent_step_invalid');assert.equal(saved.task.status,'failed');assert.equal(saved.task.checkpoint.seq,0);
});\n