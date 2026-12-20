import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {loadConfig} from '../lib/config.js';

function withConfig(values,fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-trustindex-config-'));
 try{return fn(loadConfig({
  NODE_ENV:'test',
  DATA_DIR:path.join(root,'data'),
  JWT_SECRET:'trustindex-jwt-secret-for-tests-'.repeat(2),
  SESSION_SECRET:'trustindex-session-secret-for-tests-'.repeat(2),
  ...values,
 },root));}
 finally{fs.rmSync(root,{recursive:true,force:true});}
}

test('Trustindex widget remains disabled unless an owner supplies a valid public widget ID',()=>{
 withConfig({},config=>assert.equal(config.trustindexWidgetId,''));
 withConfig({TRUSTINDEX_WIDGET_ID:'1234567890abcdef'},config=>assert.equal(config.trustindexWidgetId,'1234567890abcdef'));
});

test('invalid or malformed Trustindex IDs fail configuration rather than becoming arbitrary script URLs',()=>{
 for(const value of ['short','https://evil.example/loader.js?id=1234567890abcdef','id with spaces','<script>alert(1)</script>','x'.repeat(65)]){
  assert.throws(()=>withConfig({TRUSTINDEX_WIDGET_ID:value},()=>{}),/TRUSTINDEX_WIDGET_ID/);
 }
});

test('Trustindex widget identifier is a public display config, not mixed into unrelated app config',()=>{
 withConfig({TRUSTINDEX_WIDGET_ID:'trustindexdemo123456'},config=>{
  assert.equal(config.trustindexWidgetId,'trustindexdemo123456');
  assert.equal(config.openrouterKey,'');
 });
});
