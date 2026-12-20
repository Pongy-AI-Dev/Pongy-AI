importScripts('/notification-delivery.js');
/* Public shell only: never cache private account data or API responses. */
self.addEventListener('push',e=>e.waitUntil((async()=>{let p;try{p=e.data.json();}catch{return;}if(!p||typeof p.body!=='string')return;await self.PongyDelivery.once(p.id,()=>self.registration.showNotification(String(p.title||'Pongy AI').slice(0,100),{body:p.body.slice(0,260),tag:String(p.id||'reminder'),icon:'/welcome-logo.png',data:{url:'/'}}));})()));
// Wake notifications target the originating tab, not another account/tab in this origin.
self.addEventListener('message',e=>{if(e.data?.type!=='pongy-wake-notify'||!e.source?.id||typeof e.source.url!=='string'||new URL(e.source.url).origin!==self.location.origin)return;const nonce=e.data.nonce;if(typeof nonce!=='string'||nonce.length>100)return;e.waitUntil(self.registration.showNotification('Pongy AI',{body:String(e.data.body||'Open Pongy AI').slice(0,260),tag:'pongy-wake-'+e.source.id,icon:'/welcome-logo.png',data:{kind:'wake',clientId:e.source.id,nonce,createdAt:Date.now()}}));});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil((async()=>{const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true}),wake=e.notification.data?.kind==='wake',existing=windows.find(c=>new URL(c.url).origin===self.location.origin&&(!wake||c.id===e.notification.data.clientId));if(existing){const focused=await existing.focus();if(wake&&Date.now()-e.notification.data.createdAt<60000)existing.postMessage({type:'pongy-wake-focus',nonce:e.notification.data.nonce});return focused;}return self.clients.openWindow('/');})());});

// A small cache for public UI assets makes the interface recoverable after first visit.
// API, auth routes, private files and downloads remain network-only.
const SHELL_CACHE='pongy-public-shell-0.29.6-offline1';
const SHELL_FILES=['/','/offline.html','/offline-page.js','/welcome-logo.png','/favicon.png'];
const PUBLIC_ASSET=/\.(?:js|mjs|css|svg|png|jpe?g|webp|ico|woff2?|ttf|webmanifest)$/i;
const PRIVATE_PATH=/^\/(?:api|auth|downloads)(?:\/|$)/;
async function cachedPublicFallback(request,navigation){
 const cacheName=SHELL_CACHE;
 if(navigation)return await caches.match('/offline.html',{cacheName})||await caches.match(request,{cacheName})||await caches.match('/',{cacheName});
 return caches.match(request,{cacheName});
}
async function fetchPublicResource(request,navigation){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),navigation?12000:8000);
 try{
  const response=await fetch(request,{cache:'no-store',signal:controller.signal});
  if(response.ok){
   const cache=await caches.open(SHELL_CACHE),key=navigation?'/':request;
   await cache.put(key,response.clone());
   return response;
  }
  if(response.status>=500)return await cachedPublicFallback(navigation?'/':request,navigation)||response;
  return response;
 }catch{return await cachedPublicFallback(navigation?'/':request,navigation)||Response.error();}
 finally{clearTimeout(timer);}
}
self.addEventListener('install',event=>event.waitUntil((async()=>{const cache=await caches.open(SHELL_CACHE);await cache.addAll(SHELL_FILES);await self.skipWaiting();})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith('pongy-public-shell-')&&key!==SHELL_CACHE)await caches.delete(key);await self.clients.claim();})()));
self.addEventListener('fetch',event=>{
 const req=event.request,url=new URL(req.url);
 if(req.method!=='GET'||url.origin!==self.location.origin||PRIVATE_PATH.test(url.pathname))return;
 if(req.mode==='navigate'){event.respondWith(fetchPublicResource(req,true));return;}
 if(SHELL_FILES.includes(url.pathname)||PUBLIC_ASSET.test(url.pathname))event.respondWith(fetchPublicResource(req,false));
});
