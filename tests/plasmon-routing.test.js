import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {FreeAI} from '../lib/ai.js';
import {completionRequest,PLASMON_PREFIX,textProvider} from '../lib/text-provider.js';
import {DEEPSEEK_1214_FREE_MODEL} from '../lib/model-policy.js';
import {loadConfig} from '../lib/config.js';

test('Plasmon defaults target Tooken Club GPT-6.3 Astra and remain inactive without a key',()=>{
 const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-plasmon-defaults-'));
 try{
  const config=loadConfig({DATA_DIR:dataDir,FRONTEND_URL:'http://localhost:3000'},dataDir);
  assert.equal(config.plasmonBaseUrl,'https://tooken.club/v1');
  assert.equal(config.plasmonModel,'gpt-6.3-astra');
  assert.equal(config.plasmonApiKey,'');
  const configured=loadConfig({DATA_DIR:dataDir,FRONTEND_URL:'http://localhost:3000',PONGY_22_PLASMON_API_KEY:'tc_live_fixture_only_not_real'},dataDir);
  const request=completionRequest(configured,PLASMON_PREFIX+configured.plasmonModel,[{role:'user',content:'Test'}]);
  assert.equal(request.url,'https://tooken.club/v1/chat/completions');
  assert.equal(JSON.parse(request.options.body).model,'gpt-6.3-astra');
  assert.equal(request.options.headers.Authorization,'Bearer tc_live_fixture_only_not_real');
 }finally{fs.rmSync(dataDir,{recursive:true,force:true});}
});


function setup(fetchImpl){
 const config={openrouterKey:'fixture-openrouter-key',plasmonApiKey:'fixture-plasmon-key',plasmonBaseUrl:'https://plasmon.example/v1',plasmonModel:'provider/pongy-plasmon-22',plasmonAttemptMs:3000,maxAiAttempts:6,modelCacheMs:60000,aiTotalMs:12000,aiAttemptMs:3000,aiFirstTokenMs:1000,aiComplexFirstTokenMs:1000,maxConcurrent:1,maxOutputTokens:2048,codingOutputTokens:4096};
 const ai=new FreeAI(config,fetchImpl);ai.catalog=[{id:DEEPSEEK_1214_FREE_MODEL,name:'Free reasoning model',context:1048576,tools:true,reasoning:true,vision:true},{id:'meta/muse-ember-1.1:free',name:'Free general model',context:131072,tools:true,reasoning:false,vision:false}];ai.expires=Date.now()+60000;return ai;
}
test('Plasmon uses the configured HTTPS OpenAI-compatible endpoint and keeps its key out of the URL',()=>{
 const config={plasmonApiKey:'secret-fixture',plasmonBaseUrl:'https://plasmon.example/v1',plasmonModel:'provider/pongy-plasmon-22',maxOutputTokens:2048,codingOutputTokens:4096};
 const request=completionRequest(config,PLASMON_PREFIX+config.plasmonModel,[{role:'user',content:'Hello'}],[],{profile:'general',reasoningLevel:'middle'});
 assert.equal(textProvider(PLASMON_PREFIX+config.plasmonModel),'plasmon');
 assert.equal(request.url,'https://plasmon.example/v1/chat/completions');
 assert.equal(request.options.headers.Authorization,'Bearer secret-fixture');
 assert(!request.url.includes('secret-fixture'));
 const body=JSON.parse(request.options.body);
 assert.equal(body.model,config.plasmonModel);
 assert.equal(body.stream,true);
 assert.equal(body.reasoning_effort,'medium');
 assert.equal(body.temperature,undefined,'GPT-6.3 Astra reasoning calls must omit sampling temperature');
 assert.equal(body.provider,undefined,'Plasmon must not receive OpenRouter-specific routing options');
});
test('Plasmon is placed first only for a verified developer choosing it; public users never receive the route',async()=>{
 const ai=setup(async()=>{throw new Error('No network call expected');});
 const dev=await ai.models(null,false,0,false,'general','plasmon','',true);
 const ordinary=await ai.models(null,false,0,false,'general','plasmon','',false);
 assert.equal(dev[0],PLASMON_PREFIX+ai.config.plasmonModel);
 assert(!ordinary.includes(PLASMON_PREFIX+ai.config.plasmonModel));
 assert(dev.slice(1).every(id=>id==='openrouter/free'||id.endsWith(':free')));
 const preferred=await ai.models(null,false,0,false,'general','plasmon','meta/muse-ember-1.1:free',true);assert.equal(preferred[0],PLASMON_PREFIX+ai.config.plasmonModel);assert.equal(preferred[1],'meta/muse-ember-1.1:free');
});
test('Plasmon provider failure immediately falls back to the best eligible free route',async()=>{
 const calls=[];
 const ai=setup(async(url,options)=>{
  calls.push({url,body:JSON.parse(options.body)});
  if(url.startsWith('https://plasmon.example/'))return new Response('upstream unavailable',{status:503});
  return new Response('data: '+JSON.stringify({choices:[{delta:{content:'Free fallback completed the answer.'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n',{status:200,headers:{'Content-Type':'text/event-stream'}});
 });
 const res=new EventEmitter();res.output='';res.statusCode=200;res.headersSent=false;res.destroyed=false;res.writableEnded=false;
 res.set=()=>res;res.status=function(code){this.statusCode=code;return this};res.flushHeaders=function(){this.headersSent=true};
 res.write=function(chunk){this.headersSent=true;this.output+=String(chunk);return true};res.end=function(chunk){if(chunk)this.output+=String(chunk);this.writableEnded=true;return this};
 await ai.respond({user:{id:42,developer:true},body:{mode:'chat',locale:'en',siteContext:{selectedModel:'plasmon',reasoningLevel:'middle'},messages:[{role:'user',content:'Explain a useful concept'}]}},res,[{role:'user',content:'Explain a useful concept'}]);
 assert(calls.length>=2,'the primary API failure must not end the request');
 assert.equal(calls[0].url,'https://plasmon.example/v1/chat/completions');
 assert.notEqual(calls[1].url,calls[0].url);
 assert.match(res.output,/Free fallback completed the answer/);
 assert.match(res.output,/\[DONE\]/);
 assert.equal(ai.busy.size,0);
});

test('Plasmon maps Pongy reasoning modes to GPT-6.3 Astra supported efforts and omits sampling parameters',()=>{
 const cases=[['low','low'],['middle','medium'],['high','high'],['extra_high','xhigh'],['max','xhigh'],['persistent','xhigh'],['off','low']];
 for(const [reasoningLevel,expected] of cases){
  const request=completionRequest({plasmonApiKey:'fixture',plasmonBaseUrl:'https://plasmon.example/v1',plasmonModel:'gpt-6.3-astra',maxOutputTokens:2048},PLASMON_PREFIX+'gpt-6.3-astra',[{role:'user',content:'Hello'}],[],{reasoningLevel});
  const body=JSON.parse(request.options.body);
  assert.equal(body.reasoning_effort,expected,reasoningLevel);
  assert.equal(body.temperature,undefined,reasoningLevel);
  assert.equal(body.top_p,undefined,reasoningLevel);
 }
 const voiceRequest=completionRequest({plasmonApiKey:'fixture',plasmonBaseUrl:'https://plasmon.example/v1',plasmonModel:'gpt-6.3-astra',maxOutputTokens:2048},PLASMON_PREFIX+'gpt-6.3-astra',[{role:'user',content:'Hello'}],[],{reasoningLevel:'off',voiceMode:true});
 assert.equal(JSON.parse(voiceRequest.options.body).reasoning_effort,'low','GPT-6.3 Astra does not support disabled reasoning');
});
test('Tooken Club Chat Completions stays text-only until a Responses tool adapter exists',async()=>{
 const calls=[];const ai=setup(async(url,options)=>{calls.push({url,body:JSON.parse(options.body)});return new Response('data: '+JSON.stringify({choices:[{delta:{content:'Text route verified'},finish_reason:'stop'}]})+'\\n\\ndata: [DONE]\\n\\n',{headers:{'Content-Type':'text/event-stream'}});});
 const res=new EventEmitter();res.output='';res.statusCode=200;res.headersSent=false;res.destroyed=false;res.writableEnded=false;
 res.set=()=>res;res.status=function(code){this.statusCode=code;return this};res.flushHeaders=function(){this.headersSent=true};res.write=function(chunk){this.headersSent=true;this.output+=String(chunk);return true};res.end=function(chunk){if(chunk)this.output+=String(chunk);this.writableEnded=true;return this};
 await ai.respond({user:{id:42,developer:true},body:{mode:'chat',locale:'en',siteContext:{selectedModel:'plasmon'},messages:[{role:'user',content:'Explain a useful concept'}]}},res,[{role:'user',content:'Explain a useful concept'}],{tools:[{type:'function',function:{name:'not_available_yet',parameters:{type:'object'}}}],runTool:async()=>({ok:true})});
 const call=calls.find(item=>item.url==='https://plasmon.example/v1/chat/completions');assert(call);assert.equal(call.body.model,'provider/pongy-plasmon-22');assert.equal(call.body.tools,undefined);assert.match(res.output,/Text route verified/);
});
