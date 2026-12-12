import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import {createApp} from '../server.js';
import {loadConfig} from '../lib/config.js';

test('projects, library entries and chats remain account-owned across HTTP routes',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-object-boundaries-'));
  const runtime=createApp({config:loadConfig({
    DATA_DIR:dir,
    PONGY_DEVELOPER_EMAILS:'admin@example.test',
    JWT_SECRET:'object-boundary-jwt-'.repeat(4),
    SESSION_SECRET:'object-boundary-session-'.repeat(4),
  },dir)});
  for(const email of ['owner@example.test','other@example.test']){
    runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)')
      .run(email,bcrypt.hashSync('fixture-password',4));
  }
  const ownerId=runtime.db.prepare('SELECT id FROM users WHERE email=?').get('owner@example.test').id;
  const privateFile='PRIVATE-LIBRARY-FILE-CONTENT';
  const file={id:'owner-private-file',name:'private.txt',mime:'text/plain',bytes:Buffer.byteLength(privateFile),
    text:privateFile,base64:Buffer.from(privateFile).toString('base64'),updated_at:Date.now(),
    analysisKind:'text',analysisComplete:true,editable:true};
  runtime.db.prepare('INSERT INTO files(id,user_id,json) VALUES(?,?,?)')
    .run(file.id,ownerId,JSON.stringify(file));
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
  async function login(email){
    const response=await fetch(base+'/api/login',{method:'POST',headers:{
      Origin:base,'Content-Type':'application/json',
    },body:JSON.stringify({email,password:'fixture-password'})});
    assert.equal(response.status,200);
    return response.headers.get('set-cookie').split(';')[0];
  }
  try{
    const owner=await login('owner@example.test'),other=await login('other@example.test');

    const projectPayload={name:'Private project',description:'Owner-only description',
      memory:'PRIVATE_PROJECT_MEMORY',icon:'folder',color:'#123456',chatIds:[],fileIds:[],settings:{theme:'system'}};
    const createdProject=await request('/api/projects','POST',projectPayload,owner);
    assert.equal(createdProject.status,201);
    const project=JSON.parse(createdProject.body);
    assert(project.id);
    const otherProjects=await request('/api/projects','GET',undefined,other);
    assert.equal(otherProjects.status,200);
    assert.deepEqual(JSON.parse(otherProjects.body).projects,[]);
    assert(!otherProjects.body.includes('PRIVATE_PROJECT_MEMORY'));
    assert.equal((await request('/api/projects/'+project.id,'PUT',{...project,version:project.updated_at,name:'Changed by other'},other)).status,404);
    assert.equal((await request('/api/projects/'+project.id,'DELETE',undefined,other)).status,404);
    const ownerProjects=await request('/api/projects','GET',undefined,owner);
    assert(ownerProjects.body.includes('PRIVATE_PROJECT_MEMORY'));
    assert.match(ownerProjects.body,/Private project/);

    const libraryItem=await request('/api/library','PUT',{
      fileId:file.id,name:'Private reference',description:'Owner file',folder:'Research',tags:['private'],
    },owner);
    assert.equal(libraryItem.status,201);
    const library=JSON.parse(libraryItem.body);
    assert(library.id);
    const otherLibrary=await request('/api/library','GET',undefined,other);
    assert.equal(otherLibrary.status,200);
    assert.deepEqual(JSON.parse(otherLibrary.body).items,[]);
    assert(!otherLibrary.body.includes(privateFile));
    assert.equal((await request('/api/library/'+library.id,'DELETE',undefined,other)).status,404);
    assert.equal((await request('/api/library','PUT',{
      fileId:file.id,name:'Stolen reference',description:'',folder:'',tags:[],
    },other)).status,404);
    const ownerLibrary=await request('/api/library','GET',undefined,owner);
    assert(ownerLibrary.body.includes('Private reference'));
    assert(ownerLibrary.body.includes(privateFile));

    const privateChat={title:'Owner private chat',pinned:false,messages:[
      {role:'user',text:'PRIVATE_CHAT_BODY'},
      {role:'assistant',text:'PRIVATE_CHAT_REPLY'},
    ]};
    assert.equal((await request('/api/chats/owner-private-chat','PUT',privateChat,owner)).status,200);
    const otherChats=await request('/api/chats','GET',undefined,other);
    assert.equal(otherChats.status,200);
    assert(!otherChats.body.includes('owner-private-chat'));
    assert(!otherChats.body.includes('PRIVATE_CHAT_BODY'));
    assert.equal((await request('/api/chats/owner-private-chat','DELETE',undefined,other)).status,404);
    const ownerChats=await request('/api/chats','GET',undefined,owner);
    assert(ownerChats.body.includes('PRIVATE_CHAT_BODY'));
    assert(ownerChats.body.includes('PRIVATE_CHAT_REPLY'));
  }finally{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    runtime.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
