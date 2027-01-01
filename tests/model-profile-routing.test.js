import test from 'node:test';
import assert from 'node:assert/strict';
import {FreeAI} from '../lib/ai.js';
import {directCandidates} from '../lib/text-provider.js';
import {DEEPSEEK_1214_FREE_MODEL} from '../lib/model-policy.js';
function make(){
 const ai=new FreeAI({openrouterKey:'fixture-key',modelPreferences:[],maxAiAttempts:8},async()=>{throw Error('catalogue should already be warm')});
 ai.expires=Date.now()+10000;
 ai.catalog=[
  {id:DEEPSEEK_1214_FREE_MODEL,name:'DeepSeek V4.1 Flash 1214',description:'reasoning, multi-step coding agents and image analysis',context:1048576,tools:true,reasoning:true,vision:true},
  {id:'meta/general-chat:free',name:'General assistant',description:'general purpose instruction following',context:32000,tools:true,reasoning:false,vision:false},
  {id:'deepseek-coder-v2:free',name:'Code specialist',description:'coding programming software engineering code generation',context:64000,tools:true,reasoning:false,vision:false},
  {id:'qwen-reasoner-32b:free',name:'Reasoning specialist',description:'reasoning mathematical multi-step scientific problem solving',context:128000,tools:true,reasoning:true,vision:false},
  {id:'nvidia/vision-vl-70b:free',name:'Vision specialist',description:'visual image understanding screenshot analysis',context:64000,tools:false,reasoning:false,vision:true}
 ];
 return ai;
}
test('Pongy Reasoning prioritizes free candidates that actually expose reasoning support',async()=>{
 const ids=await make().models(null,false,1000,false,'general','reasoning');
 assert.equal(ids[0],DEEPSEEK_1214_FREE_MODEL);
 assert(ids.includes('openrouter/free'));
});
test('Pongy Code prioritizes programming-capable free candidates and activates coding profile',async()=>{
 const ids=await make().models(null,false,1000,true,'coding','coding');
 assert.equal(ids[0],DEEPSEEK_1214_FREE_MODEL);
 assert(ids.includes('openrouter/free'));
});
test('Pongy Vision filters out models without advertised image input support',async()=>{
 const ids=await make().models(null,false,1000,false,'general','vision');
 assert.deepEqual(ids,[DEEPSEEK_1214_FREE_MODEL,'nvidia/vision-vl-70b:free']);
 assert(!ids.includes('openrouter/free'));
});
test('Vision requests keep image-capable models even when they do not expose tools',async()=>{
 const ai=make();
 ai.catalog=[{id:'vision-only:free',name:'Vision model',context:64000,vision:true,tools:false,reasoning:false}];
 const ids=await ai.models(null,true,1000,true,'general','vision');
 assert.deepEqual(ids,['vision-only:free']);
});test('direct provider profile ordering remains policy-gated and includes the free router fallback',()=>{
 const config={geminiEnabled:true,geminiComplianceApproved:true,geminiKey:'fixture-gemini',geminiModel:'gemini-4-hydrogen',geminiFastModel:'gemini-3.8-flash',openrouterKey:'fixture-openrouter'};
 assert.deepEqual(directCandidates(config,{profile:'complex',tier:'reasoning'}),['gemini-direct/gemini-4-hydrogen','gemini-direct/gemini-3.8-flash','openrouter/free']);
 assert.deepEqual(directCandidates(config,{profile:'coding',tier:'coding'}),['gemini-direct/gemini-4-hydrogen','gemini-direct/gemini-3.8-flash','openrouter/free']);
 assert.deepEqual(directCandidates(config,{vision:true,tier:'vision'}),['gemini-direct/gemini-4-hydrogen','gemini-direct/gemini-3.8-flash','openrouter/free']);
});

test('an explicit concrete model is preferred only when it is present in the eligible free catalogue',async()=>{
 const ai=make();
 const preferred=await ai.models(null,false,1000,false,'general','standard','nvidia/vision-vl-70b:free');
 assert.equal(preferred[0],'nvidia/vision-vl-70b:free');
 const rejected=await ai.models(null,false,1000,false,'general','standard','paid/private-model');
 assert(!rejected.includes('paid/private-model'));
 ai.config.deepseekEnabled=true;ai.config.deepseekKey='fixture-deepseek';ai.config.deepseekModel='deepseek-chat';
 const explicit=await ai.models(null,false,1000,false,'general','standard','nvidia/vision-vl-70b:free');
 assert.equal(explicit[0],'nvidia/vision-vl-70b:free','the explicit OpenRouter choice must precede configured direct providers');
});
test('free DeepSeek 1214 precedes the billable direct DeepSeek API alias',async()=>{
 const ai=make();ai.config.deepseekEnabled=true;ai.config.deepseekAllowPaid=true;ai.config.deepseekKey='fixture-deepseek';ai.config.deepseekModel='deepseek-flash';
 const ids=await ai.models(null,false,1000,false,'general','standard');
 assert.equal(ids[0],DEEPSEEK_1214_FREE_MODEL);
 assert(ids.indexOf('openrouter/free')<ids.indexOf('deepseek-direct/deepseek-flash'));
});
test('tool requests skip models that explicitly do not support function tools',async()=>{
 const ai=make();ai.catalog.find(m=>m.id==='meta/general-chat:free').tools=false;ai.catalog.find(m=>m.id==='deepseek-coder-v2:free').tools=true;ai.catalog.find(m=>m.id==='qwen-reasoner-32b:free').tools=false;ai.catalog.find(m=>m.id==='nvidia/vision-vl-70b:free').tools=true;
 const ids=await ai.models(null,false,1000,true,'general','standard','meta/general-chat:free');
 assert(!ids.includes('meta/general-chat:free'));assert(!ids.includes('qwen-reasoner-32b:free'));
 assert.equal(ids[0],DEEPSEEK_1214_FREE_MODEL);
 assert(ids.includes('openrouter/free'));
});
