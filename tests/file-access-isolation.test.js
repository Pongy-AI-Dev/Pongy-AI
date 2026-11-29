import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import {createApp} from '../server.js';
import {loadConfig} from '../lib/config.js';

test('private uploaded files are isolated across accounts for list, download, preview and lifecycle routes',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-file-isolation-'));
 const runtime=createApp({config:loadConfig({DATA_DIR:dir,JWT_SECRET:'file-isolation-jwt-'.repeat(5),SESSION_SECRET:'file-isolation-session-'.repeat(5)},dir)});
 const userA=runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)').run('file-owner@example.test',bcrypt.hashSync('fixture-password',4)).lastInsertRowid;
 runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)').run('other-user@example.test',bcrypt.hashSync('fixture-password',4));
 const privateText='account-A-private-file-payload';
 const file={id:'private-file-a',name:'private.md',mime:'text/plain',bytes:Buffer.byteLength(privateText),text:privateText,base64:Buffer.from(privateText).toString('base64'),updated_at:Date.now(),analysisKind:'text',analysisComplete:true,editable:true};
 runtime.db.prepare('INSERT INTO files VALUES(?,?,?)').run(file.id,userA,JSON.stringify(file));
 const server=await new Promise(resolve=>{const instance=runtime.app.listen(0,'127.0.0.1',()=>resolve(instance));});
 const base='http://127.0.0.1:'+server.address().port;
 const call=(route,{cookie,method='GET',body}={})=>fetch(base+route,{method,headers:{...(cookie?{Cookie:cookie}:{}),...(body?{Origin:base,'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 async function login(email){const response=await call('/api/login',{method:'POST',body:{email,password:'fixture-password'}});assert.equal(response.status,200);return response.headers.getSetCookie()[0].split(';')[0];}
 try{
  const owner=await login('file-owner@example.test'),other=await login('other-user@example.test');
  for(const route of ['/api/files','/api/files/private-file-a','/api/files/private-file-a/preview']){
   assert.equal((await call(route)).status,401,'unauthenticated access must be denied: '+route);
  }
  const ownerList=await call('/api/files',{cookie:owner});
  assert.equal(ownerList.status,200);
  assert.match(ownerList.headers.get('cache-control')||'',/private/);
  assert.match(ownerList.headers.get('cache-control')||'',/no-store/);
  assert.deepEqual((await ownerList.json()).files.map(item=>item.id),['private-file-a']);
  const ownerPreview=await call('/api/files/private-file-a/preview',{cookie:owner});
  assert.equal(ownerPreview.status,200);
  assert.equal((await ownerPreview.json()).text,privateText);
  const ownerDownload=await call('/api/files/private-file-a',{cookie:owner});
  assert.equal(ownerDownload.status,200);
  assert.equal(await ownerDownload.text(),privateText);
  assert.match(ownerDownload.headers.get('cache-control')||'',/private/);
  const otherList=await call('/api/files',{cookie:other});
  assert.equal(otherList.status,200);
  assert.deepEqual((await otherList.json()).files,[]);
  for(const [route,options] of [
   ['/api/files/private-file-a',{cookie:other}],
   ['/api/files/private-file-a/preview',{cookie:other}],
   ['/api/files/private-file-a/trash',{cookie:other,method:'POST'}],
   ['/api/files/private-file-a/restore',{cookie:other,method:'POST'}],
   ['/api/files/private-file-a',{cookie:other,method:'DELETE'}]
  ]){
   const response=await call(route,options);
   assert.equal(response.status,404,'another account must not discover or mutate the file: '+route);
   const body=await response.text();
   assert.equal(body.includes(privateText),false);
  }
  const rules=fs.readFileSync('firestore.rules','utf8');
  assert.match(rules,/request\.auth\.uid\s*==\s*userId/);
  assert.match(rules,/request\.auth\.token\.email_verified\s*==\s*true/);
 }finally{
  await new Promise(resolve=>server.close(resolve));
  runtime.close();
  fs.rmSync(dir,{recursive:true,force:true});
 }
});
