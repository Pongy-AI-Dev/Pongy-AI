import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {loadConfig} from '../lib/config.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {openSqliteSnapshot,sealSqliteSnapshot,FirestoreSqliteBackup} from '../lib/firestore-sqlite-backup.js';

test('encrypted SQLite snapshots round-trip and reject tampering',()=>{
 const key='pongy-backup-test-key-'.repeat(3),input=Buffer.from('SQLite fixture database bytes');
 const sealed=sealSqliteSnapshot(input,key);
 assert.deepEqual(openSqliteSnapshot(sealed,key),input);
 const changed={...sealed,tag:Buffer.alloc(16).toString('base64url')};
 assert.throws(()=>openSqliteSnapshot(changed,key));
 assert.throws(()=>openSqliteSnapshot(sealed,key+'wrong'));
});

test('backup requires a valid service account and strong encryption key',()=>{
 assert.throws(()=>new FirestoreSqliteBackup({projectId:'pongy-project',serviceAccount:{},encryptionKey:'x'.repeat(32)}),/service-account/);
 assert.throws(()=>new FirestoreSqliteBackup({projectId:'pongy-project',serviceAccount:{client_email:'x',private_key:'x',token_uri:'https://oauth2.googleapis.com/token'},encryptionKey:'short'}),/at least 32/);
 assert.throws(()=>new FirestoreSqliteBackup({projectId:'pongy-project',serviceAccount:{client_email:'x',private_key:'x',token_uri:'http://oauth2.googleapis.com/token'},encryptionKey:'x'.repeat(32)}),/token_uri/);
});

test('backup rejects empty, oversized and invalid snapshot payloads',async()=>{
 const backup=new FirestoreSqliteBackup({projectId:'pongy-project',serviceAccount:{client_email:'test@example.iam.gserviceaccount.com',private_key:'unused',token_uri:'https://oauth2.googleapis.com/token'},encryptionKey:'x'.repeat(32)});
 await assert.rejects(backup.upload(Buffer.alloc(0)),/non-empty/);
 await assert.rejects(backup.upload(Buffer.alloc(100*1024*1024+1)),/100 MiB/);
 await assert.rejects(backup.upload(Buffer.from('x'),{snapshotId:'../unsafe'}),/Invalid snapshot ID/);
});

test('backup validates snapshot ID and encrypts bytes before Firestore upload',async()=>{
 const {privateKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
 const docs=new Map();let transientFailures=0;const fetchImpl=async(url,options={})=>{
  if(String(url)==='https://oauth2.googleapis.com/token')return Response.json({access_token:'fixture-token',expires_in:3600});
  const path=new URL(url).pathname.replace('/v1/projects/pongy-project/databases/(default)/documents','');
  if(options.method==='PATCH'&&path.endsWith('/parts/00000')&&transientFailures===0){transientFailures++;return new Response('',{status:503,headers:{'retry-after':'0'}});}
  if(options.method==='PATCH'){docs.set(path,JSON.parse(options.body));return Response.json({name:path});}
  if(options.method==='GET'){
   if(path==='/pongySystem')return Response.json({documents:[...docs.entries()].filter(([key])=>/^\/pongySystem\/sqliteBackup-/.test(key)&&!key.includes('/parts/')).map(([name,value])=>({name,fields:value.fields}))});
   const value=docs.get(path);return value?Response.json({name:path,fields:value.fields}):new Response('',{status:404});
  }
  if(options.method==='DELETE'){docs.delete(path);return Response.json({});}
  throw new Error('Unexpected request '+options.method+' '+path);
 };
 const backup=new FirestoreSqliteBackup({projectId:'pongy-project',serviceAccount:{client_email:'test@example.iam.gserviceaccount.com',private_key:privateKey.export({type:'pkcs8',format:'pem'}),token_uri:'https://oauth2.googleapis.com/token'},encryptionKey:'fixture-encryption-key-'.repeat(3),fetchImpl,now:()=>1770000000000});
 const input=Buffer.concat([Buffer.from('SQLite format 3\0'),Buffer.alloc(16),Buffer.from('database fixture '.repeat(50000))]);
 const uploaded=await backup.upload(input);
 assert.equal(transientFailures,1);
 assert.equal(uploaded.bytes,input.length);
 assert.ok(uploaded.parts>1);
 const restored=await backup.downloadLatest();
 assert.equal(restored.id,uploaded.id);
 assert.deepEqual(restored.bytes,input);
 const stored=[...docs.values()].find(doc=>doc.fields?.payload?.stringValue);
 assert.ok(stored);
 assert.notEqual(stored.fields.payload.stringValue,input.toString('base64').slice(0,480000));
});

test('Firestore backup retries transient OAuth token failures before accessing Firestore',async()=>{
 const {privateKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048});let tokenAttempts=0,firestoreRequests=0;
 const backup=new FirestoreSqliteBackup({projectId:'pongy-project',serviceAccount:{client_email:'test@example.iam.gserviceaccount.com',private_key:privateKey.export({type:'pkcs8',format:'pem'}),token_uri:'https://oauth2.googleapis.com/token'},encryptionKey:'fixture-encryption-key-'.repeat(3),fetchImpl:async(url)=>{
  if(String(url)==='https://oauth2.googleapis.com/token'){tokenAttempts++;if(tokenAttempts===1)return new Response('',{status:503,headers:{'retry-after':'0'}});return Response.json({access_token:'fixture-token',expires_in:3600});}
  firestoreRequests++;return Response.json({name:'/pongySystem/probe'});
 }});
 await backup.request('/pongySystem/probe');
 assert.equal(tokenAttempts,2);
 assert.equal(firestoreRequests,1);
});

test('Firestore backup retries transient upstream failures and exposes safe status diagnostics',async()=>{
 const {privateKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048});let requests=0;
 const backup=new FirestoreSqliteBackup({projectId:'pongy-project',serviceAccount:{client_email:'test@example.iam.gserviceaccount.com',private_key:privateKey.export({type:'pkcs8',format:'pem'}),token_uri:'https://oauth2.googleapis.com/token'},encryptionKey:'fixture-encryption-key-'.repeat(3),fetchImpl:async(url)=>{
  if(String(url)==='https://oauth2.googleapis.com/token')return Response.json({access_token:'fixture-token',expires_in:3600});
  requests++;return new Response('',{status:403});
 }});
 await assert.rejects(backup.request('/pongySystem/probe'),error=>error.code==='FIRESTORE_BACKUP_PERMISSION_DENIED'&&error.httpStatus===403&&error.stage==='firestore_request');
 assert.equal(requests,1);
});

test('Firestore backup configuration fails closed when credentials or stable keys are missing',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-firestore-config-'));
 try{
  assert.throws(()=>loadConfig({FIRESTORE_SQLITE_BACKUP_ENABLED:'true',FIREBASE_API_KEY:'test-firebase-api-key'},root),/FIREBASE_PROJECT_ID/);
  const serviceAccount=JSON.stringify({client_email:'backup@example.iam.gserviceaccount.com',private_key:'test-private-key',token_uri:'https://oauth2.googleapis.com/token'});
  const valid={FIRESTORE_SQLITE_BACKUP_ENABLED:'true',FIREBASE_API_KEY:'test-firebase-api-key',FIREBASE_PROJECT_ID:'pongy-project',FIRESTORE_BACKUP_SERVICE_ACCOUNT_JSON:serviceAccount,FIRESTORE_BACKUP_ENCRYPTION_KEY:'backup-encryption-key-'.repeat(2),JWT_SECRET:'jwt-secret-for-backup-test-'.repeat(2),SESSION_SECRET:'session-secret-for-backup-test-'.repeat(2),HISTORY_ENCRYPTION_KEY:'history-key-for-backup-test-'.repeat(2),FRONTEND_URL:'https://pongy-ai.devs.surf'};
  const config=loadConfig(valid,root);
  assert.equal(config.firestoreSqliteBackupEnabled,true);
  assert.equal(config.firestoreBackupIntervalMs,300000);
  assert.equal(config.historyEncryptionKeyExplicit,true);
  const generatedKeyConfig=loadConfig({...valid,HISTORY_ENCRYPTION_KEY:''},root);
  assert.equal(generatedKeyConfig.historyEncryptionKeyExplicit,false);
  assert.ok(generatedKeyConfig.historyEncryptionKey.length>=32);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});


test('restore refuses to start when an existing SQLite file is empty',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-empty-db-')),databasePath=path.join(root,'pongy.db');
 try{
  fs.writeFileSync(databasePath,Buffer.alloc(0));
  const backup=new FirestoreSqliteBackup({projectId:'pongy-project',serviceAccount:{client_email:'test@example.iam.gserviceaccount.com',private_key:'unused',token_uri:'https://oauth2.googleapis.com/token'},encryptionKey:'fixture-encryption-key-'.repeat(3)});
  await assert.rejects(backup.restoreIfMissing(databasePath),error=>error.code==='FIRESTORE_BACKUP_EMPTY_DATABASE');
  assert.equal(fs.statSync(databasePath).size,0);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('persistent history key is encrypted in Firestore and reused across instances',async()=>{
 const {privateKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048}),docs=new Map();
 const fetchImpl=async(url,options={})=>{
  if(String(url)==='https://oauth2.googleapis.com/token')return Response.json({access_token:'fixture-token',expires_in:3600});
  const parsed=new URL(url),base='/v1/projects/pongy-project/databases/(default)/documents',pathname=parsed.pathname.replace(base,'');
  if(options.method==='POST'&&pathname==='/pongySystem'){
   const id=parsed.searchParams.get('documentId'),key='/pongySystem/'+id;
   if(docs.has(key))return new Response('',{status:409});
   docs.set(key,JSON.parse(options.body));return Response.json({name:key});
  }
  if(options.method==='GET'){
   const value=docs.get(pathname);return value?Response.json({name:pathname,fields:value.fields}):new Response('',{status:404});
  }
  throw new Error('Unexpected request '+options.method+' '+pathname);
 };
 const options={projectId:'pongy-project',serviceAccount:{client_email:'test@example.iam.gserviceaccount.com',private_key:privateKey.export({type:'pkcs8',format:'pem'}),token_uri:'https://oauth2.googleapis.com/token'},encryptionKey:'fixture-wrapping-key-'.repeat(3),fetchImpl};
 const first=new FirestoreSqliteBackup(options),original='generated-history-key-'.repeat(3);
 const created=await first.loadOrCreateHistoryEncryptionKey(original);
 assert.equal(created.created,true);assert.equal(created.key,original);
 const stored=docs.get('/pongySystem/pongyHistoryEncryptionKey');
 assert.ok(stored.fields.ciphertext.stringValue);assert.notEqual(stored.fields.ciphertext.stringValue,Buffer.from(original).toString('base64'));
 const second=new FirestoreSqliteBackup(options),reused=await second.loadOrCreateHistoryEncryptionKey('different-local-generated-key-'.repeat(2));
 assert.equal(reused.created,false);assert.equal(reused.key,original);
 await assert.rejects(second.loadOrCreateHistoryEncryptionKey('different-explicit-history-key-'.repeat(2),{explicit:true}),/does not match/);
 await assert.rejects(new FirestoreSqliteBackup({...options,encryptionKey:'wrong-wrapping-key-'.repeat(3)}).loadOrCreateHistoryEncryptionKey(original),/cannot be decrypted/);
});

test('periodic backup logs success only after the uploaded snapshot decrypts and verifies',async()=>{
 const backup=new FirestoreSqliteBackup({projectId:'pongy-project',serviceAccount:{client_email:'test@example.iam.gserviceaccount.com',private_key:'unused',token_uri:'https://oauth2.googleapis.com/token'},encryptionKey:'fixture-encryption-key-'.repeat(3)});
 const uploaded={id:'sqliteBackup-1770000000000-abcdef123456',bytes:4096,parts:1},verified={id:uploaded.id,bytes:Buffer.from('SQLite format 3\0fixture')};
 let downloads=0;
 backup.backupDatabase=async()=>uploaded;
 backup.downloadLatest=async()=>{downloads++;return verified;};
 let resolveSuccess,rejectError;
 const completed=new Promise((resolve,reject)=>{resolveSuccess=resolve;rejectError=reject;});
 backup.start({}, {intervalMs:3600000,onSuccess:resolveSuccess,onError:rejectError});
 try{
  const result=await completed;
  assert.equal(downloads,1);
  assert.deepEqual(result,{...uploaded,verified:true});
 }finally{backup.stop();}
});

test('periodic backup reports verification failure instead of claiming an unverified upload',async()=>{
 const backup=new FirestoreSqliteBackup({projectId:'pongy-project',serviceAccount:{client_email:'test@example.iam.gserviceaccount.com',private_key:'unused',token_uri:'https://oauth2.googleapis.com/token'},encryptionKey:'fixture-encryption-key-'.repeat(3)});
 backup.backupDatabase=async()=>({id:'sqliteBackup-1770000000000-abcdef123456',bytes:4096,parts:1});
 backup.downloadLatest=async()=>({id:'sqliteBackup-1770000000001-abcdef123456',bytes:Buffer.from('SQLite format 3\0fixture')});
 let resolveError;
 const failed=new Promise(resolve=>{resolveError=resolve;});
 backup.start({}, {intervalMs:3600000,onError:resolveError,onSuccess:()=>assert.fail('Unverified snapshot must not be reported as successful')});
 try{
  const error=await failed;
  assert.equal(error.code,'FIRESTORE_BACKUP_VERIFY_FAILED');
  assert.equal(error.stage,'snapshot_verify');
 }finally{backup.stop();}
});