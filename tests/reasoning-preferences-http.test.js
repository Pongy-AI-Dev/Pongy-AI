import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import {createApp} from '../server.js';
import {loadConfig} from '../lib/config.js';

test('server round-trips every supported per-model reasoning level without legacy filtering',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-reasoning-prefs-'));
 const runtime=createApp({config:loadConfig({DATA_DIR:dir,JWT_SECRET:'reasoning-prefs-jwt-'.repeat(5),SESSION_SECRET:'reasoning-prefs-session-'.repeat(5)},dir)});
 runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)').run('reasoning@example.test',bcrypt.hashSync('fixture-password',4));
 const server=await new Promise(resolve=>{const instance=runtime.app.listen(0,'127.0.0.1',()=>resolve(instance));});
 const base='http://127.0.0.1:'+server.address().port;
 let cookie='';
 const call=(url,method='GET',body)=>fetch(base+url,{method,headers:{Origin:base,Cookie:cookie,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 try{
  const login=await call('/api/login','POST',{email:'reasoning@example.test',password:'fixture-password'});
  assert.equal(login.status,200);cookie=login.headers.getSetCookie()[0].split(';')[0];
  const choices={smart:true,search:false,agent:'standard',thinking:'high',speedMultiplier:1,thinkingByAgent:{standard:'high',flash:'medium',reasoning:'extra_high',coding:'ultra',vision:'auto',low:'low'},multiAgent:false};
  const saved=await call('/api/preferences','PUT',{aiChoices:choices,aiChoicesUpdatedAt:Date.now()});
  assert.equal(saved.status,200);
  const prefs=await(await call('/api/preferences')).json();
  assert.deepEqual(prefs.aiChoices.thinkingByAgent,choices.thinkingByAgent);
  assert.equal(prefs.aiChoices.thinking,'high');
 }finally{
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));runtime.close();fs.rmSync(dir,{recursive:true,force:true});
 }
});
