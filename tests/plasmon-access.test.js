import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import {createApp} from '../server.js';
import {loadConfig} from '../lib/config.js';

test('Plasmon catalogue visibility and dispatch are enforced by server-side developer identity',async()=>{
 const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-plasmon-access-'));
 const env={DATA_DIR:dataDir,FRONTEND_URL:'http://localhost:3000',JWT_SECRET:'plasmon-test-jwt-secret-'.repeat(3),SESSION_SECRET:'plasmon-test-session-secret-'.repeat(3),PONGY_DEVELOPER_EMAILS:'dev@example.test',PONGY_22_PLASMON_API_KEY:'fixture-secret',PONGY_22_PLASMON_BASE_URL:'https://plasmon.example/v1',PONGY_22_PLASMON_MODEL:'vendor/pongy-plasmon-22'};
 const config=loadConfig(env,dataDir),runtime=createApp({config,fetchImpl:async()=>{throw new Error('No external network is expected in this test')}});
 const ordinary=runtime.db.prepare('INSERT INTO users(email,email_verified,token_version) VALUES(?,1,0)').run('member@example.test');
 const developer=runtime.db.prepare('INSERT INTO users(email,email_verified,token_version) VALUES(?,1,0)').run('dev@example.test');
 const token=id=>jwt.sign({id,v:0},config.jwtSecret,{algorithm:'HS256',issuer:'pongy-server',audience:'pongy-web',expiresIn:'1h'});
 const server=await new Promise(resolve=>{const s=runtime.app.listen(0,'127.0.0.1',()=>resolve(s));});
 const base='http://127.0.0.1:'+server.address().port;
 const headers=id=>({cookie:'pongy_session='+token(id),'X-Pongy-Account':id===developer.lastInsertRowid?'dev@example.test':'member@example.test'});
 try{
  const [memberCatalog,devCatalog]=await Promise.all([
   fetch(base+'/api/ai/models',{headers:headers(ordinary.lastInsertRowid)}),
   fetch(base+'/api/ai/models',{headers:headers(developer.lastInsertRowid)})
  ]);
  assert.equal(memberCatalog.status,200);assert.equal(devCatalog.status,200);
  const memberModel=(await memberCatalog.json()).specialModels.find(x=>x.id==='plasmon');
  const devModel=(await devCatalog.json()).specialModels.find(x=>x.id==='plasmon');
  assert.equal(memberModel.available,false);assert.equal(memberModel.availability,'locked');
  assert.equal(devModel.available,true);assert.equal(devModel.availability,'available');

  const attempt=await fetch(base+'/api/chat',{method:'POST',headers:{...headers(ordinary.lastInsertRowid),origin:config.frontendUrl,'content-type':'application/json'},body:JSON.stringify({siteContext:{selectedModel:'plasmon'}})});
  assert.equal(attempt.status,403);
  assert.equal((await attempt.json()).code,'DEVELOPER_MODEL_REQUIRED');

  const developerAttempt=await fetch(base+'/api/chat',{method:'POST',headers:{...headers(developer.lastInsertRowid),origin:config.frontendUrl,'content-type':'application/json'},body:JSON.stringify({siteContext:{selectedModel:'plasmon'}})});
  assert.notEqual(developerAttempt.status,403,'verified developer request must pass the Plasmon access gate');
 }finally{
  await new Promise(resolve=>server.close(resolve));runtime.close();fs.rmSync(dataDir,{recursive:true,force:true});
 }
});

