import { createPersistentTask, publicPersistentTaskStatus, transitionPersistentTask } from './persistent-task-state.js';
import { advancePersistentTask } from './persistent-task-runner.js';

const ID=/^[A-Za-z0-9_-]{1,128}$/;
const EMAIL=/^[^\s@]{1,128}@[^\s@]{1,190}\.[^\s@]{2,40}$/;
const error=(code,message,status=400)=>Object.assign(new Error(message),{code,status});

function ownerId(value){if(typeof value!=='string'||!ID.test(value))throw error('PERSISTENT_OWNER_INVALID','A verified Firebase account is required.',403);return value;}

export function createPersistentTaskService({store,workflow,advanceOptions={}}={}){
 if(!store||typeof store.create!=='function'||typeof store.get!=='function'||typeof store.getForWorker!=='function'||typeof store.save!=='function')throw new TypeError('Persistent task store is required.');
 if(!workflow||typeof workflow.start!=='function')throw new TypeError('Persistent workflow client is required.');

 async function get(owner,id){
  const uid=ownerId(owner),row=await store.get(id,uid);if(!row)return null;
  const status=publicPersistentTaskStatus(row.task);
  return {task:status,...(row.task.status==='completed'&&typeof row.payload.result==='string'?{result:row.payload.result}:{}),...(row.task.status==='failed'?{failureCode:row.task.failureCode}:{} )};
 }
 async function start(owner,id){
  const uid=ownerId(owner),row=await store.get(id,uid);if(!row)return null;
  if(['completed','failed','cancelled'].includes(row.task.status))return {task:publicPersistentTaskStatus(row.task),started:false,terminal:true};
  try{
   const run=await workflow.start(id);
   return {task:publicPersistentTaskStatus(row.task),started:true,runId:run.runId||null};
  }catch(cause){
   const code=/^[A-Z][A-Z0-9_]{2,63}$/.test(String(cause?.code||''))?cause.code:'RENDER_WORKFLOW_UNAVAILABLE';
   return {task:publicPersistentTaskStatus(row.task),started:false,errorCode:code};
  }
 }
 async function create({ownerId:owner,email,prompt,profile='general',locale='en',maxDurationMs}={}){
  const uid=ownerId(owner),account=String(email||'').trim().toLowerCase();
  if(!EMAIL.test(account))throw error('PERSISTENT_ACCOUNT_INVALID','A verified account email is required.',403);
  if(typeof prompt!=='string'||!prompt.trim()||prompt.length>12_000)throw error('PERSISTENT_PROMPT_INVALID','Task text must contain 1 to 12,000 characters.');
  if(!['general','coding'].includes(profile))throw error('PERSISTENT_PROFILE_INVALID','Unsupported Persistent task profile.');
  if(!['en','ru','es','de','fr','nl'].includes(locale))locale='en';
  const task=createPersistentTask({ownerId:uid,maxDurationMs});
  const payload={ownerId:uid,email:account,prompt:prompt.trim(),profile,locale,paid:false,history:[],createdAt:task.createdAt};
  await store.create(task,payload);
  const launched=await start(uid,task.id);
  return {task:launched?.task||publicPersistentTaskStatus(task),workflowStarted:launched?.started===true,runId:launched?.runId||null,startErrorCode:launched?.errorCode||''};
 }
 async function cancel(owner,id){
  const uid=ownerId(owner),row=await store.get(id,uid);if(!row)return null;
  if(['completed','failed','cancelled'].includes(row.task.status))return {task:publicPersistentTaskStatus(row.task),changed:false};
  const now=advanceOptions.now?.()??Date.now();
  const task=transitionPersistentTask(row.task,{type:'cancel',reasonCode:'user_cancelled'},{expectedRevision:row.task.revision,now});
  const saved=await store.save(task,row.payload,{ownerId:uid,expectedUpdateTime:row.updateTime});
  try{await workflow.start(id);}catch{}
  return {task:publicPersistentTaskStatus(saved.task),changed:true};
 }
 async function advance(taskId){return advancePersistentTask({taskId,store,now:advanceOptions.now||Date.now,reserve:advanceOptions.reserve,settle:advanceOptions.settle,execute:advanceOptions.execute,leaseMs:advanceOptions.leaseMs,stepTimeoutMs:advanceOptions.stepTimeoutMs});}
 return Object.freeze({create,get,start,cancel,advance});
}
