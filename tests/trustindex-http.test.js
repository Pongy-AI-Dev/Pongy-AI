import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createApp} from '../server.js';
import {loadConfig} from '../lib/config.js';

async function fixture(widgetId=''){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-trustindex-http-'));
 const config=loadConfig({
  NODE_ENV:'test',
  DATA_DIR:path.join(root,'data'),
  FRONTEND_URL:'https://pongy.example',
  JWT_SECRET:'trustindex-http-jwt-secret-'.repeat(2),
  SESSION_SECRET:'trustindex-http-session-secret-'.repeat(2),
  ...(widgetId?{TRUSTINDEX_WIDGET_ID:widgetId}:{}),
 },root);
 const runtime=createApp({config});
 const server=await new Promise(resolve=>{const s=runtime.app.listen(0,'127.0.0.1',()=>resolve(s));});
 const base='http://127.0.0.1:'+server.address().port;
 return {
  runtime,server,base,
  close:async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));runtime.close();fs.rmSync(root,{recursive:true,force:true});},
 };
}

test('reviews page and public widget config are available but do not reveal a widget when none is configured',async()=>{
 const f=await fixture();
 try{
  const page=await fetch(f.base+'/reviews');
  assert.equal(page.status,200);
  const html=await page.text();
  assert(html.includes('/reviews.js'));
  assert(html.includes('loadReviewsBtn'));
  assert(!html.includes('cdn.trustindex.io'),'the page must not embed an unconfigured third-party loader');
  const configResponse=await fetch(f.base+'/reviews-config.json');
  assert.equal(configResponse.status,200);
  assert.match(configResponse.headers.get('cache-control')||'',/no-store/);
  assert.deepEqual(await configResponse.json(),{enabled:false,widgetId:''});
  const csp=page.headers.get('content-security-policy')||'';
  assert(!csp.includes('cdn.trustindex.io'),'disabled integration should not widen script-src');
  assert(!csp.includes('trustindex.io'),'disabled integration should not widen frame-src');
 }finally{await f.close();}
});

test('configured review widget exposes only the validated ID and narrowly extends the CSP for Trustindex',async()=>{
 const id='1234567890abcdef';
 const f=await fixture(id);
 try{
  const page=await fetch(f.base+'/reviews');
  assert.equal(page.status,200);
  const configResponse=await fetch(f.base+'/reviews-config.json');
  assert.deepEqual(await configResponse.json(),{enabled:true,widgetId:id});
  const csp=page.headers.get('content-security-policy')||'';
  assert.match(csp,/script-src[^;]*https:\/\/cdn\.trustindex\.io/);
  assert.match(csp,/connect-src[^;]*https:\/\/cdn\.trustindex\.io/);
  assert.match(csp,/frame-src[^;]*https:\/\/\*\.trustindex\.io/);
  const appConfig=await(await fetch(f.base+'/app-config.js')).text();
  assert(!appConfig.includes(id),'Trustindex ID should only be exposed on the reviews page config endpoint');
 }finally{await f.close();}
});
