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
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-snapshot-restore-')),databasePath=path.join(root,'restored.db');
 try{
  const result=await backup.restoreIfMissing(databasePath,{snapshotId:uploaded.id});
  assert.equal(result.restored,true);assert.equal(result.id,uploaded.id);assert.equal(result.retention,'rolling');
  assert.deepEqual(fs.readFileSync(databasePath),input);
  assert.deepEqual(await backup.restoreIfMissing(databasePath,{snapshotId:uploaded.id}),{restored:false,reason:'database_exists'});
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('a caller-supplied snapshot ID cannot overwrite an existing recovery point',async()=>{
 const backup=new FirestoreSqliteBackup({projectId:'pongy-project',serviceAccount:{client_email:'test@example.iam.gserviceaccount.com',private_key:'unused',token_uri:'https://oauth2.googleapis.com/token'},encryptionKey:'fixture-encryption-key-'.repeat(3)});
 const id='sqliteBackup-1770000000000-abcdef123456',calls=[];
 backup.request=async(resource,{method='GET'}={})=>{calls.push({resource,method});return {fields:{id:{stringValue:id}}};};
 await assert.rejects(backup.upload(Buffer.from('SQLite fixture'),{snapshotId:id}),error=>error.code==='FIRESTORE_BACKUP_ID_CONFLICT');
 assert.deepEqual(calls,[{resource:'/pongySystem/'+id,method:'GET'}]);
});

test('new snapshots are read back and verified before retention prunes older recovery points',async()=>{
 const snapshotId='sqliteBackup-1770000000000-abcdef123456',input=Buffer.concat([Buffer.from('SQLite format 3\0'),Buffer.from('verified database')]);
 const makeBackup=()=>{
  const backup=new FirestoreSqliteBackup({projectId:'pongy-project',serviceAccount:{client_email:'test@example.iam.gserviceaccount.com',private_key:'unused',token_uri:'https://oauth2.googleapis.com/token'},encryptionKey:'fixture-encryption-key-'.repeat(3),now:()=>1770000000000});
  const events=[];let persisted=null;
  backup.request=async(resource,{method='GET',body}={})=>{
   events.push(method+' '+resource);
   if(method==='PATCH'&&resource==='/pongySystem/'+snapshotId){persisted={fields:body.fields};return {};}
   if(method==='GET'&&resource==='/pongySystem/'+snapshotId)return persisted;
   return {};
  };
  return {backup,events};
 };
 const success=makeBackup();let pruneCalls=0;
 success.backup.readManifest=async manifest=>{
  success.events.push('verify');
  assert.equal(manifest.id,snapshotId);
  return {bytes:input};
 };
 success.backup.prune=async()=>{success.events.push('prune');pruneCalls++;};
 const uploaded=await success.backup.upload(input,{snapshotId});
 assert.equal(uploaded.verified,true);
 assert.equal(pruneCalls,1);
 assert.ok(success.events.indexOf('verify')>=0);
 assert.ok(success.events.indexOf('prune')>success.events.indexOf('verify'));

 const failed=makeBackup();let failedPruneCalls=0;
 failed.backup.readManifest=async()=>{failed.events.push('verify');throw Object.assign(new Error('read-back verification failed'),{code:'FIRESTORE_BACKUP_VERIFY_FAILED'});};
 failed.backup.prune=async()=>{failedPruneCalls++;};
 await assert.rejects(failed.backup.upload(input,{snapshotId}),/read-back verification failed/);
 assert.equal(failedPruneCalls,0);
 assert.ok(failed.events.includes('DELETE /pongySystem/'+snapshotId));
 assert.ok(failed.events.includes('DELETE /pongySystem/'+snapshotId+'/parts/00000'));
});

test('manifest listing skips invalid timestamps and keeps legacy snapshots in the rolling tier',async()=>{
 const backup=new FirestoreSqliteBackup({projectId:'pongy-project',serviceAccount:{client_email:'test@example.iam.gserviceaccount.com',private_key:'unused',token_uri:'https://oauth2.googleapis.com/token'},encryptionKey:'fixture-encryption-key-'.repeat(3)});
 const manifest=(id,createdAt,retention)=>({fields:{format:{stringValue:'pongy-sqlite-backup-v1'},id:{stringValue:id},createdAt:{integerValue:String(createdAt)},...(retention?{retention:{stringValue:retention}}:{})}});
 backup.request=async()=>({documents:[
  manifest('sqliteBackup-1770000000000-abcdef123456',1770000000000),
  manifest('sqliteBackup-1770000000001-fedcba654321','not-a-timestamp','daily')
 ]});
 const snapshots=await backup.manifests();
 assert.deepEqual(snapshots.map(({id,createdAt,retention})=>({id,createdAt,retention})),[
  {id:'sqliteBackup-1770000000000-abcdef123456',createdAt:1770000000000,retention:'rolling'}
 ]);
});

test('retention keeps three rolling snapshots and seven daily recovery points',async()=>{
 const backup=new FirestoreSqliteBackup({projectId:'pongy-project',serviceAccount:{client_email:'test@example.iam.gserviceaccount.com',private_key:'unused',token_uri:'https://oauth2.googleapis.com/token'},encryptionKey:'fixture-encryption-key-'.repeat(3),keep:3,keepDaily:7});
 const manifests=[];
 for(let index=0;index<4;index++)manifests.push({id:'sqliteBackup-'+String(1770000000000-index).padEnd(13,'0')+'-'+String(index+1).repeat(12),createdAt:1770000000000-index,retention:'rolling',parts:1});
 for(let index=0;index<8;index++)manifests.push({id:'sqliteBackup-'+String(1771000000000-index).padEnd(13,'0')+'-'+String(index+1).repeat(12),createdAt:1771000000000-index,retention:'daily',parts:1});
 backup.manifests=async()=>manifests;
 const deleted=[];
 backup.request=async(resource,{method}={})=>{if(method==='DELETE')deleted.push(resource);return {};};
 await backup.prune();
 const deletedManifests=deleted.filter(resource=>!resource.includes('/parts/'));
 assert.deepEqual(deletedManifests.sort(),[manifests[3].id,manifests[11].id].map(id=>'/pongySystem/'+id).sort());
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
 backup.downloadSnapshot=async id=>{downloads++;return {...verified,id};};
 backup.manifests=async()=>[{id:'sqliteBackup-1770000000000-abcdef123456',createdAt:Date.now(),retention:'daily'}];
 let resolveSuccess,rejectError;
 const completed=new Promise((resolve,reject)=>{resolveSuccess=resolve;rejectError=reject;});
 backup.start({}, {intervalMs:3600000,onSuccess:resolveSuccess,onError:rejectError});
 try{
  const result=await completed;
  assert.equal(downloads,1);
  assert.deepEqual(result,{...uploaded,verified:true});
 }finally{backup.stop();}
});

test('scheduler creates and verifies one daily recovery point alongside five-minute backups',async()=>{
 const now=1770000000000,backup=new FirestoreSqliteBackup({projectId:'pongy-project',serviceAccount:{client_email:'test@example.iam.gserviceaccount.com',private_key:'unused',token_uri:'https://oauth2.googleapis.com/token'},encryptionKey:'fixture-encryption-key-'.repeat(3),now:()=>now});
 const retentions=[],manifests=[],successes=[];
 backup.backupDatabase=async(_db,{retention='rolling'}={})=>{
  retentions.push(retention);
  const id='sqliteBackup-'+String(now+retentions.length).padEnd(13,'0')+'-'+String(retentions.length).repeat(12);
  const result={id,bytes:1024,parts:1,sha256:'a'.repeat(64),retention};
  if(retention==='daily')manifests.unshift({format:'pongy-sqlite-backup-v1',id,createdAt:now,retention,bytes:1024,parts:1});
  return result;
 };
 backup.manifests=async()=>manifests;
 backup.downloadSnapshot=async id=>({id,bytes:Buffer.alloc(1024)});
 let resolveSuccess,rejectError;
 const completed=new Promise((resolve,reject)=>{resolveSuccess=resolve;rejectError=reject;});
 backup.start({}, {intervalMs:3600000,onSuccess:result=>{successes.push(result);if(successes.length===2)resolveSuccess();},onError:rejectError});
 try{
  await completed;
  assert.deepEqual(retentions,['rolling','daily']);
  assert.equal(successes[0].verified,true);
  assert.equal(successes[1].retention,'daily');
  assert.equal(successes[1].verified,true);
 }finally{backup.stop();}
});

test('periodic backup reports verification failure instead of claiming an unverified upload',async()=>{
 const backup=new FirestoreSqliteBackup({projectId:'pongy-project',serviceAccount:{client_email:'test@example.iam.gserviceaccount.com',private_key:'unused',token_uri:'https://oauth2.googleapis.com/token'},encryptionKey:'fixture-encryption-key-'.repeat(3)});
 backup.backupDatabase=async()=>({id:'sqliteBackup-1770000000000-abcdef123456',bytes:4096,parts:1,retention:'rolling'});
 backup.downloadSnapshot=async()=>({id:'sqliteBackup-1770000000001-abcdef123456',bytes:Buffer.from('SQLite format 3\0fixture')});
 let resolveError;
 const failed=new Promise(resolve=>{resolveError=resolve;});
 backup.start({}, {intervalMs:3600000,onError:resolveError,onSuccess:()=>assert.fail('Unverified snapshot must not be reported as successful')});
 try{
  const error=await failed;
  assert.equal(error.code,'FIRESTORE_BACKUP_VERIFY_FAILED');
  assert.equal(error.stage,'snapshot_verify');
 }finally{backup.stop();}
});

test('isolated SQLite backup and restore drill opens a real database and verifies its records',async()=>{
 const {default:Database}=await import('better-sqlite3');
 const {privateKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-sqlite-drill-'));
 const sourcePath=path.join(root,'source.sqlite'),restorePath=path.join(root,'restored.sqlite'),documents=new Map();
 let sourceDb;
 const fetchImpl=async(url,options={})=>{
  if(String(url)==='https://oauth2.googleapis.com/token')return Response.json({access_token:'fixture-drill-token',expires_in:3600});
  const base='/v1/projects/pongy-project/databases/(default)/documents';
  const resource=new URL(url).pathname.replace(base,'');
  if(options.method==='PATCH'){
   documents.set(resource,JSON.parse(options.body));
   return Response.json({name:resource});
  }
  if(options.method==='GET'){
   if(resource==='/pongySystem'){
    const rows=[...documents.entries()]
     .filter(([key,value])=>key.startsWith('/pongySystem/sqliteBackup-')&&!key.includes('/parts/')&&value.fields?.format?.stringValue==='pongy-sqlite-backup-v1')
     .map(([name,value])=>({name,fields:value.fields}));
    return Response.json({documents:rows});
   }
   const document=documents.get(resource);
   return document?Response.json({name:resource,fields:document.fields}):new Response('',{status:404});
  }
  if(options.method==='DELETE'){
   documents.delete(resource);
   return Response.json({});
  }
  throw new Error('Unexpected mocked Firestore request: '+options.method+' '+resource);
 };
 const backup=new FirestoreSqliteBackup({
  projectId:'pongy-project',
  serviceAccount:{
   client_email:'isolated-drill@example.iam.gserviceaccount.com',
   private_key:privateKey.export({type:'pkcs8',format:'pem'}),
   token_uri:'https://oauth2.googleapis.com/token'
  },
  encryptionKey:'isolated-firestore-drill-key-'.repeat(3),
  fetchImpl,
  now:()=>1770000000000
 });
 try{
  sourceDb=new Database(sourcePath);
  sourceDb.exec('CREATE TABLE drill_records(id INTEGER PRIMARY KEY, label TEXT NOT NULL, score INTEGER NOT NULL)');
  sourceDb.prepare('INSERT INTO drill_records(label,score) VALUES(?,?)').run('synthetic-checkpoint',314);
  sourceDb.prepare('INSERT INTO drill_records(label,score) VALUES(?,?)').run('second-row',159);
  sourceDb.pragma('journal_mode = WAL');
  const snapshot=await backup.backupDatabase(sourceDb,{retention:'rolling'});
  assert.equal(snapshot.verified,true);
  assert.ok(snapshot.bytes>0);
  assert.ok(snapshot.parts>=1);
  sourceDb.close();sourceDb=null;

  const restored=await backup.restoreIfMissing(restorePath,{snapshotId:snapshot.id});
  assert.equal(restored.restored,true);
  assert.equal(restored.id,snapshot.id);
  assert.equal(restored.bytes,snapshot.bytes);
  const restoredDb=new Database(restorePath,{readonly:true,fileMustExist:true});
  try{
   assert.equal(restoredDb.pragma('integrity_check',{simple:true}),'ok');
   assert.deepEqual(restoredDb.prepare('SELECT label,score FROM drill_records ORDER BY id').all(),[
    {label:'synthetic-checkpoint',score:314},
    {label:'second-row',score:159}
   ]);
  }finally{restoredDb.close();}
  const secondRestore=await backup.restoreIfMissing(restorePath,{snapshotId:snapshot.id});
  assert.deepEqual(secondRestore,{restored:false,reason:'database_exists'});
 }finally{
  sourceDb?.close();
  fs.rmSync(root,{recursive:true,force:true});
 }
});
