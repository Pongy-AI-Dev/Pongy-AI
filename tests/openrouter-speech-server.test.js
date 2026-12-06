import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import {createApp} from '../server.js';
import {loadConfig} from '../lib/config.js';

test('authenticated speech routes proxy Fish Audio through the server without exposing the OpenRouter key',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-openrouter-speech-')),calls=[],key='fixture-openrouter-secret-key-'.padEnd(48,'x');
 const config=loadConfig({DATA_DIR:dir,OPENROUTER_API_KEY:key,JWT_SECRET:'fixture-openrouter-jwt-'.repeat(3),SESSION_SECRET:'fixture-openrouter-session-'.repeat(3)},process.cwd());
 const runtime=createApp({config,fetchImpl:async(url,options)=>{calls.push({url,options,body:options?.body?JSON.parse(options.body):null});if(url.endsWith('/audio/speech'))return new Response(Buffer.alloc(512,5),{status:200,headers:{'content-type':'audio/mpeg'}});if(url.endsWith('/audio/transcriptions'))return Response.json({text:'Проверка голосового ввода',usage:{seconds:2,cost:0}});throw Error('Unexpected upstream request');}});
 runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)').run('speech-test@example.test',bcrypt.hashSync('fixture-password',4));
 const server=await new Promise(resolve=>{const s=runtime.app.listen(0,'127.0.0.1',()=>resolve(s));}),base='http://127.0.0.1:'+server.address().port;
 try{
  const configResponse=await fetch(base+'/api/config'),publicConfig=await configResponse.json();assert.equal(publicConfig.neuralSpeechConfigured,true);assert.equal(publicConfig.openrouterSpeechConfigured,true);assert.equal(publicConfig.piperSpeechConfigured,false);assert(!JSON.stringify(publicConfig).includes(key));
  const login=await fetch(base+'/api/login',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({email:'speech-test@example.test',password:'fixture-password'})});assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0],headers={Cookie:cookie,Origin:base,'Content-Type':'application/json'};
  const speech=await fetch(base+'/api/speech',{method:'POST',headers,body:JSON.stringify({text:'Привет, Pongy',provider:'fish-audio'})});assert.equal(speech.status,200);assert.equal(speech.headers.get('content-type'),'audio/mpeg');assert.equal(speech.headers.get('x-pongy-voice-model'),'fish-audio/s3-pro:free');assert.equal((await speech.arrayBuffer()).byteLength,512);
  const transcribed=await fetch(base+'/api/speech/transcribe',{method:'POST',headers,body:JSON.stringify({audioBase64:Buffer.alloc(512,3).toString('base64'),format:'wav',language:'ru'})});assert.equal(transcribed.status,200);const transcript=await transcribed.json();assert.equal(transcript.text,'Проверка голосового ввода');assert.equal(transcript.usage.cost,0);
  assert.equal(calls.length,2);assert(calls.every(call=>call.options.headers.Authorization==='Bearer '+key));assert.equal(calls[0].body.model,'fish-audio/s3-pro:free');assert.equal(calls[1].body.model,'fish-audio/transcribe-2-pro:free');
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));runtime.close();fs.rmSync(dir,{recursive:true,force:true});}
});
