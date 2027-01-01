import test from 'node:test';
import assert from 'node:assert/strict';
import {completionRequest,directCandidates} from '../lib/text-provider.js';
import {FreeAI} from '../lib/ai.js';

test('thinking levels map to real supported provider parameters',()=>{
 const c={openrouterKey:'fixture',frontendUrl:'https://example.test',maxOutputTokens:2048};
 const levels=['low','middle','high','extra'],expected=['low','medium','high','high'];
 for(let i=0;i<levels.length;i++){
  const body=JSON.parse(completionRequest(c,'openrouter/free',[{role:'user',content:'Explain'}],[],{reasoningLevel:levels[i],reasoningAvailable:true}).options.body);
  assert.equal(body.reasoning.effort,expected[i]);
  assert.deepEqual(body.provider.max_price,{prompt:0,completion:0});
 }
});
test('Gemini thinking uses supported OpenAI-compatible effort values',()=>{
 const g={geminiEnabled:true,geminiComplianceApproved:true,geminiKey:'fixture',geminiModel:'gemini-3.8-flash'};
 for(const [level,expected] of [['low','low'],['middle','medium'],['high','high'],['extra','high']]){
  const body=JSON.parse(completionRequest(g,'gemini-direct/gemini-3.8-flash',[{role:'user',content:'Explain'}],[],{reasoningLevel:level}).options.body);
  assert.equal(body.reasoning_effort,expected);
 }
 const defaultBody=JSON.parse(completionRequest(g,'gemini-direct/gemini-3.8-flash',[{role:'user',content:'Quick answer'}]).options.body);
 assert.equal(defaultBody.reasoning_effort,'none');
 const voiceBody=JSON.parse(completionRequest(g,'gemini-direct/gemini-3.8-flash',[{role:'user',content:'Speak'}],[],{voiceMode:true}).options.body);
 assert.equal(voiceBody.reasoning_effort,'none');
});
test('DeepSeek thinking switch follows selected level and billing opt-in is mandatory',()=>{
 const d={deepseekEnabled:true,deepseekAllowPaid:true,deepseekKey:'fixture',deepseekModel:'deepseek-flash'};
 assert.equal(JSON.parse(completionRequest(d,'deepseek-direct/deepseek-flash',[],[],{reasoningLevel:'middle'}).options.body).thinking.type,'disabled');
 assert.equal(JSON.parse(completionRequest(d,'deepseek-direct/deepseek-flash',[],[],{reasoningLevel:'extra'}).options.body).thinking.type,'enabled');
 assert.throws(()=>completionRequest({...d,deepseekAllowPaid:false},'deepseek-direct/deepseek-flash',[]),/billing permission/);
});
test('free-only Gemini routing allows Hydrogen as primary and keeps Flash as fallback',()=>{
 const c={geminiEnabled:true,geminiComplianceApproved:true,geminiAllowPaid:false,geminiKey:'fixture',geminiModel:'gemini-4-hydrogen',geminiFastModel:'gemini-3.8-flash',deepseekEnabled:true,deepseekAllowPaid:true,deepseekKey:'fixture',deepseekModel:'deepseek-flash',openrouterKey:'fixture'};
 assert.deepEqual(directCandidates(c,{tier:'standard'}),['gemini-direct/gemini-4-hydrogen','gemini-direct/gemini-3.8-flash','deepseek-direct/deepseek-flash','openrouter/free']);
 assert.equal(directCandidates(c,{tier:'low'})[0],'gemini-direct/gemini-3.8-flash');
});
test('model tier changes actual candidate ordering and the extra tier prefers the higher-capability route',()=>{
 const c={geminiEnabled:true,geminiComplianceApproved:true,geminiKey:'fixture',geminiModel:'gemini-3.8-flash',geminiFastModel:'gemini-3.5-flash-lite',deepseekEnabled:true,deepseekAllowPaid:true,deepseekKey:'fixture',deepseekModel:'deepseek-flash',openrouterKey:'fixture'};
 assert.equal(directCandidates(c,{tier:'low'})[0],'gemini-direct/gemini-3.5-flash-lite');
 assert.equal(directCandidates(c,{tier:'standard'})[0],'gemini-direct/gemini-3.8-flash');
 assert.equal(directCandidates(c,{tier:'flash'})[0],'gemini-direct/gemini-3.5-flash-lite');
 assert.equal(directCandidates(c,{tier:'extra'})[0],'deepseek-direct/deepseek-flash');
});

test('direct Gemini and DeepSeek routes are combined with the live free OpenRouter catalogue',async()=>{
 const config={geminiEnabled:true,geminiComplianceApproved:true,geminiKey:'fixture',geminiModel:'gemini-3.8-flash',geminiFastModel:'gemini-3.5-flash-lite',openrouterKey:'fixture',modelCacheMs:60000,maxAiAttempts:12};
 const fetchImpl=async()=>Response.json({data:[{id:'qwen/qwen3-8b:free',pricing:{prompt:'0',completion:'0'},context_length:32768,architecture:{input_modalities:['text'],output_modalities:['text']},supported_parameters:[]}]});
 const ai=new FreeAI(config,fetchImpl,()=>1000);
 const models=await ai.models(new AbortController().signal,false,0,false,'general','standard');
 assert(models.includes('gemini-direct/gemini-3.8-flash'));
 assert(models.includes('qwen/qwen3-8b:free'));
 assert(models.includes('openrouter/free'));
});
test('direct Gemini works without an OpenRouter key and never attempts an unauthenticated catalogue route',async()=>{
 let calls=0;
 const ai=new FreeAI({geminiEnabled:true,geminiComplianceApproved:true,geminiKey:'fixture',geminiModel:'gemini-3.8-flash',geminiFastModel:'gemini-3.5-flash-lite',openrouterKey:'',maxAiAttempts:12},async()=>{calls++;throw Error('OpenRouter must not be queried');},()=>1000);
 const models=await ai.models(new AbortController().signal,false,0,false,'general','standard');
 assert.deepEqual(models,['gemini-direct/gemini-3.8-flash','gemini-direct/gemini-3.5-flash-lite']);
 assert.equal(calls,0);
});
