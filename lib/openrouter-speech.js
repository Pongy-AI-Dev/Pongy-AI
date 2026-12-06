const BASE='https://openrouter.ai/api/v1';
const TTS_MODELS=['fish-audio/s3-pro:free','fish-audio/s2.1-pro-free:free'];
const STT_MODEL='fish-audio/transcribe-2-pro:free';
const failure=(code,status=502)=>Object.assign(new Error(code),{code,status});
export function openrouterSpeechConfigured(config){return typeof config?.openrouterKey==='string'&&config.openrouterKey.length>=32;}
function headers(config){return {'Authorization':'Bearer '+config.openrouterKey,'Content-Type':'application/json','HTTP-Referer':config.frontendUrl||'https://pongy-ai.devs.surf','X-Title':'Pongy AI'};}
function parseRetryAfter(response){const raw=response.headers?.get('retry-after');if(!raw)return 0;const seconds=Number(raw);return Number.isFinite(seconds)?Math.max(0,seconds*1000):Math.max(0,Date.parse(raw)-Date.now())||0;}
async function errorCode(response){let detail='';try{detail=await response.text()}catch{}let value={};try{value=JSON.parse(detail)}catch{}const msg=String(value?.error?.message||value?.message||'').toLowerCase();if(response.status===429){if(/free[-_ ]models?[-_ ]per[-_ ]day|free[-_ ]model.{0,80}(daily|per day)|daily.{0,50}free[-_ ]model/i.test(msg))return 'AI_FREE_DAILY_LIMIT';if(/free[-_ ]models?[-_ ]per[-_ ]min|account.{0,40}rate limit|rate limit.{0,40}account/i.test(msg))return 'AI_SHARED_RATE_LIMIT';return 'AI_RATE_LIMIT';}if(response.status===401)return 'AI_CREDENTIALS_REJECTED';if(response.status===402)return 'AI_QUOTA';if(response.status===403)return 'AI_PROVIDER_ACCESS';if(response.status===413)return 'SPEECH_TOO_LARGE';return 'SPEECH_UPSTREAM';}
export function createOpenRouterSpeech(config,fetchImpl=fetch){
 async function synthesize(text,{signal,provider='fish-audio'}={}){
  if(!openrouterSpeechConfigured(config))throw failure('SPEECH_NOT_CONFIGURED',503);
  if(typeof text!=='string'||!text.trim()||text.length>1800)throw failure('SPEECH_INPUT',400);
  const candidates=provider==='fish-audio-fallback'?[TTS_MODELS[1]]:TTS_MODELS;let last;
  for(const model of candidates){
   let response;try{response=await fetchImpl(BASE+'/audio/speech',{method:'POST',headers:headers(config),body:JSON.stringify({model,input:text.trim(),response_format:'mp3'}),signal,redirect:'error'});}catch(error){if(signal?.aborted)throw failure('SPEECH_CANCELLED',499);last=failure('SPEECH_UPSTREAM');continue;}
   if(response.ok){const type=String(response.headers.get('content-type')||'audio/mpeg').split(';')[0].trim().toLowerCase();if(!type.startsWith('audio/')){last=failure('SPEECH_OUTPUT');continue;}const audio=Buffer.from(await response.arrayBuffer());if(audio.length<256||audio.length>8*1024*1024){last=failure('SPEECH_OUTPUT');continue;}return {audio,contentType:type,model};}
   const code=await errorCode(response);last=failure(code,response.status);last.retryAfterMs=parseRetryAfter(response);
   if([401,402,403,413].includes(response.status)||['AI_FREE_DAILY_LIMIT','AI_SHARED_RATE_LIMIT'].includes(code))throw last;
  }
  throw last||failure('SPEECH_UPSTREAM');
 }
 async function transcribe({audioBase64,format='webm',language=''}={}, {signal}={}){
  if(!openrouterSpeechConfigured(config))throw failure('SPEECH_NOT_CONFIGURED',503);
  if(typeof audioBase64!=='string'||!audioBase64||audioBase64.length>11*1024*1024||!/^[A-Za-z0-9+/]+={0,2}$/.test(audioBase64))throw failure('SPEECH_INPUT',400);
  const bytes=Buffer.from(audioBase64,'base64');if(bytes.length<256||bytes.length>8*1024*1024)throw failure('SPEECH_INPUT',400);
  if(!['wav','mp3','flac','m4a','ogg','webm','aac'].includes(format))throw failure('SPEECH_FORMAT',400);
  const body={model:STT_MODEL,input_audio:{data:bytes.toString('base64'),format},...(typeof language==='string'&&/^[a-z]{2}(?:-[A-Z]{2})?$/.test(language)?{language:language.slice(0,2)}:{})};
  let response;try{response=await fetchImpl(BASE+'/audio/transcriptions',{method:'POST',headers:headers(config),body:JSON.stringify(body),signal,redirect:'error'});}catch(error){if(signal?.aborted)throw failure('SPEECH_CANCELLED',499);throw failure('SPEECH_UPSTREAM');}
  if(!response.ok){const code=await errorCode(response),error=failure(code,response.status);error.retryAfterMs=parseRetryAfter(response);throw error;}
  let result;try{result=await response.json()}catch{throw failure('SPEECH_OUTPUT');}
  const text=typeof result?.text==='string'?result.text.trim():'';if(!text||text.length>50000)throw failure('SPEECH_OUTPUT');return {text,usage:result.usage&&typeof result.usage==='object'?{seconds:Number(result.usage.seconds)||0,cost:Number(result.usage.cost)||0}:null};
 }
 return {synthesize,transcribe};
}
