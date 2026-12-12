import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import {createApp} from '../server.js';
import {loadConfig} from '../lib/config.js';

test('developer routes ignore client role claims and prevent moderation of verified developers',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-developer-boundary-'));
  const runtime=createApp({config:loadConfig({
    DATA_DIR:dir,
    PONGY_DEVELOPER_EMAILS:'admin@example.test',
    JWT_SECRET:'developer-boundary-jwt-'.repeat(4),
    SESSION_SECRET:'developer-boundary-session-'.repeat(4),
  },dir)});
  const adminId=runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)')
    .run('admin@example.test',bcrypt.hashSync('fixture-password',4)).lastInsertRowid;
  runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)')
    .run('ordinary@example.test',bcrypt.hashSync('fixture-password',4));
  const server=await new Promise(resolve=>{
    const instance=runtime.app.listen(0,'127.0.0.1',()=>resolve(instance));
  });
  const base='http://127.0.0.1:'+server.address().port;
  async function request(route,method='GET',body,cookie=''){
    const response=await fetch(base+route,{method,headers:{
      Origin:base,Cookie:cookie,'Content-Type':'application/json',
    },body:body===undefined?undefined:JSON.stringify(body)});
    return {status:response.status,body:await response.text()};
  }
  async function login(email,extra={}){
    const response=await fetch(base+'/api/login',{method:'POST',headers:{
      Origin:base,'Content-Type':'application/json',
    },body:JSON.stringify({email,password:'fixture-password',...extra})});
    assert.equal(response.status,200);
    return {user:(await response.json()).user,cookie:response.headers.get('set-cookie').split(';')[0]};
  }
  try{
    const owner=await login('admin@example.test');
    assert.equal(owner.user.developer,true);
    const protectedAction=await request('/api/admin/users/'+adminId+'/actions','POST',{
      kind:'restrict',reason:'must never moderate a verified developer',
    },owner.cookie);
    assert.equal(protectedAction.status,403,protectedAction.body);
    assert.match(protectedAction.body,/Developer accounts cannot be moderated/);
    assert.equal(runtime.db.prepare('SELECT COUNT(*) n FROM moderation_actions WHERE user_id=?').get(adminId).n,0);

    const ordinary=await login('ordinary@example.test',{
      developer:true,admin:true,isAdmin:true,role:'admin',permissions:['*'],
    });
    assert.equal(ordinary.user.developer,false);
    assert.equal((await request('/api/admin/users','GET',undefined,ordinary.cookie)).status,403);
    assert.equal((await request('/api/admin/ai-firmware','GET',undefined,ordinary.cookie)).status,403);
    assert.equal((await request('/api/admin/users/'+adminId+'/actions','POST',{
      kind:'restrict',reason:'untrusted client role claim',
    },ordinary.cookie)).status,403);
    assert.equal(runtime.db.prepare('SELECT COUNT(*) n FROM moderation_actions').get().n,0);
  }finally{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    runtime.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
