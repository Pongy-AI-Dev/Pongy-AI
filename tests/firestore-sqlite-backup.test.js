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
 const docs=new Map(),fetchImpl=async(url,options={})=>{
  if(String(url)==='https://oauth2.googleapis.com/token')return Response.json({access_token:'fixture-token',expires_in:3600});
  const path=new URL(url).pathname.replace('/v1/projects/pongy-project/databases/(default)/documents','');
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
 assert.equal(uploaded.bytes,input.length);
 assert.ok(uploaded.parts>1);
 const restored=await backup.downloadLatest();
 assert.equal(restored.id,uploaded.id);
 assert.deepEqual(restored.bytes,input);
 const stored=[...docs.values()].find(doc=>doc.fields?.payload?.stringValue);
 assert.ok(stored);
 assert.notEqual(stored.fields.payload.stringValue,input.toString('base64').slice(0,480000));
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
  assert.throws(()=>loadConfig({...valid,HISTORY_ENCRYPTION_KEY:''},root),/HISTORY_ENCRYPTION_KEY/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
