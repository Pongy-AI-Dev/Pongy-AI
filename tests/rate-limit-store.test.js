import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {RedisRestRateLimitStore,RenderRedisRateLimitStore,createRenderRedisConnection,inspectSharedRateLimitBackend} from '../lib/rate-limit-store.js';
import {loadConfig} from '../lib/config.js';
import {createApp} from '../server.js';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';

const response=(result,status=200)=>({ok:status>=200&&status<300,status,json:async()=>result});

test('Upstash REST store atomically increments a hashed key with the configured window',async()=>{
 const calls=[];
 const store=new RedisRestRateLimitStore({url:'https://example.upstash.io',token:'test-token',keySecret:'a'.repeat(48),prefix:'route-1',fetchImpl:async(url,options)=>{calls.push({url,options,body:JSON.parse(options.body)});return response({result:[3,42000]});}});
 store.init({windowMs:60000});
 const result=await store.increment('203.0.113.8');
 assert.equal(result.totalHits,3);
 assert.ok(result.resetTime instanceof Date);
 assert.equal(calls[0].options.headers.Authorization,'Bearer test-token');
 assert.equal(calls[0].body[0],'EVAL');
 assert.equal(calls[0].body[4],'60000');
 assert.ok(!calls[0].body[3].includes('203.0.113.8'));
});

test('Upstash REST store supports decrement, reset and read',async()=>{
 const calls=[],results=[{result:2},{result:'OK'},{result:[4,12000]}];
 const store=new RedisRestRateLimitStore({url:'https://example.upstash.io',token:'x',keySecret:'b'.repeat(48),fetchImpl:async(_url,options)=>{calls.push(JSON.parse(options.body));return response(results.shift());}});
 store.init({windowMs:30000});
 await store.decrement('client');
 await store.resetKey('client');
 assert.equal((await store.get('client')).totalHits,4);
 assert.deepEqual(calls.map(x=>x[0]),['EVAL','DEL','EVAL']);
});

test('Upstash REST store opens a short circuit after an upstream failure',async()=>{
 let calls=0;
 const store=new RedisRestRateLimitStore({url:'https://example.upstash.io',token:'x',keySecret:'c'.repeat(48),fetchImpl:async()=>{calls++;return response({error:'down'},503);}});
 await assert.rejects(store.increment('client'),/status 503/);
 await assert.rejects(store.increment('client'),/circuit is open/);
 assert.equal(calls,1);
});

test('Render Valkey store uses atomic commands and never sends the raw IP as a Redis key',async()=>{
 const calls=[];
 const connection={
  ensureConnected:async()=>{},
  client:{
   eval:async(script,options)=>{
    calls.push({script,options});
    if(script.includes("INCR"))return [2,45000];
    if(script.includes("GET"))return [4,12000];
    return 1;
   },
   del:async(key)=>{calls.push({command:'DEL',key});return 1;}
  }
 };
 const store=new RenderRedisRateLimitStore({connection,keySecret:'d'.repeat(48),prefix:'route-2'});
 store.init({windowMs:60000});
 const result=await store.increment('2001:db8::1');
 assert.equal(result.totalHits,2);
 assert.ok(result.resetTime instanceof Date);
 assert.equal(calls[0].options.arguments[0],'60000');
 assert.ok(calls[0].options.keys[0].startsWith('pongy:rl:v1:route-2:'));
 assert.ok(!calls[0].options.keys[0].includes('2001:db8::1'));
 await store.decrement('2001:db8::1');
 assert.equal((await store.get('2001:db8::1')).totalHits,4);
 await store.resetKey('2001:db8::1');
 assert.equal(calls.at(-1).command,'DEL');
});


test('two instances share the same hashed Render counter and isolate different account identities',async()=>{
 const counters=new Map();
 const connection={
  ensureConnected:async()=>{},
  client:{eval:async(script,{keys,arguments:args})=>{
   const key=keys[0];
   if(script.includes("redis.call('DECR'")){
    const count=Math.max(0,(counters.get(key)||0)-1);
    if(count===0)counters.delete(key);else counters.set(key,count);
    return count;
   }
   if(script.includes("redis.call('INCR'")){
    const count=(counters.get(key)||0)+1;counters.set(key,count);return [count,Number(args[0])];
   }
   return [counters.get(key)||0,counters.has(key)?60000:-2];
  },del:async key=>{counters.delete(key);return 1;}}
 };
 const one=new RenderRedisRateLimitStore({connection,keySecret:'f'.repeat(48),prefix:'account-ai'});
 const two=new RenderRedisRateLimitStore({connection,keySecret:'f'.repeat(48),prefix:'account-ai'});
 assert.equal((await one.increment('account:42')).totalHits,1);
 assert.equal((await two.increment('account:42')).totalHits,2);
 assert.equal((await two.increment('account:43')).totalHits,1);
});

test('Render Redis connection rejects public HTTP, malformed and non-Redis URLs before connecting',()=>{
 assert.throws(()=>createRenderRedisConnection('https://redis.example.test'),/redis:\/\/ or rediss:\/\//);
 assert.throws(()=>createRenderRedisConnection('redis://'),/redis:\/\/ or rediss:\/\//);
 assert.throws(()=>createRenderRedisConnection('rediss://redis.example.test:6379?token=unsafe'),/redis:\/\/ or rediss:\/\//);
});

test('Render store circuit opens after connection failures',async()=>{
 let calls=0;
 const connection={ensureConnected:async()=>{calls++;throw new Error('offline');},client:{eval:async()=>[1,1000],del:async()=>1}};
 const store=new RenderRedisRateLimitStore({connection,keySecret:'e'.repeat(48)});
 await assert.rejects(store.increment('account:1'),/offline/);
 await assert.rejects(store.increment('account:1'),/circuit is open/);
 assert.equal(calls,1);
});

test('config requires both Upstash settings and rejects conflicting backends',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-rl-config-'));
 try{
  assert.throws(()=>loadConfig({DATA_DIR:'data',UPSTASH_REDIS_REST_URL:'https://example.upstash.io'},dir),/configured together/);
  assert.throws(()=>loadConfig({DATA_DIR:'data',REDIS_URL:'http://example.test:6379'},dir),/redis:\/\/ or rediss:\/\//);
  assert.throws(()=>loadConfig({DATA_DIR:'data',REDIS_URL:'redis://example.test:6379',UPSTASH_REDIS_REST_URL:'https://example.upstash.io',UPSTASH_REDIS_REST_TOKEN:'x'},dir),/only one shared rate-limit backend/);
  const c=loadConfig({DATA_DIR:'data',REDIS_URL:'redis://red-example:6379'},dir);
  assert.equal(c.redisUrl,'redis://red-example:6379');
  assert.equal(c.rateLimitRedisUrl,'');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});


test('authenticated AI account quota is shared across routes and changing IP addresses',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-account-ai-limit-'));
 const config=loadConfig({
  DATA_DIR:dir,
  JWT_SECRET:'account-ai-jwt-secret-'.repeat(3),
  SESSION_SECRET:'account-ai-session-secret-'.repeat(3),
  TRUST_PROXY:'1'
 },process.cwd());
 const runtime=createApp({config});
 const userId=runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)').run('account-limit@example.test','fixture-password').lastInsertRowid;
 const token=jwt.sign({id:userId,v:0},config.jwtSecret,{algorithm:'HS256',issuer:'pongy-server',audience:'pongy-web',expiresIn:'1h'});
 const apiToken='pongy_api_'+'A'.repeat(43),mcpToken='pongy_'+'B'.repeat(43);
 const apiHash=crypto.createHash('sha256').update(apiToken).digest('hex'),mcpHash=crypto.createHash('sha256').update(mcpToken).digest('hex');
 runtime.db.prepare('INSERT INTO api_keys(user_id,token_hash,created_at) VALUES(?,?,?)').run(userId,apiHash,Date.now());
 runtime.db.prepare('INSERT INTO mcp_tokens(user_id,token_hash,created_at) VALUES(?,?,?)').run(userId,mcpHash,Date.now());
 const server=await new Promise(resolve=>{const instance=runtime.app.listen(0,'127.0.0.1',()=>resolve(instance));});
 try{
  const origin='http://127.0.0.1:'+server.address().port;
  for(let i=0;i<20;i++){
   const response=await fetch(origin+(i%2?'/api/skill-builder':'/api/chat'),{
    method:'POST',
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','X-Forwarded-For':'198.51.100.'+(i+1)},
    body:JSON.stringify({messages:[]})
   });
   assert.notEqual(response.status,429,'the first twenty account requests should fit the shared minute budget');
  }
  const limited=await fetch(origin+'/api/chat',{
   method:'POST',
   headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','X-Forwarded-For':'198.51.100.250'},
   body:JSON.stringify({messages:[]})
  });
  assert.equal(limited.status,429);
  assert.equal((await limited.json()).code,'ACCOUNT_AI_RATE_LIMIT');
  const externalApiLimited=await fetch(origin+'/v1/chat/completions',{
   method:'POST',
   headers:{Authorization:'Bearer '+apiToken,'Content-Type':'application/json','X-Forwarded-For':'198.51.100.251'},
   body:JSON.stringify({messages:[]})
  });
  assert.equal(externalApiLimited.status,429,'OpenAI-compatible API must share the same per-account AI budget');
  assert.equal((await externalApiLimited.json()).code,'ACCOUNT_AI_RATE_LIMIT');
  const mcpLimited=await fetch(origin+'/mcp',{
   method:'POST',
   headers:{Authorization:'Bearer '+mcpToken,'Content-Type':'application/json','X-Forwarded-For':'198.51.100.252'},
   body:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'rate-limit-test',version:'1.0'}}})
  });
  assert.equal(mcpLimited.status,429,'MCP must share the same per-account AI budget');
  assert.equal((await mcpLimited.json()).code,'ACCOUNT_AI_RATE_LIMIT');
 }finally{
  server.closeAllConnections?.();
  await new Promise(resolve=>server.close(resolve));
  runtime.close();
  fs.rmSync(dir,{recursive:true,force:true});
 }
});

test('shared store outage falls back to local rate limits instead of taking the service offline',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-rl-fallback-'));
 const config=loadConfig({
  DATA_DIR:dir,
  JWT_SECRET:'fallback-jwt-secret-'.repeat(3),
  SESSION_SECRET:'fallback-session-secret-'.repeat(3),
  UPSTASH_REDIS_REST_URL:'https://example.upstash.io',
  UPSTASH_REDIS_REST_TOKEN:'test-token'
 },process.cwd());
 const runtime=createApp({config,fetchImpl:async()=>{throw new Error('simulated Redis outage');}});
 const server=await new Promise(resolve=>{const instance=runtime.app.listen(0,'127.0.0.1',()=>resolve(instance));});
 try{
  const origin='http://127.0.0.1:'+server.address().port;
  const result=await fetch(origin+'/healthz');
  assert.equal(result.status,200);
  assert.deepEqual(await result.json(),{status:'ok'});
  const statuses=[];
  for(let i=0;i<9;i++){
   const response=await fetch(origin+'/api/firebase/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'fallback-'+i+'@example.test',password:'ValidPassword123'})});
   statuses.push(response.status);
  }
  assert.equal(statuses.at(-1),429,'local fallback must enforce the existing per-IP mail limit during Redis outage');
  assert.ok(statuses.slice(0,-1).every(status=>status!==429),'local fallback must not rate-limit earlier than the configured threshold');
 }finally{
  server.closeAllConnections?.();
  await new Promise(resolve=>server.close(resolve));
  runtime.close();
  fs.rmSync(dir,{recursive:true,force:true});
 }
});


test('developer Redis health probe validates Render Key Value with PING and exposes no connection details',async()=>{
 let connected=0,pings=0;
 const result=await inspectSharedRateLimitBackend({connection:{ensureConnected:async()=>{connected++},client:{ping:async()=>{pings++;return 'PONG'}}}});
 assert.deepEqual(result.backend,'render-key-value');
 assert.equal(result.configured,true);
 assert.equal(result.ready,true);
 assert.equal(connected,1);
 assert.equal(pings,1);
 assert.equal(JSON.stringify(result).includes('redis://'),false);
});

test('developer Redis health probe validates Upstash REST without exposing its bearer token',async()=>{
 let request;
 const result=await inspectSharedRateLimitBackend({url:'https://example.upstash.io',token:'private-test-token',fetchImpl:async(url,options)=>{request={url,options,body:JSON.parse(options.body)};return response({result:'PONG'});}});
 assert.equal(result.backend,'upstash-rest');
 assert.equal(result.configured,true);
 assert.equal(result.ready,true);
 assert.equal(request.body[0],'PING');
 assert.equal(request.options.redirect,'error');
 assert.equal(JSON.stringify(result).includes('private-test-token'),false);
});

test('developer Redis health probe reports local mode when no shared backend is configured',async()=>{
 assert.deepEqual(await inspectSharedRateLimitBackend({}),{backend:'local',configured:false,ready:false,latencyMs:null});
});

test('developer Redis health probe sanitizes connection failures',async()=>{
 const result=await inspectSharedRateLimitBackend({connection:{ensureConnected:async()=>{throw new Error('rediss://user:secret@example.test')},client:{ping:async()=> 'PONG'}}});
 assert.equal(result.backend,'render-key-value');
 assert.equal(result.configured,true);
 assert.equal(result.ready,false);
 assert.equal(JSON.stringify(result).includes('secret'),false);
});


test('developer Redis health probe bounds a stalled connection PING',async()=>{
 const started=Date.now();
 const result=await inspectSharedRateLimitBackend({connection:{ensureConnected:async()=>{},client:{ping:()=>new Promise(()=>{})}},timeoutMs:25});
 assert.equal(result.backend,'render-key-value');
 assert.equal(result.configured,true);
 assert.equal(result.ready,false);
 assert.ok(result.latencyMs>=20&&result.latencyMs<500);
 assert.ok(Date.now()-started<500);
});
