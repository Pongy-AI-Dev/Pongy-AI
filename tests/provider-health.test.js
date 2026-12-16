import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {classifyProviderStatus,probeTarget,runHealthChecks,parseArgs} from '../benchmark/provider-health.mjs';

const openai={id:'openai-test',provider:'OpenAI',model:'fixture-model',baseUrl:'https://api.example.test/v1',apiKeyEnv:'OPENAI_API_KEY'};
const anthropic={id:'anthropic-test',provider:'Anthropic',model:'fixture-claude',baseUrl:'https://api.anthropic.com/v1/messages',apiKeyEnv:'ANTHROPIC_API_KEY',protocol:'anthropic-messages'};

test('provider health classifies model/API failures as diagnostic statuses',()=>{
 assert.equal(classifyProviderStatus(401),'auth_error');
 assert.equal(classifyProviderStatus(403),'auth_error');
 assert.equal(classifyProviderStatus(404),'model_not_found');
 assert.equal(classifyProviderStatus(402),'plan_restricted');
 assert.equal(classifyProviderStatus(429),'rate_limited');
 assert.equal(classifyProviderStatus(503),'provider_unavailable');
 assert.equal(classifyProviderStatus(400),'request_rejected');
 assert.equal(classifyProviderStatus(200), 'ok');
 assert.equal(classifyProviderStatus(null,Object.assign(new Error('aborted'),{name:'AbortError'})),'timeout');
 assert.equal(classifyProviderStatus(null,new Error('DNS lookup failed')),'network_error');
});

test('missing credentials are reported without making a network request or failing the report',async()=>{
 let calls=0;
 const report=await runHealthChecks([openai,anthropic],{env:{},fetchImpl:async()=>{calls++;throw Error('must not be called')},delayMs:0,now:()=>0});
 assert.equal(calls,0);
 assert.deepEqual(report.counts,{not_configured:2});
 assert.ok(report.results.every(row=>row.status==='not_configured'&&row.httpStatus===null));
});

test('OpenAI-compatible targets receive one small direct model request and secrets are never returned',async()=>{
 let captured;
 const report=await runHealthChecks([openai],{env:{OPENAI_API_KEY:'secret-fixture-key'},delayMs:0,fetchImpl:async(url,options)=>{
  captured={url,options};
  return Response.json({choices:[{message:{content:'pongy-health-ok'}}]});
 }});
 assert.equal(report.results[0].status,'ok');
 assert.equal(captured.url,'https://api.example.test/v1/chat/completions');
 const payload=JSON.parse(captured.options.body);
 assert.equal(payload.model,'fixture-model');
 assert.equal(payload.max_tokens,16);
 assert.equal(payload.stream,false);
 assert.equal(payload.temperature,0);
 assert.equal(payload.messages[0].content,'Reply with exactly: pongy-health-ok');
 assert.equal(JSON.stringify(report).includes('secret-fixture-key'),false);
 assert.equal(JSON.stringify(report).includes('authorization'),false);
});

test('Anthropic targets use the native Messages protocol and parse content blocks',async()=>{
 let captured;
 const report=await runHealthChecks([anthropic],{env:{ANTHROPIC_API_KEY:'anthropic-fixture-key'},delayMs:0,fetchImpl:async(url,options)=>{
  captured={url,options};
  return Response.json({content:[{type:'text',text:'pongy-health-ok'}]});
 }});
 assert.equal(report.results[0].status,'ok');
 assert.equal(captured.url,anthropic.baseUrl);
 assert.equal(captured.options.headers['x-api-key'],'anthropic-fixture-key');
 assert.equal(captured.options.headers['anthropic-version'],'2023-06-01');
 assert.equal(JSON.parse(captured.options.body).max_tokens,16);
});

test('provider errors are retained per model and do not throw or fail the health run',async()=>{
 const targets=[401,404,429,503,400].map((status,i)=>({...openai,id:'status-'+status,model:'fixture-'+i}));
 const statuses=[401,404,429,503,400];
 const report=await runHealthChecks(targets,{env:{OPENAI_API_KEY:'fixture'},delayMs:0,fetchImpl:async()=>{const status=statuses.shift();return Response.json({error:{message:'fixture provider response'}},{status});}});
 assert.deepEqual(report.results.map(row=>row.status),['auth_error','model_not_found','rate_limited','provider_unavailable','request_rejected']);
 assert.equal(report.targetCount,5);
 assert.equal(report.counts.auth_error,1);
 assert.equal(report.counts.model_not_found,1);
 assert.equal(report.counts.rate_limited,1);
 assert.equal(report.counts.provider_unavailable,1);
 assert.equal(report.counts.request_rejected,1);
});

test('timeouts, network failures and empty successful responses are recorded without process-level failure',async()=>{
 const targets=[{...openai,id:'timeout',model:'timeout-model'},{...openai,id:'network',model:'network-model'},{...openai,id:'empty',model:'empty-model'}];
 const report=await runHealthChecks(targets,{env:{OPENAI_API_KEY:'fixture'},delayMs:0,fetchImpl:async(_url,options)=>{
  const id=JSON.parse(options.body).model;
  if(id==='timeout-model')throw Object.assign(new Error('request aborted'),{name:'AbortError'});
  if(id==='network-model')throw new Error('network');
  return Response.json({choices:[{message:{content:''}}]});
 }});
 assert.equal(report.results.length,3);
 assert.ok(report.results.every(row=>['timeout','network_error','empty_response'].includes(row.status)));
});

test('health CLI validates safe bounded options',()=>{
 assert.deepEqual(parseArgs(['--timeout','5000','--delay','0','--output','health.json']),{timeout:5000,delay:0,output:'health.json'});
 assert.throws(()=>parseArgs(['--timeout','10']),/between 1000 and 120000/);
 assert.throws(()=>parseArgs(['--unknown','x']),/Unknown option/);
});

const pongyTargets=JSON.parse(fs.readFileSync(new URL('../benchmark/targets.pongy.example.json',import.meta.url),'utf8'));
test('Pongy provider health covers all four selectable model tiers through direct API calls',async()=>{
 assert.deepEqual(pongyTargets.map(target=>target.model),['extra','flash','standard','low']);
 assert.deepEqual(pongyTargets.map(target=>target.id),['pongy-2-1-5-photon','pongy-2-1-flux','pongy-2-lattice','pongy-1-9-boson-legacy']);
 const calls=[];
 const report=await runHealthChecks(pongyTargets,{env:{PONGY_BENCH_API_KEY:'fixture-pongy-key'},delayMs:0,fetchImpl:async(url,options)=>{
  const body=JSON.parse(options.body);calls.push({url,model:body.model});
  if(body.model==='extra')return Response.json({error:{message:'Plus subscription required'}},{status:402});
  return Response.json({choices:[{message:{content:'pongy-health-ok'}}]});
 }});
 assert.equal(report.targetCount,4);
 assert.deepEqual(calls.map(row=>row.model),['extra','flash','standard','low']);
 assert(calls.every(row=>row.url==='https://pongy-ai.devs.surf/v1/chat/completions'));
 assert.equal(report.counts.ok,3);
 assert.equal(report.counts.plan_restricted,1);
 assert.equal(report.results.find(row=>row.id==='pongy-2-1-5-photon').status,'plan_restricted');
 assert.equal(JSON.stringify(report).includes('fixture-pongy-key'),false);
});
