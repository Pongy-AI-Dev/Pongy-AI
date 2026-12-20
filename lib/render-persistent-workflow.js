import { PERSISTENT_TASK_MAX_DURATION_MS } from './persistent-task-state.js';

const API='https://api.render.com/v1/flow-runs';
const TASK_ID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FLOW_SLUG=/^[a-z0-9][a-z0-9-]{0,62}\/[A-Za-z0-9][A-Za-z0-9_-]{0,62}(?::[A-Za-z0-9._-]{1,80})?$/;
const TRANSIENT=new Set([408,425,429,500,502,503,504]);
const error=(code,message,status=503,extra={})=>Object.assign(new Error(message),{code,status,...extra});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function readBoundedJson(response,maxBytes=16*1024){
 if(!response.body)return null;
 const reader=response.body.getReader(),parts=[];let total=0;
 try{
  while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>maxBytes){await reader.cancel().catch(()=>{});throw error('RENDER_WORKFLOW_RESPONSE_TOO_LARGE','Render Workflow response exceeded the size limit.',502);}parts.push(Buffer.from(value));}
 }finally{reader.releaseLock();}
 if(!total)return null;
 try{return JSON.parse(Buffer.concat(parts,total).toString('utf8'));}
 catch{return null;}
}
function retryAfterMs(response,now){
 const value=response.headers?.get?.('retry-after');if(!value)return null;
 if(/^\d+(?:\.\d+)?$/.test(value.trim()))return Math.max(0,Math.ceil(Number(value)*1000));
 const at=Date.parse(value);return Number.isFinite(at)?Math.max(0,at-now):null;
}

/**
 * Starts a registered Render Flow with an opaque task ID only. No user prompt,
 * transcript, attachment bytes, account UID or provider credentials are sent.
 */
export class RenderPersistentWorkflowClient{
 constructor({apiKey,flowSlug,fetchImpl=fetch,now=Date.now,sleepImpl=sleep,timeoutMs=10_000,maxAttempts=3}={}){
  if(typeof apiKey!=='string'||apiKey.trim().length<16)throw new TypeError('RENDER_API_KEY is required for Persistent Workflows.');
  if(typeof flowSlug!=='string'||!FLOW_SLUG.test(flowSlug))throw new TypeError('PONGY_PERSISTENT_WORKFLOW_SLUG must be a valid workflow-slug/flow-name.');
  if(typeof fetchImpl!=='function'||typeof now!=='function'||typeof sleepImpl!=='function')throw new TypeError('Render Workflow transport functions are invalid.');
  if(!Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>30_000)throw new TypeError('Render Workflow timeout must be between 1 and 30 seconds.');
  if(!Number.isInteger(maxAttempts)||maxAttempts<1||maxAttempts>3)throw new TypeError('Render Workflow attempts must be between 1 and 3.');
  this.apiKey=apiKey;this.flowSlug=flowSlug;this.fetch=fetchImpl;this.now=now;this.sleep=sleepImpl;this.timeoutMs=timeoutMs;this.maxAttempts=maxAttempts;
 }
 async start(taskId){
  if(typeof taskId!=='string'||!TASK_ID.test(taskId))throw error('TASK_ID_INVALID','Persistent task ID is invalid.',400);
  const idempotencyKey='pongy-persistent-task-'+taskId;
  const body={flow:this.flowSlug,input:{taskId},idempotencyKey};
  let lastError;
  for(let attempt=1;attempt<=this.maxAttempts;attempt++){
   let response;
   try{
    response=await this.fetch(API,{method:'POST',headers:{Authorization:'Bearer '+this.apiKey,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(this.timeoutMs),redirect:'error'});
   }catch{
    lastError=error('RENDER_WORKFLOW_UNAVAILABLE','Render Workflow could not be reached. The task remains queued.');
    if(attempt<this.maxAttempts){await this.sleep(150*attempt);continue;}
    throw lastError;
   }
   if(response.status===202){
    let payload;
    try{payload=await readBoundedJson(response);}catch{payload=null;}
    const runId=typeof payload?.id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(payload.id)?payload.id:null;
    return {accepted:true,status:202,flowSlug:this.flowSlug,taskId,runId,idempotencyKey,attempts:attempt};
   }
   const status=response.status;
   if(TRANSIENT.has(status)){
    const wait=retryAfterMs(response,this.now());
    await response.body?.cancel().catch(()=>{});
    lastError=error(status===429?'RENDER_WORKFLOW_RATE_LIMITED':'RENDER_WORKFLOW_TEMPORARY',status===429?'Render Workflow rate limit was reached. The task remains queued.':'Render Workflow is temporarily unavailable. The task remains queued.',status===429?429:503,{retryAfterMs:wait});
    if(attempt<this.maxAttempts){
     if(wait!==null&&wait>2000)throw lastError;
     await this.sleep(wait??150*attempt);continue;
    }
    throw lastError;
   }
   await response.body?.cancel().catch(()=>{});
   const code=status===401||status===403?'RENDER_WORKFLOW_AUTH_FAILED':status===404?'RENDER_WORKFLOW_NOT_FOUND':status===400?'RENDER_WORKFLOW_REJECTED':'RENDER_WORKFLOW_START_FAILED';
   throw error(code,status===401||status===403?'Render Workflow authorization failed. Check the scoped API key and workflow permissions.':status===404?'The configured Render Workflow flow slug was not found.':'Render did not accept the Persistent task trigger.',status===429?429:status>=500?503:status);
  }
  throw lastError||error('RENDER_WORKFLOW_UNAVAILABLE','Render Workflow could not be started.');
 }
}

export const renderPersistentWorkflowConstants=Object.freeze({api:API,maxTaskDurationMs:PERSISTENT_TASK_MAX_DURATION_MS,idempotencyWindowHours:24});
