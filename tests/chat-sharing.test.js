import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import Database from 'better-sqlite3';
import {createChatSharing,renderSharedChatHtml} from '../lib/chat-sharing.js';
import {createApp} from '../server.js';
import {loadConfig} from '../lib/config.js';

test('chat share tokens are hashed, expire, revoke and publish only clean selected text',()=>{
  const db=new Database(':memory:');db.exec('CREATE TABLE users(id INTEGER PRIMARY KEY)');
  db.prepare('INSERT INTO users(id) VALUES(1)').run();
  let time=1000;const sharing=createChatSharing(db,()=>time);
  try{
    const created=sharing.create(1,'chat-1','<&Private title>',[
      {role:'user',text:'Question <script>alert(1)</script>',createdAt:900,meta:{secret:'must not leak'},attachments:[{id:'secret-file'}]},
      {role:'assistant',text:'Answer & explanation'},
    ],'1h');
    assert.equal(created.expiresAt-time,60*60*1000);
    const row=db.prepare('SELECT token_hash,payload FROM chat_shares WHERE id=?').get(created.id);
    assert(!row.token_hash.includes(created.token),'raw bearer token was stored instead of a hash');
    assert(!row.payload.includes('secret-file'),'attachments must not be copied');
    assert(!row.payload.includes('must not leak'),'message metadata must not be copied');
    const page=renderSharedChatHtml(sharing.read(created.token));
    assert(page.includes('&lt;&amp;Private title&gt;'));
    assert(page.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert(!page.includes('<script>'));
    assert.match(page,/noindex,nofollow,noarchive/);
    assert.equal(sharing.list(1,'chat-1').length,1);
    assert.equal(sharing.list(2,'chat-1').length,0);
    assert.equal(sharing.remove(2,'chat-1',created.id),false);
    assert.equal(sharing.read('invalid'),null);
    time=created.expiresAt+1;
    assert.equal(sharing.read(created.token),null);
    const second=sharing.create(1,'chat-1','Title',[{role:'assistant',text:'A'}],'30d');
    assert.equal(sharing.remove(1,'chat-1',second.id),true);
    assert.equal(sharing.read(second.token),null);
    assert.equal(sharing.remove(1,'chat-1',second.id),false);
  }finally{db.close();}
});

test('chat share HTTP routes are owner-scoped, time-limited, revocable and export real office documents',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-chat-sharing-'));
  const runtime=createApp({config:loadConfig({
    DATA_DIR:dir,
    JWT_SECRET:'chat-sharing-jwt-secret-'.repeat(4),
    SESSION_SECRET:'chat-sharing-session-secret-'.repeat(4),
  },dir)});
  for(const email of ['owner@example.test','other@example.test']){
    runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)')
      .run(email,bcrypt.hashSync('fixture-password',4));
  }
  const server=await new Promise(resolve=>{const instance=runtime.app.listen(0,'127.0.0.1',()=>resolve(instance));});
  const base='http://127.0.0.1:'+server.address().port;
  async function login(email){
    const response=await fetch(base+'/api/login',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({email,password:'fixture-password'})});
    assert.equal(response.status,200,await response.clone().text());
    return response.headers.get('set-cookie').split(';')[0];
  }
  async function request(url,method,cookie,body){
    return fetch(base+url,{method,headers:{Origin:base,Cookie:cookie,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  }
  try{
    const owner=await login('owner@example.test'),other=await login('other@example.test');
    const chatId='shared-chat-1';
    const chat={title:'Shared example',pinned:false,messages:[
      {role:'user',text:'First message <b>safe text</b>'},
      {role:'assistant',text:'PRIVATE-UNSELECTED-MIDDLE'},
      {role:'user',text:'Second selected prompt'},
      {role:'assistant',text:'The selected answer'},
    ]};
    assert.equal((await request('/api/chats/'+chatId,'PUT',owner,chat)).status,200);

    const bad=await request('/api/chats/'+chatId+'/shares','POST',owner,{messageIndexes:[0,0],expiresIn:'7d'});
    assert.equal(bad.status,400);
    const create=await request('/api/chats/'+chatId+'/shares','POST',owner,{messageIndexes:[0,2,3],expiresIn:'24h'});
    assert.equal(create.status,201,await create.clone().text());
    const created=await create.json();
    assert(created.id);assert(created.url.includes('/s/'));assert(!('token' in created));
    const token=new URL(created.url).pathname.split('/').pop();

    const publicPage=await fetch(base+'/s/'+token);
    assert.equal(publicPage.status,200);
    const html=await publicPage.text();
    assert(html.includes('First message &lt;b&gt;safe text&lt;/b&gt;'));
    assert(html.includes('Second selected prompt'));
    assert(html.includes('The selected answer'));
    assert(!html.includes('PRIVATE-UNSELECTED-MIDDLE'));
    assert.match(publicPage.headers.get('content-security-policy'),/default-src 'none'/);
    assert.equal(publicPage.headers.get('x-robots-tag'),'noindex, nofollow, noarchive');
    assert.equal(publicPage.headers.get('referrer-policy'),'no-referrer');

    assert.equal((await request('/api/chats/'+chatId+'/shares','GET',other)).status,404);
    assert.equal((await request('/api/chats/'+chatId+'/shares/'+created.id,'DELETE',other)).status,404);
    const list=await request('/api/chats/'+chatId+'/shares','GET',owner);
    assert.equal((await list.json()).shares.length,1);

    for(const format of ['docx','pptx']){
      const response=await request('/api/chats/'+chatId+'/export','POST',owner,{format,messageIndexes:[0,2,3]});
      assert.equal(response.status,200,await response.clone().text());
      const file=await response.json(),bytes=Buffer.from(file.base64,'base64');
      assert(bytes.length>1000);
      assert.equal(bytes.subarray(0,2).toString(),'PK','Office exports must be real ZIP-based DOCX/PPTX files');
      assert(file.fileName.endsWith('.'+format));
    }

    assert.equal((await request('/api/chats/'+chatId+'/shares/'+created.id,'DELETE',owner)).status,200);
    assert.equal((await fetch(base+'/s/'+token)).status,404);
  }finally{
    server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
    runtime.close();fs.rmSync(dir,{recursive:true,force:true});
  }
});
