import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function worker({online=true,timerImpl=setTimeout,fetchImpl=async()=>{throw Error('connection refused')}}={}){
 const handlers={},matches=[],puts=[];let files;
 const self={location:new URL('https://fixture.example/'),navigator:{onLine:online},addEventListener:(type,cb)=>handlers[type]=cb,skipWaiting:async()=>{},clients:{claim:async()=>{} }};
 const caches={
  open:async()=>({addAll:async value=>{files=value;},put:async(...args)=>puts.push(args)}),
  match:async(name,options)=>{matches.push([name,options]);return new Response('<h1>Public offline shell</h1>');},
  keys:async()=>[]
 };
 const context=vm.createContext({self,caches,fetch:fetchImpl,URL,Response,AbortController,setTimeout:timerImpl,clearTimeout});
 context.importScripts=path=>{assert.equal(path,'/notification-delivery.js');vm.runInContext(fs.readFileSync('public/notification-delivery.js','utf8'),context);};
 vm.runInContext(fs.readFileSync('public/reminder-sw.js','utf8'),context);
 async function request(path,mode='navigate'){
  let response;
  handlers.fetch({request:{url:'https://fixture.example'+path,method:'GET',mode},respondWith:value=>response=Promise.resolve(value)});
  return response?await response:null;
 }
 return {handlers,request,matches,puts,files:()=>files};
}

test('connection failure falls back to the public app shell without caching account data',async()=>{
 let attempts=0;const w=worker({online:false,fetchImpl:()=>{attempts++;throw Error('network unavailable');}});
 assert.match(await(await w.request('/')).text(),/Public offline shell/);
 assert.equal(attempts,1);assert.equal(w.matches[0][0],'/offline.html');assert.equal(w.puts.length,0);
});
test('a false offline hint cannot trap a reachable app in recovery mode',async()=>{
 let attempts=0;const w=worker({online:false,fetchImpl:async()=>{attempts++;return new Response('Reachable application');}});
 assert.equal(await(await w.request('/')).text(),'Reachable application');
 assert.equal(attempts,1);assert.equal(w.matches.length,0);assert.equal(w.puts.length,1);
});
test('navigation bypasses HTTP cache and network failures use the cached app shell',async()=>{
 let cache;const w=worker({fetchImpl:async(_request,options)=>{cache=options.cache;throw Error('network failed');}});
 assert.match(await(await w.request('/?chat=private')).text(),/Public offline shell/);
 assert.equal(cache,'no-store');assert.equal(w.puts.length,0);
});
test('successful root navigation caches only the public application shell',async()=>{
 const w=worker({fetchImpl:async()=>new Response('<main>Online application</main>',{headers:{'Content-Type':'text/html'}})});
 assert.match(await(await w.request('/')).text(),/Online application/);
 assert.equal(w.matches.length,0);assert.equal(w.puts.length,1);assert.equal(w.puts[0][0],'/');
});
test('public JavaScript and stylesheet assets are cached for later offline use',async()=>{
 const w=worker({fetchImpl:async()=>new Response('/* public asset */')});
 const response=await w.request('/app.js','no-cors');
 assert.equal(await response.text(),'/* public asset */');assert.equal(w.puts.length,1);
});
test('API, authentication and private downloads never use the public fallback',async()=>{
 const w=worker({online:false});
 for(const path of ['/api/chats','/api/notifications','/auth/google','/downloads/app.apk','/api/files/private-id'])assert.equal(await w.request(path),null);
 assert.equal(w.matches.length,0);
});
test('installation precaches the public app shell only',async()=>{
 const w=worker();let ready;w.handlers.install({waitUntil:p=>ready=p});await ready;
 assert.deepEqual(Array.from(w.files()),['/','/offline.html','/offline-page.js','/welcome-logo.png','/favicon.png']);
});
test('stalled navigation is aborted and resolves to public recovery without caching private content',async()=>{
 let aborted=false;
 const w=worker({timerImpl:fn=>(queueMicrotask(fn),1),fetchImpl:async(_req,options)=>new Promise((_,reject)=>options.signal.addEventListener('abort',()=>{aborted=true;reject(Error('timeout'));}))});
 assert.match(await(await w.request('/?chat=private')).text(),/Public offline shell/);
 assert(aborted);assert.equal(w.puts.length,0);
});
test('temporary HTTP server failure uses the cached public shell, not a blank response',async()=>{
 const w=worker({fetchImpl:async()=>new Response('',{status:503})});
 assert.match(await(await w.request('/')).text(),/Public offline shell/);assert.equal(w.puts.length,0);
});
