import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {loadConfig,storageStartupWarning} from '../lib/config.js';

test('cloud history encryption key is generated once and survives JWT secret rotation',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-history-key-'));
 try{
  const first=loadConfig({DATA_DIR:dir},dir),stored=JSON.parse(fs.readFileSync(path.join(dir,'secrets.json'),'utf8'));
  assert.equal(first.historyEncryptionKey,stored.HISTORY_ENCRYPTION_KEY);
  assert(first.historyEncryptionKey.length>=32);
  const rotated=loadConfig({DATA_DIR:dir,JWT_SECRET:'replacement-jwt-secret-'.repeat(3),SESSION_SECRET:'replacement-session-secret-'.repeat(3)},dir);
  assert.equal(rotated.jwtSecret,'replacement-jwt-secret-'.repeat(3));
  assert.equal(rotated.historyEncryptionKey,first.historyEncryptionKey);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('Render storage diagnostics distinguish a relative data folder from an absolute storage path',()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-storage-diagnostics-'));try{const relative=loadConfig({RENDER:'true',DATA_DIR:'data'},dir);assert.equal(relative.render,true);assert.equal(relative.absoluteStoragePathConfigured,false);assert.equal(relative.stableSecrets,false);assert.equal(relative.historyEncryptionKeyExplicit,false);const absolute=loadConfig({RENDER:'true',DATA_DIR:path.join(dir,'persistent'),JWT_SECRET:'stable-jwt-secret-'.repeat(3),SESSION_SECRET:'stable-session-secret-'.repeat(3),HISTORY_ENCRYPTION_KEY:'stable-history-key-'.repeat(3)},dir);assert.equal(absolute.absoluteStoragePathConfigured,true);assert.equal(absolute.stableSecrets,true);assert.equal(absolute.historyEncryptionKeyExplicit,true);}finally{fs.rmSync(dir,{recursive:true,force:true});}});

test('storage startup warning accurately distinguishes Firestore recovery from unprotected ephemeral SQLite',()=>{
 const backup=storageStartupWarning({render:true,absoluteStoragePathConfigured:false,firestoreSqliteBackupEnabled:true});
 assert.match(backup,/verified Firestore snapshots are enabled/);
 assert.match(backup,/changes since the last completed snapshot may be lost/);
 const unprotected=storageStartupWarning({render:true,absoluteStoragePathConfigured:false,firestoreSqliteBackupEnabled:false});
 assert.match(unprotected,/SQLite data and generated secrets.*may be lost/);
 const persistent=storageStartupWarning({render:true,absoluteStoragePathConfigured:true,firestoreSqliteBackupEnabled:false});
 assert.match(persistent,/mounted persistent disk/);
 assert.equal(storageStartupWarning({render:false}),null);
});

test('explicit history encryption key is accepted only at the required strength',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-history-key-env-'));
 try{
  const key='explicit-history-encryption-key-'.repeat(2);
  assert.equal(loadConfig({DATA_DIR:dir,HISTORY_ENCRYPTION_KEY:key},dir).historyEncryptionKey,key);
  assert.throws(()=>loadConfig({DATA_DIR:dir,HISTORY_ENCRYPTION_KEY:'too-short'},dir),/HISTORY_ENCRYPTION_KEY/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
