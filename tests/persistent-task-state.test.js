import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPersistentTask,
  transitionPersistentTask,
  publicPersistentTaskStatus,
  isPersistentTaskTerminal,
  PERSISTENT_TASK_MAX_DURATION_MS
} from '../lib/persistent-task-state.js';

const start=1_800_000_000_000;
const ownerId='firebaseUser_123456789';
function create(overrides={}){return createPersistentTask({ownerId,now:start,...overrides});}
function transition(task,type,data={},now=task.updatedAt+1){return transitionPersistentTask(task,{type,...data},{expectedRevision:task.revision,now});}
function claim(task,now=task.updatedAt+1){return transition(task,'claim',{leaseMs:30_000},now);}

test('creates a bounded, owner-scoped task with no raw user prompt in its metadata',()=>{
 const task=create({sourceChatId:'chat_123'});
 assert.equal(task.status,'queued');assert.equal(task.ownerId,ownerId);assert.equal(task.sourceChatId,'chat_123');
 assert.equal(task.deadlineAt-start,PERSISTENT_TASK_MAX_DURATION_MS);assert.equal(task.attempts,0);assert.equal(task.revision,1);
 assert.equal(JSON.stringify(task).includes('prompt'),false);
});

test('runs queued task through checkpoint, yield, resume and completion',()=>{
 let task=claim(create());const lease=task.leaseVersion;
 task=transition(task,'checkpoint',{leaseVersion:lease,checkpoint:{seq:1,stage:'research',progress:20,data:{cursor:'source-page-2'}}});
 const wakeAt=start+60_000;task=transition(task,'yield',{leaseVersion:lease,wakeAt,checkpoint:{seq:2,stage:'waiting_for_source',progress:35,data:{cursor:'source-page-3'}}});
 assert.equal(task.status,'waiting');assert.equal(task.checkpoint.progress,35);
 assert.throws(()=>transition(task,'claim',{},wakeAt-1),{code:'TASK_NOT_DUE'});
 task=claim(task,wakeAt);assert.equal(task.attempts,1);assert.equal(task.leaseVersion,lease+1);
 task=transition(task,'complete',{leaseVersion:task.leaseVersion,resultRef:{kind:'report',id:'report_abc123'}},wakeAt+2);
 assert.equal(task.status,'completed');assert.equal(task.checkpoint.progress,100);assert.equal(task.checkpoint.stage,'completed');assert.equal(task.resultRef.id,'report_abc123');
 assert.equal(isPersistentTaskTerminal(task.status),true);
});

test('rejects stale document revisions and stale worker lease tokens',()=>{
 const task=claim(create());
 assert.throws(()=>transitionPersistentTask(task,{type:'checkpoint',leaseVersion:task.leaseVersion,checkpoint:{seq:1,stage:'draft',progress:10}},{expectedRevision:task.revision-1,now:task.updatedAt+1}),{code:'TASK_REVISION_CONFLICT'});
 const recovered=transition(task,'recover_lease',{},task.leaseUntil);
 const resumed=claim(recovered,task.leaseUntil+1);
 assert.throws(()=>transition(resumed,'checkpoint',{leaseVersion:task.leaseVersion,checkpoint:{seq:1,stage:'old_worker',progress:5}}),{code:'TASK_LEASE_STALE'});
});

test('recovers only expired worker leases and fences the old worker',()=>{
 let task=claim(create());
 assert.throws(()=>transition(task,'recover_lease',{},task.leaseUntil-1),{code:'TASK_LEASE_ACTIVE'});
 task=transition(task,'recover_lease',{},task.leaseUntil);
 assert.equal(task.status,'waiting');assert.equal(task.failureCode,'worker_lease_expired');
 const next=claim(task,task.updatedAt+1);assert.equal(next.leaseVersion,2);
});

test('retries transient worker failures only within attempt and deadline budgets',()=>{
 let task=claim(create({maxAttempts:2}));
 task=transition(task,'fail',{leaseVersion:task.leaseVersion,failureCode:'provider_timeout',retryable:true,retryAfterMs:5000});
 assert.equal(task.status,'waiting');assert.equal(task.failureCode,'provider_timeout');
 task=claim(task,task.wakeAt);assert.equal(task.attempts,2);
 task=transition(task,'fail',{leaseVersion:task.leaseVersion,failureCode:'provider_timeout',retryable:true,retryAfterMs:1000});
 assert.equal(task.status,'failed');assert.equal(task.failureCode,'provider_timeout');
});

test('does not retry a transient failure beyond the 48-hour task deadline',()=>{
 let task=transition(create({maxDurationMs:60_000}),'claim',{leaseMs:60_000},start+1);
 task=transition(task,'fail',{leaseVersion:task.leaseVersion,failureCode:'provider_timeout',retryable:true,retryAfterMs:30_000},start+40_000);
 assert.equal(task.status,'failed');
});

test('enforces monotonic checkpoint sequence and progress',()=>{
 let task=claim(create());
 task=transition(task,'checkpoint',{leaseVersion:task.leaseVersion,checkpoint:{seq:1,stage:'planning',progress:40,data:{step:2}}});
 assert.throws(()=>transition(task,'checkpoint',{leaseVersion:task.leaseVersion,checkpoint:{seq:1,stage:'planning',progress:50}}),{code:'TASK_CHECKPOINT_ORDER'});
 assert.throws(()=>transition(task,'checkpoint',{leaseVersion:task.leaseVersion,checkpoint:{seq:2,stage:'planning',progress:20}}),{code:'TASK_PROGRESS_REGRESSION'});
});

test('bounds checkpoint payload, result references and worker lease duration',()=>{
 let task=claim(create());
 assert.throws(()=>transition(task,'checkpoint',{leaseVersion:task.leaseVersion,checkpoint:{seq:1,stage:'writing',progress:10,data:{text:'x'.repeat(30_000)}}}),{code:'TASK_CHECKPOINT_INVALID'});
 assert.throws(()=>transition(create(),'claim',{leaseMs:16*60_000}),{code:'TASK_EVENT_INVALID'});
 assert.throws(()=>transition(task,'complete',{leaseVersion:task.leaseVersion,resultRef:{kind:'secret',id:'abc'}}),{code:'TASK_RESULT_INVALID'});
});

test('allows cancellation from queued/running/waiting and makes it terminal',()=>{
 let task=create();task=transition(task,'cancel',{reasonCode:'user_cancelled'});
 assert.equal(task.status,'cancelled');assert.equal(task.leaseUntil,0);
 assert.throws(()=>transition(task,'claim'),{code:'TASK_TERMINAL'});
 assert.equal(isPersistentTaskTerminal('cancelled'),true);
});

test('expires nonterminal tasks and rejects late claims/completions',()=>{
 let task=create({maxDurationMs:60_000});
 assert.throws(()=>transition(task,'claim',{},task.deadlineAt),{code:'TASK_DEADLINE_EXCEEDED'});
 task=transition(task,'expire',{},task.deadlineAt);
 assert.equal(task.status,'failed');assert.equal(task.failureCode,'deadline_exceeded');
 assert.equal(isPersistentTaskTerminal('failed'),true);
});



test('expired worker lease fails terminally when the retry budget is exhausted',()=>{
 let task=claim(create({maxAttempts:1}));
 task=transition(task,'recover_lease',{},task.leaseUntil);
 assert.equal(task.status,'failed');assert.equal(task.failureCode,'attempts_exhausted');assert.equal(task.wakeAt,0);assert.equal(task.leaseUntil,0);
 assert.equal(isPersistentTaskTerminal(task.status),true);
});

test('renews a live lease but cannot revive an expired lease',()=>{
 let task=claim(create());const lease=task.leaseVersion;
 task=transition(task,'renew',{leaseVersion:lease,leaseMs:60_000});
 assert.ok(task.leaseUntil>start+30_000);
 assert.throws(()=>transition(task,'checkpoint',{leaseVersion:lease,checkpoint:{seq:1,stage:'late',progress:10}},task.leaseUntil),{code:'TASK_LEASE_EXPIRED'});
});

test('completion sets progress to 100 and clears the worker lease',()=>{
 let task=claim(create());
 task=transition(task,'checkpoint',{leaseVersion:task.leaseVersion,checkpoint:{seq:1,stage:'writing',progress:42}});
 task=transition(task,'complete',{leaseVersion:task.leaseVersion,resultRef:{kind:'chat_message',id:'message_123'}});
 assert.equal(task.checkpoint.progress,100);assert.equal(task.checkpoint.stage,'completed');assert.equal(task.leaseUntil,0);
});

test('returns only safe status fields and excludes owner/checkpoint payload',()=>{
 let task=claim(create());task=transition(task,'checkpoint',{leaseVersion:task.leaseVersion,checkpoint:{seq:1,stage:'writing',progress:55,data:{privatePrompt:'do not expose'}}});
 const safe=publicPersistentTaskStatus(task);
 assert.equal(safe.ownerId,undefined);assert.equal(safe.checkpoint,undefined);
 assert.equal(JSON.stringify(safe).includes('do not expose'),false);assert.equal(safe.progress,55);assert.equal(safe.stage,'writing');
});

test('successful work checkpoints reset the retry budget for the next step',()=>{
 let task=create({maxAttempts:2});
 task=claim(task);task=transition(task,'fail',{leaseVersion:task.leaseVersion,failureCode:'provider_timeout',retryable:true},task.updatedAt+1);
 task=claim(task,task.wakeAt);assert.equal(task.attempts,2);
 task=transitionPersistentTask(task,{type:'yield',leaseVersion:task.leaseVersion,wakeAt:task.updatedAt+10_000,checkpoint:{seq:1,stage:'planning',progress:20}},{expectedRevision:task.revision,now:task.updatedAt+1});
 assert.equal(task.attempts,0);
 task=claim(task,task.wakeAt);assert.equal(task.attempts,1);
 for(let seq=2;seq<=5;seq++){task=transitionPersistentTask(task,{type:'yield',leaseVersion:task.leaseVersion,wakeAt:task.updatedAt+10_000,checkpoint:{seq,stage:'working',progress:seq*10}},{expectedRevision:task.revision,now:task.updatedAt+1});assert.equal(task.attempts,0);task=claim(task,task.wakeAt);assert.equal(task.attempts,1);}
});
