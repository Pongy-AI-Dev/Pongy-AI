import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import http from 'node:http';
import {loadConfig} from '../lib/config.js';import {createApp} from '../server.js';import {googleFailureCode,publicErrorCode} from '../lib/auth-errors.js';import {CloudStore} from '../lib/store.js';import {FirebaseAuth} from '../lib/firebase.js';
function folder(){return fs.mkdtempSync(path.join(os.tmpdir(),'pongy-auth-stability-'))}
function rawRequest(server,url,headers={}){return new Promise((resolve,reject)=>{const request=http.request({hostname:'127.0.0.1',port:server.address().port,path:url,headers},response=>{response.resume();response.on('end',()=>resolve(response));});request.on('error',reject);request.end();});}
test('Render trusts its HTTPS proxy without weakening local proxy defaults',()=>{const dir=folder();try{assert.equal(loadConfig({DATA_DIR:dir},dir).trustProxy,false);assert.equal(loadConfig({DATA_DIR:dir,RENDER:'true'},dir).trustProxy,1);assert.equal(loadConfig({DATA_DIR:dir,RENDER:'true',TRUST_PROXY:'2'},dir).trustProxy,2)}finally{fs.rmSync(dir,{recursive:true,force:true})}});
test('Google OAuth canonicalizes the callback host and verifies the state cookie on that host',async()=>{const dir=folder(),config=loadConfig({DATA_DIR:dir,RENDER:'true',NODE_ENV:'production',FRONTEND_URL:'https://fixture.example',PONGY_DEVELOPER_EMAILS:'admin@example.test',GOOGLE_CLIENT_ID:'fixture-id',GOOGLE_CLIENT_SECRET:'fixture-secret',JWT_SECRET:'fixture-jwt-'.repeat(4),SESSION_SECRET:'fixture-session-'.repeat(4)},dir),runtime=createApp({config});const server=await new Promise(r=>{const s=runtime.app.listen(0,'127.0.0.1',()=>r(s))});try{const wrongHost=await rawRequest(server,'/auth/google');assert.equal(wrongHost.statusCode,302);assert.equal(wrongHost.headers.location,'https://fixture.example/auth/google');assert.equal(wrongHost.headers['set-cookie'],undefined);const start=await rawRequest(server,'/auth/google',{Host:'fixture.example','X-Forwarded-Proto':'https'});assert.equal(start.statusCode,302);const cookie=start.headers['set-cookie']?.[0];assert.match(cookie,/pongy_google_state=/);assert.match(cookie,/HttpOnly/);assert.match(cookie,/Secure/);assert.match(cookie,/SameSite=Lax/);assert(cookie.includes('Path=/auth/google'));const authorize=new URL(start.headers.location);assert(authorize.searchParams.get('state'));assert.equal(authorize.searchParams.get('redirect_uri'),'https://fixture.example/auth/google/callback');const failed=await rawRequest(server,'/auth/google/callback?code=fixture&state=incorrect',{Host:'fixture.example','X-Forwarded-Proto':'https',Cookie:cookie.split(';')[0]});assert.equal(failed.statusCode,302);assert.equal(new URL(failed.headers.location).searchParams.get('google_error'),'GOOGLE_STATE_INVALID');assert(!failed.headers['set-cookie']?.some(value=>value.startsWith('pongy_session=')));}finally{await new Promise(r=>server.close(r));runtime.close();fs.rmSync(dir,{recursive:true,force:true})}});
test('OAuth diagnostics expose safe categories, never raw provider errors',()=>{assert.equal(googleFailureCode({message:'token=secret'}),'GOOGLE_LOGIN_FAILED');assert.equal(googleFailureCode({name:'TokenError',message:'client_secret=secret'}),'GOOGLE_PROVIDER_ERROR');assert.equal(googleFailureCode({code:'FIRESTORE_PERMISSION_DENIED'}),'FIRESTORE_PERMISSION_DENIED');assert.equal(publicErrorCode('SQLITE_CONSTRAINT_UNIQUE'),false);assert(publicErrorCode('INVALID_CREDENTIALS'));assert(publicErrorCode('FIRESTORE_PERMISSION_DENIED'))});
test('Firestore distinguishes denied access from missing database',async()=>{for(const [status,code]of [[403,'FIRESTORE_PERMISSION_DENIED'],[404,'FIRESTORE_NOT_CONFIGURED']]){const store=new CloudStore({firestoreEnabled:true,firebaseProject:'fixture',jwtSecret:'fixture-history-encryption-key-'.repeat(2)},async()=>Response.json({error:'raw-private-error'},{status}));await assert.rejects(store.set('uid','fixture-token','preferences','main',{}),e=>e.code===code&&!e.message.includes('raw-private-error'))}});
test('Firebase provider configuration errors retain a safe diagnostic code',async()=>{const fb=new FirebaseAuth({firebaseKey:'fixture-key',firebaseProject:'fixture',jwtSecret:'fixture-secret'},async()=>Response.json({error:{message:'CONFIGURATION_NOT_FOUND'}},{status:400}));await assert.rejects(fb.signIn('fixture@example.test','fixture-password'),e=>e.code==='FIREBASE_CONFIGURATION')});


test('verified Firebase sessions remain usable during a Firestore outage and logout revokes them locally',async()=>{
 const {default:jwt}=await import('jsonwebtoken');
 const {FirebaseAuth}=await import('../lib/firebase.js');
 const dir=folder(),env={DATA_DIR:dir,FIREBASE_API_KEY:'fixture-key',FIREBASE_PROJECT_ID:'fixture-project',FIREBASE_FIRESTORE_ENABLED:'true',JWT_SECRET:'fixture-jwt-'.repeat(4),SESSION_SECRET:'fixture-session-'.repeat(4)};
 const config=loadConfig(env,dir);
 let firestoreStatus=503;
 const fetchImpl=async(url)=>{
  if(String(url).includes('securetoken.googleapis.com'))return Response.json({id_token:'eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.'+Buffer.from(JSON.stringify({aud:'fixture-project',iss:'https://securetoken.google.com/fixture-project',sub:'firebase-user-1'})).toString('base64url')+'.fixture-signature',refresh_token:'verified-refresh-token',expires_in:'3600',user_id:'firebase-user-1'});
  if(String(url).includes('identitytoolkit.googleapis.com/v1/accounts:lookup'))return Response.json({users:[{localId:'firebase-user-1',email:'fixture@example.test',emailVerified:true,createdAt:'1700000000000'}]});
  if(String(url).includes('firestore.googleapis.com'))return Response.json({error:{message:'unavailable'}},{status:firestoreStatus});
  throw Error('Unexpected fixture request '+url);
 };
 const runtime=createApp({config,fetchImpl});
 try{
  const user=runtime.db.prepare('INSERT INTO users(email,email_verified,firebase_uid) VALUES(?,1,?)').run('fixture@example.test','firebase-user-1');
  const userId=Number(user.lastInsertRowid),firebase=new FirebaseAuth(config,fetchImpl);
  const token=jwt.sign({id:userId,v:0,fuid:'firebase-user-1',fr:firebase.seal('verified-refresh-token','firebase-user-1'),sid:'cloud-session-1',email:'fixture@example.test'},config.jwtSecret,{algorithm:'HS256',issuer:'pongy-server',audience:'pongy-web',expiresIn:'30d'});
  const server=await new Promise(resolve=>{const s=runtime.app.listen(0,'127.0.0.1',()=>resolve(s));});
  try{
   const base='http://127.0.0.1:'+server.address().port,cookie='pongy_session='+token;
   const profile=await fetch(base+'/api/me',{headers:{Cookie:cookie}});
   assert.equal(profile.status,200,'A verified, signed session should survive only a transient Firestore outage');
   firestoreStatus=403;
   const denied=await fetch(base+'/api/me',{headers:{Cookie:cookie}});
   assert.notEqual(denied.status,200,'Firestore permission errors must never be bypassed');
   firestoreStatus=503;
   const logout=await fetch(base+'/api/logout',{method:'POST',headers:{Cookie:cookie,Origin:base}});
   assert.equal(logout.status,200,'Local logout must complete even if cloud session deletion is unavailable');
   const stale=await fetch(base+'/api/me',{headers:{Cookie:cookie}});
   assert.equal(stale.status,401,'The local token version must revoke the cookie after logout');
  }finally{await new Promise(resolve=>server.close(resolve));}
 }finally{runtime.close();fs.rmSync(dir,{recursive:true,force:true});}
});
