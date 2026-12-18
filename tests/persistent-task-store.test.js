import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { FirestorePersistentTaskStore } from '../lib/persistent-task-store.js';
import { createPersistentTask, transitionPersistentTask } from '../lib/persistent-task-state.js';

const OWNER='firebase:uid_123456789';
const OTHER='firebase:uid_987654321';
const NOW=1_800_000_000_000;
const ENCRYPTION_KEY='persistent-task-encryption-key-for-tests-0123456789';
const OWNER_HASH_KEY='persistent-task-owner-hash-key-for-tests-9876543210';
const keyPair=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
const serviceAccount={client_email:'persistent-test@pongy-test.iam.gserviceaccount.com',private_key:keyPair.privateKey.export({type:'pkcs8',format:'pem'}),token_uri:'https://oauth2.googleapis.com/token'};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});

function fixture({failGet=0}={}){
 const docs=new Map();let sequence=0,tokenCalls=0,failGets=failGet,mutateBeforePatch=false;
 const fetchImpl=async(input,init={})=>{
  const url=new URL(String(input));
  if(url.hostname==='oauth2.googleapis.com'){
   tokenCalls++;
   const form=new URLSearchParams(init.body);
   assert.equal(form.get('grant_type'),'urn:ietf:params:oauth:grant-type:jwt-bearer');
   const tokenParts=String(form.get('assertion')||'').split('.');assert.equal(tokenParts.length,3);
   const claims=JSON.parse(Buffer.from(tokenParts[1],'base64url').toString('utf8'));
   assert.equal(claims.iss,serviceAccount.client_email);assert.equal(claims.aud,serviceAccount.token_uri);
   assert.equal(claims.scope,'https://www.googleapis.com/auth/datastore');
   assert.equal(crypto.verify('RSA-SHA256',Buffer.from(tokenParts[0]+'.'+tokenParts[1]),keyPair.publicKey,Buffer.from(tokenParts[2],'base64url')),true);
   return json({access_token:'fixture-access-token',expires_in:3600});
  }
  assert.equal(url.hostname,'firestore.googleapis.com');
  assert.equal(init.headers.authorization,'Bearer fixture-access-token');
  assert.equal(init.redirect,'error');
  const root='/v1/projects/pongy-test/databases/(default)/documents';
  assert.ok(url.pathname.startsWith(root));
  const path=url.pathname.slice(root.length);
  if(init.method==='POST'&&path==='/pongyPersistentTasksV1'){
   const id=url.searchParams.get('documentId');assert.ok(id);
   if(docs.has(id))return json({error:{status:'ALREADY_EXISTS'}},409);
   const body=JSON.parse(init.body),doc={name:'fixture/'+id,fields:body.fields,createTime:new Date(NOW).toISOString(),updateTime:new Date(NOW+ ++sequence).toISOString()};docs.set(id,doc);return json(doc);
  }
  if(init.method==='GET'&&path==='/pongyPersistentTasksV1'){
   const sorted=[...docs.values()].sort((a,b)=>a.fields.updatedAt.integerValue.localeCompare(b.fields.updatedAt.integerValue));
   const pageSize=Number(url.searchParams.get('pageSize'))||100,offset=Number(url.searchParams.get('pageToken'))||0,slice=sorted.slice(offset,offset+pageSize);
   return json({documents:slice,...(offset+pageSize<sorted.length?{nextPageToken:String(offset+pageSize)}:{})});
  }
  const match=path.match(/^\/pongyPersistentTasksV1\/([0-9a-f-]+)$/i);assert.ok(match,'unexpected Firestore path '+path);const id=match[1],doc=docs.get(id);
  if(init.method==='GET'){
   if(failGets>0){failGets--;return json({error:{status:'UNAVAILABLE'}},503);}
   return doc?json(doc):json({error:{status:'NOT_FOUND'}},404);
  }
  if(init.method==='PATCH'){
   if(!doc)return json({error:{status:'NOT_FOUND'}},404);
   if(mutateBeforePatch){mutateBeforePatch=false;doc.updateTime=new Date(NOW+ ++sequence).toISOString();}
   const precondition=url.searchParams.get('currentDocument.updateTime');
   if(precondition!==doc.updateTime)return json({error:{status:'FAILED_PRECONDITION'}},400);
   const body=JSON.parse(init.body);assert.ok(body.fields);assert.equal(body.currentDocument,undefined);
   doc.fields=body.fields;doc.updateTime=new Date(NOW+ ++sequence).toISOString();return json(doc);
  }
  if(init.method==='DELETE'){
   if(!doc)return json({error:{status:'NOT_FOUND'}},404);
   const precondition=url.searchParams.get('currentDocument.updateTime');
   if(precondition!==doc.updateTime)return json({error:{status:'FAILED_PRECONDITION'}},400);
   assert.equal(init.body,undefined);docs.delete(id);return json({});
  }
  throw new Error('Unexpected Firestore method '+init.method);
 };
 const store=new FirestorePersistentTaskStore({projectId:'pongy-test',serviceAccount,encryptionKey:ENCRYPTION_KEY,ownerHashKey:OWNER_HASH_KEY,fetchImpl,now:()=>NOW,timeoutMs:5000});
 return {store,docs,get tokenCalls(){return tokenCalls;},failNextGet(){failGets++;},raceBeforeNextPatch(){mutateBeforePatch=true;}};
}
function task(overrides={}){return createPersistentTask({ownerId:OWNER,now:NOW,sourceChatId:'chat_123',...overrides});}
function claim(value,now=NOW+1){return transitionPersistentTask(value,{type:'claim',leaseMs:30_000},{expectedRevision:value.revision,now});}

test('creates and reads a Firestore document with AES-GCM sealed task and payload; no prompt, UID or digest is exposed',async()=>{
 const f=fixture(),value=task(),payload={prompt:'private user request: summarize my documents',history:[{role:'user',text:'private transcript'}],attachmentRefs:['file_opaque_1']};
 const created=await f.store.create(value,payload),raw=f.docs.get(value.id),serialized=JSON.stringify(raw.fields);
 assert.equal(created.task.id,value.id);assert.equal(created.payload.prompt,payload.prompt);assert.ok(created.updateTime);
 assert.doesNotMatch(serialized,/private user request|private transcript|firebase:uid_123456789/);
 assert.equal(raw.fields.ownerHash.stringValue.length,64);assert.equal(raw.fields.task.mapValue.fields.sha256,undefined);assert.equal(raw.fields.payload.mapValue.fields.sha256,undefined);
 assert.equal(raw.fields.task.mapValue.fields.format.stringValue,'pongy-persistent-envelope-v1');
 assert.notEqual(raw.fields.task.mapValue.fields.ciphertext.stringValue,raw.fields.payload.mapValue.fields.ciphertext.stringValue);
 const loaded=await f.store.get(value.id,OWNER);assert.deepEqual(loaded.task,value);assert.deepEqual(loaded.payload,payload);assert.equal(loaded.updateTime,created.updateTime);
});

test('returns no document to a different owner and rejects malformed IDs before network access',async()=>{
 const f=fixture(),value=task();await f.store.create(value,{prompt:'secret'});
 assert.equal(await f.store.get(value.id,OTHER),null);
 await assert.rejects(()=>f.store.get('../'+value.id,OWNER),{code:'TASK_ID_INVALID'});
 assert.equal(await f.store.delete(value.id,OTHER),false);
});

test('creation is idempotent for the same task and payload but refuses ID reuse with different content',async()=>{
 const f=fixture(),value=task(),payload={prompt:'same opaque task',context:{alpha:1,beta:2}};
 const first=await f.store.create(value,payload),replay=await f.store.create(value,payload),orderedReplay=await f.store.create(value,{context:{beta:2,alpha:1},prompt:'same opaque task'});
 assert.equal(replay.updateTime,first.updateTime);assert.deepEqual(replay.payload,payload);assert.equal(orderedReplay.updateTime,first.updateTime);
 await assert.rejects(()=>f.store.create(value,{prompt:'different task'}),{code:'TASK_ID_CONFLICT'});
 await assert.rejects(()=>f.store.create(value,{prompt:'different task'}),{code:'TASK_ID_CONFLICT'});
});

test('save uses Firestore updateTime CAS and requires the next task revision',async()=>{
 const f=fixture(),value=task(),payload={prompt:'initial'};const created=await f.store.create(value,payload);
 const running=claim(created.task,NOW+10),saved=await f.store.save(running,{...payload,cursor:'step_1'},{ownerId:OWNER,expectedUpdateTime:created.updateTime});
 assert.equal(saved.task.status,'running');assert.notEqual(saved.updateTime,created.updateTime);
 await assert.rejects(()=>f.store.save(running,payload,{ownerId:OWNER,expectedUpdateTime:created.updateTime}),{code:'TASK_REVISION_CONFLICT'});
});

test('Firestore rejects a racing writer after the repository read with FAILED_PRECONDITION',async()=>{
 const f=fixture(),value=task(),created=await f.store.create(value,{prompt:'race'}),running=claim(created.task,NOW+10);
 f.raceBeforeNextPatch();
 await assert.rejects(()=>f.store.save(running,{prompt:'race',step:1},{ownerId:OWNER,expectedUpdateTime:created.updateTime}),{code:'TASK_REVISION_CONFLICT'});
});

test('rejects tampered encrypted state and encrypted payload before returning any content',async()=>{
 const f=fixture(),value=task();await f.store.create(value,{prompt:'never return tampered content'});
 const doc=f.docs.get(value.id);doc.fields.payload.mapValue.fields.tag.stringValue='AAAAAAAAAAAAAAAAAAAAAA';
 await assert.rejects(()=>f.store.get(value.id,OWNER),{code:'TASK_PAYLOAD_CORRUPT'});
});

test('rejects altered plaintext metadata that no longer matches the encrypted task',async()=>{
 const f=fixture(),value=task();await f.store.create(value,{prompt:'metadata binding'});
 f.docs.get(value.id).fields.status.stringValue='completed';
 await assert.rejects(()=>f.store.get(value.id,OWNER),{code:'TASK_STORE_CORRUPT'});
});

test('requires a valid key pair and refuses oversized or non-JSON payloads',async()=>{
 assert.throws(()=>new FirestorePersistentTaskStore({projectId:'pongy-test',serviceAccount,encryptionKey:'short',ownerHashKey:OWNER_HASH_KEY}),/ENCRYPTION_KEY/);
 const f=fixture(),value=task();await assert.rejects(()=>f.store.create(value,{text:'x'.repeat(512*1024+1)}),{code:'TASK_PAYLOAD_TOO_LARGE'});
 const bad={};bad.circular=bad;await assert.rejects(()=>f.store.create(value,bad),{code:'TASK_PAYLOAD_INVALID'});
 await assert.rejects(()=>f.store.create(value,new Date()),{code:'TASK_PAYLOAD_INVALID'});
});

test('retries transient Firestore reads using bounded retry and a single cached service-account token',async()=>{
 const f=fixture({failGet:1}),value=task();await f.store.create(value,{prompt:'retry'});const before=f.tokenCalls;const loaded=await f.store.get(value.id,OWNER);
 assert.equal(loaded.task.id,value.id);assert.equal(f.tokenCalls,before);
});

test('only terminal tasks can be deleted and delete uses updateTime as a precondition',async()=>{
 const f=fixture(),value=task();await f.store.create(value,{prompt:'active'});
 await assert.rejects(()=>f.store.delete(value.id,OWNER),{code:'TASK_NOT_TERMINAL'});
 const loaded=await f.store.get(value.id,OWNER);
 const cancelled=transitionPersistentTask(loaded.task,{type:'cancel',reasonCode:'user_cancelled'},{expectedRevision:loaded.task.revision,now:NOW+10});
 const saved=await f.store.save(cancelled,loaded.payload,{ownerId:OWNER,expectedUpdateTime:loaded.updateTime});
 assert.equal(saved.task.status,'cancelled');assert.equal(await f.store.delete(value.id,OWNER),true);assert.equal(await f.store.get(value.id,OWNER),null);
});

test('worker-only task lookup decrypts the owner-bound payload without exposing an owner query parameter',async()=>{
 const f=fixture(),value=task(),payload={prompt:'private worker payload'};await f.store.create(value,payload);
 const loaded=await f.store.getForWorker(value.id);assert.equal(loaded.task.ownerId,OWNER);assert.deepEqual(loaded.payload,payload);assert.equal(loaded.updateTime, f.docs.get(value.id).updateTime);
});

test('worker task listing returns only queued, due waiting, expired lease or expired-deadline tasks',async()=>{
 const f=fixture(),queued=task(),future=task(),due=task(),running=task(),expired=task({maxDurationMs:60_000});
 const payloadFor=label=>({prompt:label});
 await f.store.create(queued,payloadFor('queued'));await f.store.create(future,payloadFor('future'));await f.store.create(due,payloadFor('due'));await f.store.create(running,payloadFor('running'));await f.store.create(expired,payloadFor('expired'));
 async function persistTransitions(value,label,events){let current=await f.store.get(value.id,OWNER);for(const [event,time] of events){const next=transitionPersistentTask(current.task,event,{expectedRevision:current.task.revision,now:time});current=await f.store.save(next,payloadFor(label),{ownerId:OWNER,expectedUpdateTime:current.updateTime});}return current;}
 const makeRun=(leaseMs=30_000)=>({type:'claim',leaseMs});
 await persistTransitions(future,'future',[[makeRun(),NOW+1],[{type:'yield',leaseVersion:1,wakeAt:NOW+120_000,checkpoint:{seq:1,stage:'waiting',progress:5}},NOW+2]]);
 await persistTransitions(due,'due',[[makeRun(),NOW+1],[{type:'yield',leaseVersion:1,wakeAt:NOW+30_000,checkpoint:{seq:1,stage:'waiting',progress:5}},NOW+2]]);
 await persistTransitions(running,'running',[[makeRun(1_000),NOW+1]]);
 const dueNow=NOW+61_000;
 const page=await f.store.listForWorker({now:dueNow,pageSize:100});const ids=page.items.map(item=>item.task.id);
 assert.ok(ids.includes(queued.id));assert.ok(ids.includes(due.id));assert.ok(ids.includes(running.id));assert.ok(ids.includes(expired.id));assert.ok(!ids.includes(future.id));
 assert.ok(page.items.every(item=>item.task.ownerId===OWNER));
});


test('terminal completed and cancelled tasks never re-enter the worker queue after their deadline',async()=>{
 const f=fixture(),completed=task({maxDurationMs:60_000}),cancelled=task({maxDurationMs:60_000});
 for(const value of [completed,cancelled])await f.store.create(value,{prompt:value.id});
 async function saveEvent(value,event,now){const current=await f.store.get(value.id,OWNER),next=transitionPersistentTask(current.task,event,{expectedRevision:current.task.revision,now});return f.store.save(next,current.payload,{ownerId:OWNER,expectedUpdateTime:current.updateTime});}
 let running=await saveEvent(completed,{type:'claim',leaseMs:30_000},NOW+1);
 await saveEvent(running.task,{type:'complete',leaseVersion:running.task.leaseVersion,resultRef:{kind:'report',id:'completed_report'}},NOW+2);
 await saveEvent(cancelled,{type:'cancel',reasonCode:'user_cancelled'},NOW+2);
 const page=await f.store.listForWorker({now:NOW+60_001});
 assert.ok(!page.items.some(item=>item.task.id===completed.id));
 assert.ok(!page.items.some(item=>item.task.id===cancelled.id));
});

test('worker listing is bounded and returns a Firestore continuation token',async()=>{
 const f=fixture();for(let i=0;i<3;i++){const value=task();await f.store.create(value,{prompt:'queue '+i});}
 const first=await f.store.listForWorker({now:NOW+1,pageSize:2});assert.equal(first.items.length,2);assert.equal(first.nextPageToken,'2');
 const second=await f.store.listForWorker({now:NOW+1,pageSize:2,pageToken:first.nextPageToken});assert.equal(second.items.length,1);assert.equal(second.nextPageToken,'');
 await assert.rejects(()=>f.store.listForWorker({now:NOW+1,pageSize:101}),{code:'TASK_SCAN_LIMIT_INVALID'});
 await assert.rejects(()=>f.store.listForWorker({now:NOW+1,pageToken:'x'.repeat(2049)}),{code:'TASK_PAGE_TOKEN_INVALID'});
});

test('worker queue scan detects altered plaintext status metadata instead of silently skipping the task',async()=>{
 const f=fixture(),value=task();await f.store.create(value,{prompt:'queue tamper'});
 f.docs.get(value.id).fields.status.stringValue='completed';
 await assert.rejects(()=>f.store.listForWorker({now:NOW+1}),{code:'TASK_STORE_CORRUPT'});
});
