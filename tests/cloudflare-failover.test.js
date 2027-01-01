import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {FreeAI} from '../lib/ai.js';
import {CLOUDFLARE_AI_PREFIX,CLOUDFLARE_AI_MODELS} from '../lib/text-provider.js';

const cloudflareModels=[
  CLOUDFLARE_AI_PREFIX+CLOUDFLARE_AI_MODELS.glm,
  CLOUDFLARE_AI_PREFIX+CLOUDFLARE_AI_MODELS.gemma
];
const openrouterModel='fixture-fallback:free';

function makeAI(fetchImpl,models=[...cloudflareModels,openrouterModel]){
  const config={
    openrouterKey:'fixture-openrouter-key',
    cloudflareTextEnabled:true,
    cloudflareToken:'fixture-cloudflare-token',
    cloudflareAccountId:'a'.repeat(32),
    cloudflareTextDailyNeuronBudget:4000,
    cloudflareBudget:{reserveNeurons:()=>true},
    frontendUrl:'https://pongy.example',
    aiTotalMs:2500,
    aiAttemptMs:700,
    aiFirstTokenMs:600,
    aiComplexFirstTokenMs:800,
    maxConcurrent:1,
    maxOutputTokens:128,
    codingOutputTokens:256,
    maxAiAttempts:6,
    modelPreferences:[]
  };
  const ai=new FreeAI(config,fetchImpl);
  ai.models=async()=>[...models];
  return ai;
}

function response(){
  const res=new EventEmitter();
  res.output='';
  res.headersSent=false;
  res.destroyed=false;
  res.writableEnded=false;
  res.set=()=>res;
  res.flushHeaders=()=>{res.headersSent=true;};
  res.write=value=>{res.output+=value;return true;};
  res.end=value=>{res.output+=value||'';res.writableEnded=true;};
  return res;
}
const request=()=>({user:{id:42},body:{locale:'en'}});
const messages=[{role:'user',content:'Explain a harmless programming concept.'}];
const completed=()=>new Response(
  'data: '+JSON.stringify({choices:[{delta:{content:'Recovered by the free OpenRouter fallback.'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n'
);
const cloudflareCall=url=>String(url).startsWith('https://api.cloudflare.com/client/v4/accounts/');
const routerCall=url=>String(url)==='https://openrouter.ai/api/v1/chat/completions';

test('Cloudflare authentication, billing and permission failures cool down that provider and fall back without leaking details',async()=>{
  for(const status of [401,402,403]){
    const calls=[];
    const ai=makeAI(async(url,options)=>{
      calls.push({url:String(url),authorization:options.headers.Authorization});
      if(cloudflareCall(url))return Response.json({error:{message:'private-cloudflare-detail fixture-cloudflare-token'}},{status});
      assert(routerCall(url));
      return completed();
    });
    const res=response();
    await ai.respond(request(),res,messages);
    assert.deepEqual(calls.map(call=>call.url),[
      'https://api.cloudflare.com/client/v4/accounts/'+ai.config.cloudflareAccountId+'/ai/v1/chat/completions',
      'https://openrouter.ai/api/v1/chat/completions'
    ]);
    assert.equal(ai.providerReady('cloudflare'),false);
    assert.match(res.output,/Recovered by the free OpenRouter fallback/);
    assert.match(res.output,/DONE/);
    assert.doesNotMatch(res.output,/fixture-cloudflare-token|private-cloudflare-detail/);
    assert.equal(ai.busy.size,0);
  }
});

test('Cloudflare account-wide quota errors skip the second Cloudflare model before free fallback',async()=>{
  const models=[...cloudflareModels,openrouterModel],calls=[];
  const ai=makeAI(async(url,options)=>{
    const body=JSON.parse(options.body);
    calls.push({url:String(url),model:body.model});
    if(cloudflareCall(url))return Response.json({error:{message:'account rate limit reached for fixture-cloudflare-token'}},{status:429});
    return completed();
  },models);
  const res=response();
  const previousWarn=console.warn;
  const warnings=[];
  console.warn=(...args)=>warnings.push(args.join(' '));
  try { await ai.respond(request(),res,messages); } finally { console.warn=previousWarn; }
  assert.match(warnings.join(' '),/"willFallback":true/);
  assert.equal(calls.length,2);
  assert(cloudflareCall(calls[0].url));
  assert(routerCall(calls[1].url));
  assert.equal(ai.providerReady('cloudflare'),false);
  assert.match(res.output,/Recovered by the free OpenRouter fallback/);
  assert.doesNotMatch(res.output,/fixture-cloudflare-token/);
});

test('Cloudflare model-specific throttling advances to its other allowlisted model',async()=>{
  const calls=[];
  const ai=makeAI(async(url,options)=>{
    const body=JSON.parse(options.body);
    calls.push({url:String(url),model:body.model});
    if(cloudflareCall(url)){
      if(body.model===CLOUDFLARE_AI_MODELS.glm)return Response.json({error:{message:'This model is temporarily rate limited'}},{status:429});
      return Response.json({error:{message:'This model is temporarily unavailable'}},{status:503});
    }
    return completed();
  });
  const res=response();
  await ai.respond(request(),res,messages);
  assert.equal(calls.length,3);
  assert.equal(calls[0].model,CLOUDFLARE_AI_MODELS.glm);
  assert.equal(calls[1].model,CLOUDFLARE_AI_MODELS.gemma);
  assert(routerCall(calls[2].url));
  assert.match(res.output,/Recovered by the free OpenRouter fallback/);
  assert.equal(ai.busy.size,0);
});

test('Cloudflare network timeouts, empty streams and malformed SSE fall through to a complete free response',async()=>{
  for(const mode of ['timeout','empty','malformed']){
    let cloudflareCalls=0,routerCalls=0;
    const ai=makeAI(async (url,options)=>{
      if(cloudflareCall(url)){
        cloudflareCalls++;
        if(mode==='timeout')return await new Promise((resolve,reject)=>{
          const fail=()=>reject(new DOMException('The operation was aborted','AbortError'));
          if(options.signal.aborted)fail();
          else options.signal.addEventListener('abort',fail,{once:true});
        });
        if(mode==='empty')return new Response('data: [DONE]\n\n');
        return new Response('data: {not-json}\n\n');
      }
      routerCalls++;
      return completed();
    },[cloudflareModels[0],openrouterModel]);
    if(mode==='timeout'){
      ai.config.aiAttemptMs=45;
      ai.config.aiFirstTokenMs=70;
      ai.config.aiTotalMs=1800;
    }
    const res=response();
    const previousWarn=console.warn;
    const warnings=[];
    if(mode==='timeout')console.warn=(...args)=>warnings.push(args.join(' '));
    try { await ai.respond(request(),res,messages); } finally { console.warn=previousWarn; }
    if(mode==='timeout')assert.match(warnings.join(' '),/"reason":"attempt_deadline"/);
    assert.equal(cloudflareCalls,1,mode);
    assert.equal(routerCalls,1,mode);
    assert.match(res.output,/Recovered by the free OpenRouter fallback/,mode);
    assert.match(res.output,/DONE/,mode);
    assert.doesNotMatch(res.output,/fixture-cloudflare-token/,mode);
    assert.equal(ai.busy.size,0,mode);
  }
});

test('Cloudflare provider auth cooldown does not disable independent OpenRouter routes',async()=>{
  const ai=makeAI(async url=>cloudflareCall(url)
    ?Response.json({error:{message:'unauthorized fixture secret'}},{status:401})
    :completed());
  const first=response();
  await ai.respond(request(),first,messages);
  assert.equal(ai.providerReady('cloudflare'),false);
  assert.equal(ai.providerReady('openrouter'),true);
  const later=response();
  await ai.respond(request(),later,messages);
  assert.match(later.output,/Recovered by the free OpenRouter fallback/);
  assert.equal(ai.busy.size,0);
});
