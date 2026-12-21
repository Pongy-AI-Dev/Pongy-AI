import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createApp} from '../server.js';
import {loadConfig} from '../lib/config.js';

async function fixture(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-trustindex-http-'));
 const config=loadConfig({
  NODE_ENV:'test',
  DATA_DIR:path.join(root,'data'),
  FRONTEND_URL:'https://pongy.example',
  JWT_SECRET:'trustindex-http-jwt-secret-'.repeat(2),
  SESSION_SECRET:'trustindex-http-session-secret-'.repeat(2),
 },root);
 const runtime=createApp({config});
 const server=await new Promise(resolve=>{const s=runtime.app.listen(0,'127.0.0.1',()=>resolve(s));});
 const base='http://127.0.0.1:'+server.address().port;
 return {runtime,server,base,close:async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));runtime.close();fs.rmSync(root,{recursive:true,force:true});}};
}

test('reviews page links to the real Trustindex profile without embedding an empty widget',async()=>{
 const f=await fixture();
 try{
  const response=await fetch(f.base+'/reviews');
  assert.equal(response.status,200);
  const html=await response.text();
  assert(html.includes('id="trustindexReviewLink"'));
  assert(html.includes('https://www.trustindex.io/reviews/pongy-ai.devs.surf'));
  assert.match(html,/target="_blank"/);
  assert.match(html,/rel="noopener noreferrer"/);
  assert(html.includes('Пока опубликованных отзывов нет'));
  assert(!html.includes('loadReviewsBtn'));
  assert(!html.includes('reviews-config.json'));
  assert(!html.includes('cdn.trustindex.io/loader.js'));
  const scripts=[...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m=>m[1]);
  assert(!scripts.some(src=>src.includes('trustindex.io')),'the page must not load a third-party widget automatically');
  const csp=response.headers.get('content-security-policy')||'';
  assert(!csp.includes('cdn.trustindex.io'),'the unused Trustindex loader must not widen script-src');
 }finally{await f.close();}
});

test('main app exposes a localized Trustindex link in the sidebar',async()=>{
 const f=await fixture();
 try{
  const response=await fetch(f.base+'/');
  assert.equal(response.status,200);
  const html=await response.text();
  assert(html.includes('id="reviewsLink"'));
  assert(html.includes('href="https://www.trustindex.io/reviews/pongy-ai.devs.surf"'));
  assert.match(html,/id="reviewsLink"[^>]*target="_blank"/);
 }finally{await f.close();}
});
