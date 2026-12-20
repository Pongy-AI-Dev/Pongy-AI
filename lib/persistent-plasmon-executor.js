import { PLASMON_PREFIX } from './text-provider.js';

const MAX_HISTORY=8;
const MAX_CONTEXT_CHARS=72_000;
const MAX_OUTPUT_CHARS=28_000;
const STAGE=/^[a-z][a-z0-9_]{0,63}$/;
const failure=(code,message,status=503,retryable=false)=>Object.assign(new Error(message),{code,status,retryable});

function parseStep(raw,previousProgress){
  const text=String(raw||'').trim();
  if(!text)return null;
  let parsed=null;
  const candidates=[text.replace(/^```(?:json)?\s*/i,'').replace(/```\s*$/,'').trim()];
  const first=text.indexOf('{'),last=text.lastIndexOf('}');
  if(first>=0&&last>first)candidates.push(text.slice(first,last+1));
  for(const candidate of candidates){try{const value=JSON.parse(candidate);if(value&&typeof value==='object'&&!Array.isArray(value)){parsed=value;break;}}catch{}}
  if(!parsed||typeof parsed.complete!=='boolean'||typeof parsed.text!=='string'){
    return {complete:true,progress:100,stage:'completed',summary:'The model returned a final text response.',text:text.slice(0,MAX_OUTPUT_CHARS),waitMs:0};
  }
  const progress=parsed.complete?100:Number(parsed.progress);
  const stage=parsed.complete?'completed':String(parsed.stage||'working');
  if(!Number.isInteger(progress)||progress<previousProgress||progress>100||!STAGE.test(stage)||!parsed.text.trim()||parsed.text.length>MAX_OUTPUT_CHARS){
    throw failure('PERSISTENT_MODEL_OUTPUT_INVALID','The Persistent model returned an invalid work-step structure.',502,false);
  }
  const waitMs=Number(parsed.waitMs||0);
  if(!Number.isSafeInteger(waitMs)||waitMs<0||waitMs>60*60_000)throw failure('PERSISTENT_MODEL_OUTPUT_INVALID','The Persistent model returned an invalid wait interval.',502,false);
  return {complete:parsed.complete,progress,stage,summary:String(parsed.summary||'').slice(0,1200),text:parsed.text.trim(),waitMs};
}

/**
 * Text-only Plasmon executor. It deliberately has no browser, file, web or
 * device tools. Requests that require real-world side effects must be reported
 * as unavailable rather than described as completed.
 */
export function createPersistentPlasmonExecutor({ai,config,now=Date.now,maxTokens=7000}={}){
  if(!ai||typeof ai.models!=='function'||typeof ai.agentCompletion!=='function')throw new TypeError('Persistent Plasmon AI engine is required.');
  if(!config?.plasmonApiKey||!config?.plasmonBaseUrl||!config?.plasmonModel)throw new TypeError('Pongy 2.2 Plasmon is not configured.');
  if(!Number.isInteger(maxTokens)||maxTokens<1000||maxTokens>7000)throw new TypeError('Persistent Plasmon output budget is invalid.');

  return async({task,payload,checkpoint,signal})=>{
    if(signal?.aborted)throw failure('PERSISTENT_STEP_CANCELLED','Persistent task step was cancelled.',499,false);
    if(!task||task.ownerId!==payload.ownerId||typeof payload.prompt!=='string'||!payload.prompt.trim())throw failure('PERSISTENT_PAYLOAD_INVALID','Persistent task payload is invalid.',400,false);
    const profile=payload.profile==='coding'?'coding':'complex';
    const models=await ai.models(signal,false,Math.min(96_000,payload.prompt.length+MAX_CONTEXT_CHARS),false,profile,'plasmon',PLASMON_PREFIX+config.plasmonModel,true,'low',1);
    const model=models.find(value=>value===PLASMON_PREFIX+config.plasmonModel);
    if(!model)throw failure('PERSISTENT_PLASMON_UNAVAILABLE','Pongy 2.2 Plasmon is temporarily unavailable for Persistent tasks.',503,true);

    const history=Array.isArray(payload.history)?payload.history.slice(-MAX_HISTORY):[];
    const recent=history.map((item,index)=>({
      role:'assistant',
      content:'Checkpoint '+String(item.seq||index+1)+' ('+String(item.stage||'working')+'): '+String(item.text||'').slice(0,9000)
    }));
    let context=recent.reduce((sum,item)=>sum+item.content.length,0);
    while(recent.length&&context>MAX_CONTEXT_CHARS)context-=recent.shift().content.length;
    const system='You are Pongy AI Persistent, a developer-only long-running text reasoning assistant. You execute one bounded thinking/writing step per invocation and receive your earlier saved checkpoints. Continue the same task; never switch to a different request. Do not repeat previous checkpoint text. You have NO web browser, filesystem, terminal, GitHub, Render, device or external tool access in this runtime. Never claim that you read, edited, uploaded, deployed, searched, tested or changed something outside this response. For work that requires unavailable tools, identify that limitation clearly in the final response. Work in useful stages only when another stage materially improves the result. Return exactly one JSON object with complete (boolean), progress (integer 0..100), stage (lowercase snake_case), summary (short plain text), text (the useful work produced in this step), and waitMs (integer 0..3600000). Set complete=true when the requested text work is complete; do not keep looping just to consume the 48-hour allowance. If continuing, include only new work in text and a realistic progress percentage.';
    const user='Original task:\n'+payload.prompt.slice(0,12_000)+'\n\nCurrent checkpoint sequence: '+checkpoint.seq+'; stage: '+checkpoint.stage+'; progress: '+checkpoint.progress+'%.\n\nContinue from the saved checkpoint history. Produce the next useful part of the task, not a summary of already completed content.';
    const messages=[{role:'system',content:system},...recent,{role:'user',content:user}];
    const output=await ai.agentCompletion(model,messages,signal,profile,maxTokens);
    if(signal?.aborted)throw failure('PERSISTENT_STEP_CANCELLED','Persistent task step was cancelled.',499,false);
    const result=parseStep(output,checkpoint.progress);
    if(!result)throw failure('PERSISTENT_MODEL_OUTPUT_INVALID','Persistent model returned an empty response.',502,true);
    return result;
  };
}

export const persistentPlasmonExecutorConstants=Object.freeze({maxHistory:MAX_HISTORY,maxContextChars:MAX_CONTEXT_CHARS,maxOutputChars:MAX_OUTPUT_CHARS,provider:'plasmon-direct'});
