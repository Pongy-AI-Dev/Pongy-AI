import {
  isPersistentTaskTerminal,
  publicPersistentTaskStatus,
  transitionPersistentTask
} from './persistent-task-state.js';

const DEFAULT_LEASE_MS=120_000;
const MAX_STEP_MS=60_000;
const MAX_RESULT_CHARS=28_000;
const MAX_SUMMARY_CHARS=1_200;
const CODE=/^[a-z][a-z0-9_]{0,63}$/;
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const runnerError=(code,message,status=503)=>Object.assign(new Error(message),{code,status});

function retryDelay(error,now){
  const retry=Number(error?.retryAfterMs);
  if(Number.isFinite(retry)&&retry>0)return Math.min(60*60_000,Math.max(5_000,retry));
  if(error?.retryable===false)return null;
  const status=Number(error?.status);
  const retryable=error?.retryable===true||status===408||status===425||status===429||status>=500||/TIMEOUT|UNAVAILABLE|RATE_LIMIT|AI_BUSY/u.test(String(error?.code||''));
  if(!retryable)return null;
  return 5_000;
}
function validateStep(result,task){
  if(!object(result)||typeof result.complete!=='boolean')throw runnerError('PERSISTENT_STEP_INVALID','Persistent executor returned an invalid step.',400);
  if(typeof result.text!=='string'||!result.text.trim()||result.text.length>MAX_RESULT_CHARS)throw runnerError('PERSISTENT_STEP_INVALID','Persistent executor returned empty or oversized output.',400);
  const progress=result.complete?100:Number(result.progress);
  if(!Number.isInteger(progress)||progress<task.checkpoint.progress||progress>100)throw runnerError('PERSISTENT_STEP_INVALID','Persistent executor returned invalid progress.',400);
  const stage=result.complete?'completed':String(result.stage||'working');
  if(!CODE.test(stage))throw runnerError('PERSISTENT_STEP_INVALID','Persistent executor returned an invalid stage.',400);
  const summary=typeof result.summary==='string'?result.summary.slice(0,MAX_SUMMARY_CHARS):'';
  const waitMs=Number(result.waitMs||0);
  if(!Number.isSafeInteger(waitMs)||waitMs<0||waitMs>60*60_000)throw runnerError('PERSISTENT_STEP_INVALID','Persistent executor returned an invalid wait interval.',400);
  return {complete:result.complete,progress,stage,summary,text:result.text,waitMs};
}
function nextPayload(payload,step,task){
  const history=Array.isArray(payload.history)?payload.history.slice(-19):[];
  history.push({seq:task.checkpoint.seq+1,stage:step.stage,summary:step.summary,text:step.text,createdAt:task.updatedAt});
  const result={...payload,history};
  if(step.complete)result.result=step.text;
  if(Buffer.byteLength(JSON.stringify(result),'utf8')>1_800_000)throw runnerError('PERSISTENT_PAYLOAD_LIMIT','Persistent task context reached its storage limit.',413);
  return result;
}

/**
 * Execute exactly one bounded model/tool step for a durable task.
 * All external effects are dependency-injected and every state write is CAS guarded.
 */
export async function advancePersistentTask({
  taskId,
  store,
  now=Date.now,
  reserve,
  settle,
  execute,
  leaseMs=DEFAULT_LEASE_MS,
  stepTimeoutMs=MAX_STEP_MS
}={}){
  if(!store||typeof store.getForWorker!=='function'||typeof store.save!=='function')throw new TypeError('Persistent task store is required.');
  if(typeof reserve!=='function'||typeof settle!=='function'||typeof execute!=='function')throw new TypeError('Persistent reserve, settle and execute handlers are required.');
  if(!Number.isInteger(leaseMs)||leaseMs<60_000||leaseMs>15*60_000||!Number.isInteger(stepTimeoutMs)||stepTimeoutMs<1_000||stepTimeoutMs>=leaseMs)throw new TypeError('Persistent worker timing limits are invalid.');
  const timestamp=now();
  if(!Number.isSafeInteger(timestamp)||timestamp<1)throw new TypeError('A valid worker timestamp is required.');
  let current=await store.getForWorker(taskId);
  if(!current)throw runnerError('PERSISTENT_TASK_NOT_FOUND','Persistent task was not found.',404);
  if(isPersistentTaskTerminal(current.task.status))return {...publicPersistentTaskStatus(current.task),waitMs:0};

  const commit=async(task,payload,expectedUpdateTime)=>store.save(task,payload,{ownerId:task.ownerId,expectedUpdateTime});
  if(timestamp>=current.task.deadlineAt){
    const expired=transitionPersistentTask(current.task,{type:'expire'},{expectedRevision:current.task.revision,now:timestamp});
    current=await commit(expired,current.payload,current.updateTime);
    return {...publicPersistentTaskStatus(current.task),waitMs:0};
  }
  if(current.task.status==='waiting'&&current.task.wakeAt>timestamp){
    return {...publicPersistentTaskStatus(current.task),waitMs:Math.min(current.task.wakeAt-timestamp,60*60_000)};
  }
  if(current.task.status==='running'){
    if(current.task.leaseUntil>timestamp)return {...publicPersistentTaskStatus(current.task),waitMs:Math.min(current.task.leaseUntil-timestamp,60_000)};
    const recovered=transitionPersistentTask(current.task,{type:'recover_lease'},{expectedRevision:current.task.revision,now:timestamp});
    current=await commit(recovered,current.payload,current.updateTime);
    if(isPersistentTaskTerminal(current.task.status))return {...publicPersistentTaskStatus(current.task),waitMs:0};
  }

  const claimTime=now();
  if(claimTime>=current.task.deadlineAt){
    const expired=transitionPersistentTask(current.task,{type:'expire'},{expectedRevision:current.task.revision,now:claimTime});
    current=await commit(expired,current.payload,current.updateTime);
    return {...publicPersistentTaskStatus(current.task),waitMs:0};
  }
  const claimed=transitionPersistentTask(current.task,{type:'claim',leaseMs},{expectedRevision:current.task.revision,now:claimTime});
  current=await commit(claimed,current.payload,current.updateTime);
  const leaseVersion=current.task.leaseVersion;
  let reservation=null,settled=false,stepSucceeded=false;
  const settleOnce=async(success,output='')=>{
    if(!reservation||settled)return;
    settled=true;
    await settle(reservation,{success,outputChars:output.length});
  };
  try{
    reservation=await reserve({task:current.task,payload:current.payload,step:current.task.checkpoint.seq+1});
    if(!reservation||reservation.allowed===false){
      reservation=null;
      const failed=transitionPersistentTask(current.task,{type:'fail',leaseVersion,failureCode:'quota_exhausted',retryable:false},{expectedRevision:current.task.revision,now:now()});
      current=await commit(failed,current.payload,current.updateTime);
      return {...publicPersistentTaskStatus(current.task),waitMs:0};
    }
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort('persistent_step_timeout'),stepTimeoutMs);timer.unref?.();
    let output;
    try{
      output=await execute({task:current.task,payload:current.payload,checkpoint:current.task.checkpoint,signal:controller.signal,leaseVersion});
    }finally{clearTimeout(timer);}
    if(controller.signal.aborted)throw runnerError('PERSISTENT_STEP_TIMEOUT','Persistent worker step exceeded its execution limit.',504);
    const step=validateStep(output,current.task);
    const payload=nextPayload(current.payload,step,current.task);
    const savedAt=now();
    if(savedAt>=current.task.deadlineAt)throw runnerError('PERSISTENT_TASK_DEADLINE','Persistent task deadline elapsed during its step.',408);
    if(step.complete){
      const completed=transitionPersistentTask(current.task,{type:'complete',leaseVersion,resultRef:{kind:'report',id:current.task.id}},{expectedRevision:current.task.revision,now:savedAt});
      current=await commit(completed,payload,current.updateTime);
    }else{
      const delay=Math.max(60_000,step.waitMs||60_000),wakeAt=Math.min(current.task.deadlineAt,savedAt+delay);
      if(wakeAt<=savedAt)throw runnerError('PERSISTENT_TASK_DEADLINE','Persistent task deadline elapsed during its step.',408);
      const checkpoint={seq:current.task.checkpoint.seq+1,stage:step.stage,progress:step.progress,data:{summary:step.summary}};
      const yielded=transitionPersistentTask(current.task,{type:'yield',leaseVersion,wakeAt,checkpoint},{expectedRevision:current.task.revision,now:savedAt});
      current=await commit(yielded,payload,current.updateTime);
    }
    stepSucceeded=true;
    await settleOnce(true,step.text);
    return {...publicPersistentTaskStatus(current.task),waitMs:step.complete?0:Math.min(60*60_000,current.task.wakeAt-now())};
  }catch(error){
    const code=typeof error?.code==='string'&&CODE.test(error.code.toLowerCase())?error.code.toLowerCase():'worker_failed';
    const delay=retryDelay(error,now());
    try{
      const refreshed=await store.getForWorker(taskId);
      if(refreshed&&refreshed.task.status==='running'&&refreshed.task.leaseVersion===leaseVersion&&refreshed.task.leaseUntil>now()){
        const failed=transitionPersistentTask(refreshed.task,{type:'fail',leaseVersion,failureCode:code,retryable:delay!==null,retryAfterMs:delay||0},{expectedRevision:refreshed.task.revision,now:now()});
        current=await commit(failed,refreshed.payload,refreshed.updateTime);
      }
    }catch{}
    await settleOnce(false).catch(()=>{});
    if(error?.code==='TASK_REVISION_CONFLICT'||error?.code==='TASK_LEASE_STALE'){
      const latest=await store.getForWorker(taskId);
      if(latest)return {...publicPersistentTaskStatus(latest.task),waitMs:isPersistentTaskTerminal(latest.task.status)?0:latest.task.status==='running'?Math.max(5_000,latest.task.leaseUntil-now()):5_000};
    }
    if(current&&isPersistentTaskTerminal(current.task.status))return {...publicPersistentTaskStatus(current.task),waitMs:0};
    if(delay!==null)return {...publicPersistentTaskStatus(current.task),waitMs:delay};
    throw error;
  }finally{
    if(reservation&&!settled)await settleOnce(stepSucceeded).catch(()=>{});
  }
}

export const persistentRunnerConstants=Object.freeze({leaseMs:DEFAULT_LEASE_MS,stepTimeoutMs:MAX_STEP_MS,maxResultChars:MAX_RESULT_CHARS,maxSummaryChars:MAX_SUMMARY_CHARS});
