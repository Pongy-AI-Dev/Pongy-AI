import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../lib/config.js';
import { createApp } from '../server.js';
import { FirestorePersistentTaskStore } from '../lib/persistent-task-store.js';
import { RenderPersistentWorkflowClient } from '../lib/render-persistent-workflow.js';

const pair=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
const account={
 project_id:'pongy-persistent-test',
 client_email:'persistent-task-test@pongy-persistent-test.iam.gserviceaccount.com',
 private_key:pair.privateKey.export({type:'pkcs8',format:'pem'}),
 token_uri:'https://oauth2.googleapis.com/token'
};
const validSecrets={
 PERSISTENT_TASK_STORE_ENABLED:'true',
 FIREBASE_API_KEY:'fixture-firebase-api-key',
 FIREBASE_PROJECT_ID:account.project_id,
 PERSISTENT_TASK_FIRESTORE_SERVICE_ACCOUNT_JSON:JSON.stringify(account),
 PERSISTENT_TASK_ENCRYPTION_KEY:'persistent-task-encryption-key-for-config-tests-0001',
 PERSISTENT_TASK_OWNER_HASH_KEY:'persistent-task-owner-hash-key-for-config-tests-0002',
 PERSISTENT_EXECUTOR_MODE:'text',
 PONGY_22_PLASMON_API_KEY:'plasmon-test-key',
 PONGY_22_PLASMON_BASE_URL:'https://tooken.example/v1'
};
function folder(){return fs.mkdtempSync(path.join(os.tmpdir(),'pongy-persistent-config-'));}

test('persistent task store is disabled by default and ignores backup-only credentials',()=>{
 const dir=folder();try{
  const config=loadConfig({DATA_DIR:dir,FIREBASE_API_KEY:'fixture-key',FIREBASE_PROJECT_ID:account.project_id,
   FIRESTORE_BACKUP_SERVICE_ACCOUNT_JSON:JSON.stringify(account),FIRESTORE_BACKUP_ENCRYPTION_KEY:'backup-encryption-key-for-config-tests-000000000001'},dir);
  assert.equal(config.persistentTaskStoreEnabled,false);
  assert.equal(config.persistentTaskFirestoreServiceAccountJson,'');
  assert.equal(config.persistentTaskEncryptionKey,'');
  assert.equal(config.persistentTaskOwnerHashKey,'');
  assert.equal(config.persistentWorkflowEnabled,false);
  assert.equal(config.renderApiKey,'');
  assert.equal(config.persistentWorkflowSlug,'');
  assert.equal(config.persistentWorkflowInternalToken,'');
  assert.equal(config.persistentWorkflowAppUrl,'');
  assert.equal(config.persistentExecutorMode,'disabled');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('persistent task store requires a dedicated service account and independent encryption keys',()=>{
 const dir=folder();try{
  assert.throws(()=>loadConfig({DATA_DIR:dir,FIREBASE_API_KEY:'fixture-key',FIREBASE_PROJECT_ID:account.project_id,
   PERSISTENT_TASK_STORE_ENABLED:'true',FIRESTORE_BACKUP_SERVICE_ACCOUNT_JSON:JSON.stringify(account),
   FIRESTORE_BACKUP_ENCRYPTION_KEY:'backup-encryption-key-for-config-tests-000000000001'},dir),/PERSISTENT_TASK_FIRESTORE_SERVICE_ACCOUNT_JSON/);
  assert.throws(()=>loadConfig({DATA_DIR:dir,FIREBASE_API_KEY:'fixture-key',FIREBASE_PROJECT_ID:account.project_id,
   ...validSecrets,PERSISTENT_TASK_OWNER_HASH_KEY:validSecrets.PERSISTENT_TASK_ENCRYPTION_KEY},dir),/must be different/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('persistent task store validates project binding, key strength and RSA service account shape',()=>{
 const dir=folder();try{
  assert.throws(()=>loadConfig({DATA_DIR:dir,...validSecrets,FIREBASE_PROJECT_ID:'another-project'},dir),/for FIREBASE_PROJECT_ID/);
  assert.throws(()=>loadConfig({DATA_DIR:dir,...validSecrets,PERSISTENT_TASK_ENCRYPTION_KEY:'short'},dir),/PERSISTENT_TASK_ENCRYPTION_KEY/);
  assert.throws(()=>loadConfig({DATA_DIR:dir,...validSecrets,PERSISTENT_TASK_OWNER_HASH_KEY:'short'},dir),/PERSISTENT_TASK_OWNER_HASH_KEY/);
  const bad={...account,private_key:'not a private key'};
  assert.throws(()=>loadConfig({DATA_DIR:dir,...validSecrets,PERSISTENT_TASK_FIRESTORE_SERVICE_ACCOUNT_JSON:JSON.stringify(bad)},dir),/valid RSA service account/);
  const wrongProject={...account,project_id:'other-project'};
  assert.throws(()=>loadConfig({DATA_DIR:dir,...validSecrets,PERSISTENT_TASK_FIRESTORE_SERVICE_ACCOUNT_JSON:JSON.stringify(wrongProject)},dir),/valid RSA service account/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('explicit configuration creates the server-side task repository without connecting during startup',()=>{
 const dir=folder();let calls=0;let runtime;
 try{
  const config=loadConfig({DATA_DIR:dir,JWT_SECRET:'persistent-config-jwt-secret-000000000001',SESSION_SECRET:'persistent-config-session-secret-000000001',...validSecrets},dir);
  runtime=createApp({config,fetchImpl:async()=>{calls++;throw new Error('No network is expected during startup.');}});
  assert.ok(runtime.persistentTasks instanceof FirestorePersistentTaskStore);
  assert.equal(calls,0);
 }finally{runtime?.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('Render Workflow cannot be enabled without the persistent task store',()=>{
 const dir=folder();try{
  assert.throws(()=>loadConfig({DATA_DIR:dir,FIREBASE_API_KEY:'fixture-firebase-api-key',FIREBASE_PROJECT_ID:account.project_id,PERSISTENT_WORKFLOW_ENABLED:'true',RENDER_API_KEY:'render-api-key-fixture-0123456789',PONGY_PERSISTENT_WORKFLOW_SLUG:'pongy/persist_task'},dir),/PERSISTENT_TASK_STORE_ENABLED/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Render Workflow requires a scoped API key and a valid registered flow slug',()=>{
 const dir=folder();try{
  assert.throws(()=>loadConfig({DATA_DIR:dir,...validSecrets,PERSISTENT_WORKFLOW_ENABLED:'true',PERSISTENT_EXECUTOR_MODE:'text',PONGY_PERSISTENT_WORKFLOW_SLUG:'pongy/persist_task'},dir),/RENDER_API_KEY/);
  assert.throws(()=>loadConfig({DATA_DIR:dir,...validSecrets,PERSISTENT_WORKFLOW_ENABLED:'true',PERSISTENT_EXECUTOR_MODE:'text',RENDER_API_KEY:'render-api-key-fixture-0123456789',PONGY_WORKFLOW_INTERNAL_TOKEN:'workflow-internal-token-fixture-0123456789',PONGY_WORKFLOW_APP_URL:'https://pongy-server.onrender.com'},dir),/PONGY_PERSISTENT_WORKFLOW_SLUG/);
  assert.throws(()=>loadConfig({DATA_DIR:dir,...validSecrets,PERSISTENT_WORKFLOW_ENABLED:'true',PERSISTENT_EXECUTOR_MODE:'text',RENDER_API_KEY:'render-api-key-fixture-0123456789',PONGY_WORKFLOW_INTERNAL_TOKEN:'workflow-internal-token-fixture-0123456789',PONGY_WORKFLOW_APP_URL:'https://pongy-server.onrender.com',PONGY_PERSISTENT_WORKFLOW_SLUG:'../bad'},dir),/PONGY_PERSISTENT_WORKFLOW_SLUG/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});


test('Persistent Workflows cannot start with the executor mode disabled',()=>{
 const dir=folder();try{
  assert.throws(()=>loadConfig({DATA_DIR:dir,...validSecrets,PERSISTENT_WORKFLOW_ENABLED:'true',PERSISTENT_EXECUTOR_MODE:'disabled',RENDER_API_KEY:'render-api-key-fixture-0123456789',PONGY_PERSISTENT_WORKFLOW_SLUG:'pongy-persistent/persist_task',PONGY_WORKFLOW_INTERNAL_TOKEN:'workflow-internal-token-fixture-0123456789',PONGY_WORKFLOW_APP_URL:'https://pongy-server.onrender.com'},dir),/PERSISTENT_EXECUTOR_MODE=text/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('explicit Render Workflow opt-in creates a server-only trigger client without network access',()=>{
 const dir=folder();let calls=0,runtime;
 try{
  const config=loadConfig({DATA_DIR:dir,JWT_SECRET:'persistent-config-jwt-secret-000000000001',SESSION_SECRET:'persistent-config-session-secret-000000001',...validSecrets,PERSISTENT_WORKFLOW_ENABLED:'true',PERSISTENT_EXECUTOR_MODE:'text',RENDER_API_KEY:'render-api-key-fixture-0123456789',PONGY_PERSISTENT_WORKFLOW_SLUG:'pongy-persistent/persist_task',PONGY_WORKFLOW_INTERNAL_TOKEN:'workflow-internal-token-fixture-0123456789',PONGY_WORKFLOW_APP_URL:'https://pongy-server.onrender.com'},dir);
  runtime=createApp({config,fetchImpl:async()=>{calls++;throw new Error('No network is expected during startup.');}});
  assert.ok(runtime.persistentTasks instanceof FirestorePersistentTaskStore);
  assert.ok(runtime.persistentWorkflow instanceof RenderPersistentWorkflowClient);
  assert.equal(calls,0);
 }finally{runtime?.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('server runtime leaves task storage absent when the opt-in flag is false',()=>{
 const dir=folder();let runtime;
 try{
  const config=loadConfig({DATA_DIR:dir,JWT_SECRET:'persistent-config-jwt-secret-000000000001',SESSION_SECRET:'persistent-config-session-secret-000000001',
   FIREBASE_API_KEY:'fixture-firebase-api-key',FIREBASE_PROJECT_ID:account.project_id,...validSecrets,PERSISTENT_TASK_STORE_ENABLED:'false'},dir);
  runtime=createApp({config,fetchImpl:async()=>{throw new Error('Persistent task storage is disabled.');}});
  assert.equal(runtime.persistentTasks,null);
 }finally{runtime?.close();fs.rmSync(dir,{recursive:true,force:true});}
});
