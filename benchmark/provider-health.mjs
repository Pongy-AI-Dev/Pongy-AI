import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';

const defaultTargetFiles=['benchmark/targets.pongy.example.json','benchmark/targets.models.example.json'];
const prompt='Reply with exactly: pongy-health-ok';
const safeEndpoint=value=>{try{const url=new URL(value);url.username='';url.password='';url.search='';url.hash='';return url.origin+url.pathname;}catch{return null;}};
const textContent=value=>{
 if(typeof value==='string')return value;
 if(Array.isArray(value))return value.map(part=>typeof part==='string'?part:typeof part?.text==='string'?part.text:'').join('');
 return '';
};
export function classifyProviderStatus(httpStatus,error){
 if(error){const name=String(error.name||'');const message=String(error.message||error);if(name==='AbortError'||name==='TimeoutError'||/timeout|timed out|aborted/i.test(message))return 'timeout';return 'network_error';}
 if(httpStatus>=200&&httpStatus<300)return 'ok';
 if(httpStatus===401||httpStatus===403)return 'auth_error';
 if(httpStatus===404)return 'model_not_found';
 if(httpStatus===402)return 'plan_restricted';
 if(httpStatus===429)return 'rate_limited';
 if(httpStatus>=500)return 'provider_unavailable';
 if(httpStatus>=400)return 'request_rejected';
 return 'unknown';
}
function validateTargets(targets){
 if(!Array.isArray(targets)||!targets.length)throw new Error('Health target configuration must be a non-empty array.');
 const ids=new Set();
 return targets.map(target=>{
  if(!target||typeof target.id!=='string'||!target.id||typeof target.model!=='string'||!target.model||typeof target.baseUrl!=='string'||typeof target.apiKeyEnv!=='string')throw new Error('Each health target needs id, model, baseUrl and apiKeyEnv.');
  if(ids.has(target.id))throw new Error('Duplicate health target id: '+target.id);ids.add(target.id);
  let url;try{url=new URL(target.baseUrl);}catch{throw new Error('Invalid baseUrl for '+target.id+'.');}
  if(url.protocol!=='https:'||url.username||url.password)throw new Error('Unsafe health endpoint for '+target.id+'. HTTPS without embedded credentials is required.');
  if(!/^[A-Z][A-Z0-9_]{2,80}$/.test(target.apiKeyEnv))throw new Error('Invalid apiKeyEnv name for '+target.id+'.');
  if(target.protocol&&target.protocol!=='anthropic-messages')throw new Error('Unsupported health protocol for '+target.id+'.');
  return target;
 });
}
function requestShape(target){
 const anthropic=target.protocol==='anthropic-messages';
 const endpoint=anthropic?target.baseUrl:target.baseUrl.replace(/\/$/,'')+'/chat/completions';
 const headers=anthropic?{'content-type':'application/json','x-api-key':target.apiKey,'anthropic-version':'2023-06-01'}:{'content-type':'application/json',authorization:'Bearer '+target.apiKey};
 const payload=anthropic
  ?{model:target.model,max_tokens:16,temperature:0,stream:false,messages:[{role:'user',content:prompt}]}
  :{model:target.model,messages:[{role:'user',content:prompt}],temperature:0,stream:false};
 if(anthropic===false){payload[target.maxTokensField==='max_completion_tokens'?'max_completion_tokens':'max_tokens']=16;if(target.provider==='Pongy AI'&&target.reasoningLevel)payload.reasoningLevel=target.reasoningLevel;}
 if(target.temperature===null||target.temperature===false)delete payload.temperature;
 return {endpoint,headers,payload,anthropic};
}
function extractAnswer(body,anthropic){
 if(anthropic)return textContent(body?.content);
 const message=body?.choices?.[0]?.message;
 return textContent(message?.content??body?.output_text??body?.text);
}
function safeError(value,apiKey){
 let message=String(value||'').replaceAll(apiKey,'[redacted]').replace(/[\r\n\t]+/g,' ').slice(0,320);
 return message||'Provider returned no diagnostic message.';
}
export async function probeTarget(target,{env=process.env,fetchImpl=fetch,timeoutMs=15000,now=()=>Date.now()}={}){
 const checkedAt=new Date(now()).toISOString(),apiKey=env[target.apiKeyEnv];
 const base={id:target.id,provider:target.provider||target.label||target.id,model:target.model,endpoint:safeEndpoint(target.baseUrl),checkedAt};
 if(!apiKey||typeof apiKey!=='string')return {...base,status:'not_configured',httpStatus:null,latencyMs:null,message:'API key is not configured in the environment.'};
 if(target.model==='SET_EXACT_MODEL_ID')return {...base,status:'not_configured',httpStatus:null,latencyMs:null,message:'An exact model ID has not been configured.'};
 const shape=requestShape({...target,apiKey}),started=performance.now();
 try{
  const response=await fetchImpl(shape.endpoint,{method:'POST',headers:shape.headers,body:JSON.stringify(shape.payload),signal:AbortSignal.timeout(timeoutMs)});
  const latencyMs=Math.round(performance.now()-started);
  let body=null,raw='';
  try{raw=await response.text();try{body=JSON.parse(raw);}catch{}}catch{}
  const status=classifyProviderStatus(response.status,null);
  if(status!=='ok')return {...base,status,httpStatus:response.status,latencyMs,message:safeError(body?.error?.message||body?.error||body?.message||raw||response.statusText,apiKey)};
  const answer=extractAnswer(body,shape.anthropic);
  if(!answer.trim())return {...base,status:'empty_response',httpStatus:response.status,latencyMs,message:'Provider returned HTTP success but no text content.'};
  return {...base,status:'ok',httpStatus:response.status,latencyMs,message:'Model returned a non-empty response.',responseChars:answer.length};
 }catch(error){
  const latencyMs=Math.round(performance.now()-started);
  const status=classifyProviderStatus(null,error);
  return {...base,status,httpStatus:null,latencyMs,message:safeError(error?.message||error,apiKey)};
 }
}
export async function runHealthChecks(targets,{env=process.env,fetchImpl=fetch,timeoutMs=15000,delayMs=200,now=()=>Date.now()}={}){
 const validated=validateTargets(targets),results=[];
 for(const target of validated){
  results.push(await probeTarget(target,{env,fetchImpl,timeoutMs,now}));
  if(delayMs>0&&results.length<validated.length)await new Promise(resolve=>setTimeout(resolve,delayMs));
 }
 const counts=results.reduce((out,row)=>(out[row.status]=(out[row.status]||0)+1,out),{});
 return {benchmark:'Pongy Provider Health',version:1,generatedAt:new Date(now()).toISOString(),timeoutMs,targetCount:results.length,counts,results};
}
export function parseArgs(argv){
 const out={timeout:15000,delay:200,output:'provider-health.json'};
 for(let i=0;i<argv.length;i++){
  const arg=argv[i];if(arg==='--help'||arg==='-h'){out.help=true;continue;}
  if(!arg.startsWith('--'))throw new Error('Unknown argument: '+arg);
  const key=arg.slice(2).replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase()),value=argv[++i];
  if(!value||value.startsWith('--'))throw new Error('Missing value for '+arg);
  if(!['targets','timeout','delay','output'].includes(key))throw new Error('Unknown option: '+arg);
  out[key]=['timeout','delay'].includes(key)?Number(value):value;
 }
 if(!Number.isInteger(out.timeout)||out.timeout<1000||out.timeout>120000)throw new Error('--timeout must be between 1000 and 120000 ms.');
 if(!Number.isInteger(out.delay)||out.delay<0||out.delay>30000)throw new Error('--delay must be between 0 and 30000 ms.');
 return out;
}
async function main(argv){
 const options=parseArgs(argv);if(options.help){console.log('Pongy provider health check\n  node benchmark/provider-health.mjs [--targets FILE] [--timeout MS] [--delay MS] [--output FILE]\n\nModel/API errors are recorded per target and do not fail the health-check process.');return;}
 const files=options.targets?[options.targets]:defaultTargetFiles;
 const targets=files.flatMap(file=>JSON.parse(fs.readFileSync(file,'utf8')));
 const report=await runHealthChecks(targets,{timeoutMs:options.timeout,delayMs:options.delay});
 const output=path.resolve(options.output);fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
 for(const row of report.results)console.log(row.id.padEnd(30)+' '+row.status.padEnd(22)+(row.httpStatus?'HTTP '+row.httpStatus:'')+(row.latencyMs===null?'':' '+row.latencyMs+'ms'));
 console.log('Health report: '+output);
 console.log('Provider/model errors are diagnostic results, not CI failures.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 try{await main(process.argv.slice(2));}catch(error){console.error(error.message);process.exitCode=1;}
}
