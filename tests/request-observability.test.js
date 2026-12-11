import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createApp} from '../server.js';
import {loadConfig} from '../lib/config.js';

test('request diagnostics correlate errors with sanitized CF-Ray without logging user data',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-request-log-'));
 const runtime=createApp({config:loadConfig({
  DATA_DIR:dir,
  JWT_SECRET:'request-log-jwt-secret-'.repeat(3),
  SESSION_SECRET:'request-log-session-secret-'.repeat(3),
  TRUST_PROXY:'1'
 },dir)});
 const server=await new Promise(resolve=>{
  const instance=runtime.app.listen(0,'127.0.0.1',()=>resolve(instance));
 });
 const base='http://127.0.0.1:'+server.address().port,records=[];
 const originalInfo=console.info,originalWarn=console.warn;
 console.info=(...args)=>{if(args[0]==='[request]')records.push(JSON.parse(args[1]));};
 console.warn=(...args)=>{if(args[0]==='[request]')records.push(JSON.parse(args[1]));};
 try{
  const valid=await fetch(base+'/api/login?email=private-user%40example.test',{
   method:'POST',
   headers:{'Content-Type':'application/json','CF-Ray':'0123456789abcdef-FRA','X-Forwarded-For':'198.51.100.42'},
   body:JSON.stringify({email:'private-user@example.test',password:'deliberately-wrong-test-password'})
  });
  assert.equal(valid.status,401);
  assert.equal(records.length,1);
  assert.equal(records[0].method,'POST');
  assert.equal(records[0].routeGroup,'auth');
  assert.equal(records[0].status,401);
  assert.equal(records[0].cfRay,'0123456789abcdef-FRA');
  const serialized=JSON.stringify(records[0]);
  assert(!serialized.includes('private-user'));
  assert(!serialized.includes('198.51.100.42'));
  assert(!serialized.includes('email='));
  const invalid=await fetch(base+'/api/login?token=do-not-log',{
   method:'POST',
   headers:{'Content-Type':'application/json','CF-Ray':'attacker-controlled header value','X-Forwarded-For':'203.0.113.55'},
   body:JSON.stringify({email:'private-user@example.test',password:'deliberately-wrong-test-password'})
  });
  assert.equal(invalid.status,401);
  assert.equal(records.length,2);
  assert.equal(records[1].cfRay,undefined);
  const second=JSON.stringify(records[1]);
  assert(!second.includes('attacker-controlled'));
  assert(!second.includes('203.0.113.55'));
  assert(!second.includes('do-not-log'));
 }finally{
  console.info=originalInfo;
  console.warn=originalWarn;
  server.closeAllConnections?.();
  await new Promise(resolve=>server.close(resolve));
  runtime.close();
  fs.rmSync(dir,{recursive:true,force:true});
 }
});