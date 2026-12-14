import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import yauzl from 'yauzl';
import {createApp} from '../server.js';
import {loadConfig} from '../lib/config.js';
function zipEntries(buffer){return new Promise((resolve,reject)=>yauzl.fromBuffer(buffer,{lazyEntries:true},(error,zip)=>{if(error)return reject(error);const names=[];zip.on('error',reject);zip.on('entry',entry=>{names.push(entry.fileName);zip.readEntry();});zip.on('end',()=>resolve(names));zip.readEntry();}));}
test('exhausted provider errors attach a real PPTX template only for explicit presentations',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-presentation-fallback-')),config=loadConfig({DATA_DIR:dir,JWT_SECRET:'presentation-fallback-jwt-'.repeat(3),SESSION_SECRET:'presentation-fallback-session-'.repeat(3)},process.cwd());
 const runtime=createApp({config,fetchImpl:async()=>{throw new Error('unexpected network request')}});
 runtime.ai.respond=async(_req,res)=>{res.set({'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache'});res.flushHeaders();res.write('event: error\ndata: '+JSON.stringify({error:'all free models unavailable',code:'AI_UNAVAILABLE'})+'\n\n');res.end();};
 runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)').run('presentation@example.test',bcrypt.hashSync('fixture-password',4));
 const server=await new Promise(resolve=>{const value=runtime.app.listen(0,'127.0.0.1',()=>resolve(value));}),base='http://127.0.0.1:'+server.address().port;
 try{
  const login=await fetch(base+'/api/login',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({email:'presentation@example.test',password:'fixture-password'})});assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0],headers={Cookie:cookie,Origin:base,'Content-Type':'application/json'};
  const ask=prompt=>fetch(base+'/api/chat',{method:'POST',headers,body:JSON.stringify({messages:[{role:'user',content:prompt}],mode:'chat',locale:'ru'})});
  const response=await ask('Сделай презентацию про Марс');const sse=await response.text();assert.equal(response.status,200);assert.match(sse,/event: attachments/);assert.match(sse,/Шаблон презентации/);assert.doesNotMatch(sse,/event: error/);assert.match(sse,/[DONE]/);
  const rows=runtime.db.prepare('SELECT json FROM files WHERE user_id=(SELECT id FROM users WHERE email=?)').all('presentation@example.test');assert.equal(rows.length,1);const file=JSON.parse(rows[0].json);assert.match(file.name,/Марс.*pptx$/);const bytes=Buffer.from(file.base64,'base64');assert.equal(bytes.subarray(0,2).toString(),'PK');const entries=await zipEntries(bytes);assert(entries.includes('ppt/presentation.xml'));assert(entries.includes('ppt/slides/slide6.xml'));assert(!JSON.stringify(entries).includes('Invented fact'));
  const ordinary=await ask('Расскажи о Марсе');const ordinaryText=await ordinary.text();assert.doesNotMatch(ordinaryText,/event: attachments/);assert.match(ordinaryText,/AI_UNAVAILABLE/);assert.equal(runtime.db.prepare('SELECT count(*) n FROM files WHERE user_id=(SELECT id FROM users WHERE email=?)').get('presentation@example.test').n,1);
 }finally{server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));await runtime.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('partial model output is preserved and never replaced with a fallback deck',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-presentation-partial-')),config=loadConfig({DATA_DIR:dir,JWT_SECRET:'presentation-partial-jwt-'.repeat(3),SESSION_SECRET:'presentation-partial-session-'.repeat(3)},process.cwd()),runtime=createApp({config,fetchImpl:async()=>{throw new Error('unexpected network request')}});
 runtime.ai.respond=async(_req,res)=>{res.set({'Content-Type':'text/event-stream; charset=utf-8'});res.flushHeaders();res.write('data: '+JSON.stringify({choices:[{delta:{content:'Partial model text.'}}]})+'\n\n');res.write('event: error\ndata: '+JSON.stringify({error:'interrupted',code:'AI_UNAVAILABLE'})+'\n\n');res.end();};
 runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)').run('partial@example.test',bcrypt.hashSync('fixture-password',4));
 const server=await new Promise(resolve=>{const value=runtime.app.listen(0,'127.0.0.1',()=>resolve(value));}),base='http://127.0.0.1:'+server.address().port;
 try{const login=await fetch(base+'/api/login',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({email:'partial@example.test',password:'fixture-password'})}),cookie=login.headers.get('set-cookie').split(';')[0];const response=await fetch(base+'/api/chat',{method:'POST',headers:{Cookie:cookie,Origin:base,'Content-Type':'application/json'},body:JSON.stringify({messages:[{role:'user',content:'Сделай презентацию про Марс'}],mode:'chat',locale:'ru'})});const text=await response.text();assert.match(text,/Partial model text/);assert.doesNotMatch(text,/event: attachments/);assert.equal(runtime.db.prepare('SELECT count(*) n FROM files').get().n,0);}finally{server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));await runtime.close();fs.rmSync(dir,{recursive:true,force:true});}
});
