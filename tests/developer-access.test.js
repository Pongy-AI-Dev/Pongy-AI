import test from 'node:test';
import assert from 'node:assert/strict';
import {developerAccounts,isDeveloper} from '../lib/product.js';
import {loadConfig} from '../lib/config.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('developer allowlist is read only from explicit private configuration',()=>{
  const allowlist=developerAccounts(' owner@example.test ; SECOND@example.test,invalid,owner@example.test ');
  assert.deepEqual([...allowlist],['owner@example.test','second@example.test']);
  assert.deepEqual([...developerAccounts('')],[]);
  assert.equal(isDeveloper({email:'owner@example.test',email_verified:1},allowlist),true);
  assert.equal(isDeveloper({email:'OWNER@example.test',email_verified:1},allowlist),true);
  assert.equal(isDeveloper({email:'owner@example.test',email_verified:0},allowlist),false);
  assert.equal(isDeveloper({email:'owner@example.test',email_verified:1,developer:false},allowlist),true);
  assert.equal(isDeveloper({email:'ordinary@example.test',email_verified:1,developer:true},allowlist),false);
});

test('allowlist parsing bounds and normalizes entries',()=>{
  const list=developerAccounts('a@example.test; b@example.test; '+('x'.repeat(255))+'@example.test');
  assert.deepEqual([...list],['a@example.test','b@example.test']);
});

test('production refuses to start without a private developer allowlist',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-production-developer-config-'));
  try{
    assert.throws(()=>loadConfig({
      NODE_ENV:'production',
      FRONTEND_URL:'https://pongy.example.test',
    },dir),/PONGY_DEVELOPER_EMAILS/);
    const config=loadConfig({
      NODE_ENV:'production',
      FRONTEND_URL:'https://pongy.example.test',
      PONGY_DEVELOPER_EMAILS:'owner@example.test; second@example.test',
    },dir);
    assert.deepEqual([...config.developerEmails],['owner@example.test','second@example.test']);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
