'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net');
const {launchBrowser}=require('./browser.cjs');
(async()=>{
 const {createApp}=await import('../server.js');
 const {loadConfig}=await import('../lib/config.js');
 const port=await new Promise(resolve=>{const probe=net.createServer();probe.listen(0,'127.0.0.1',()=>{const value=probe.address().port;probe.close(()=>resolve(value));});});
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-support-ui-'));
 const runtime=createApp({config:loadConfig({DATA_DIR:dir,PONGY_DEVELOPER_EMAILS:'admin@example.test',JWT_SECRET:'support-ui-jwt-'.repeat(4),SESSION_SECRET:'support-ui-session-'.repeat(4),FRONTEND_URL:'http://127.0.0.1:'+port,CORS_ORIGINS:'http://localhost:'+port+',http://127.0.0.1:'+port,PONGY_LOCAL_DEV_AUTH:'true',NODE_ENV:'development',OPENROUTER_API_KEY:''},dir)});
 const server=await new Promise(resolve=>{const instance=runtime.app.listen(port,'127.0.0.1',()=>resolve(instance));});
 const browser=await launchBrowser(),page=await browser.newPage(),errors=[],accountProductRequests=[];
 page.on('request',request=>{const path=new URL(request.url()).pathname;if(path.startsWith('/api/products')||path.startsWith('/api/notes'))accountProductRequests.push(request.url());});
 page.on('pageerror',error=>errors.push(error.message));
 try{
  const base='http://127.0.0.1:'+server.address().port;
  const unauthContext=await browser.newContext(),unauth=await unauthContext.newPage();await unauth.route('**/api/local-developer/session',route=>route.fulfill({status:403,contentType:'application/json',body:'{"error":"Not available"}'}));await unauth.goto(base,{waitUntil:'domcontentloaded'});await unauth.locator('#authScreen.show').waitFor({timeout:10000});if(!await unauth.locator('#directSupportLauncher').isHidden())throw Error('support launcher must stay hidden during authentication');await unauthContext.close();await page.goto(base,{waitUntil:'domcontentloaded'});
  const login=await page.evaluate(async()=>{const r=await fetch('/api/local-developer/session',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:'{}'});return r.status});
  if(login!==200)throw Error('local developer test login failed: '+login);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(async()=>{try{return (await fetch('/api/me',{credentials:'include'})).ok}catch{return false}},{timeout:10000});await page.waitForTimeout(250);if(accountProductRequests.length)throw Error('admin guest session requested account-only product or notes data: '+accountProductRequests.join(', '));if(await page.locator('#directSupportLauncher').isHidden())throw Error('support launcher did not appear after a validated session');if(!await page.locator('#directSupportLauncher').evaluate(el=>!!el.closest('#directSupport')))throw Error('support launcher is not inside the fixed support dock');
  await page.locator('#directSupportLauncher').click();
  await page.waitForFunction(()=>!document.querySelector('#directSupportPanel').hidden);
  await page.waitForFunction(()=>document.querySelectorAll('#directSupportMessages article').length>=1,{timeout:10000});
  let messages=await page.locator('#directSupportMessages').innerText();
  if(!messages.includes('Здравствуйте, здесь вы можете оставить прямое обращение'))throw Error('support welcome message is missing');if(await page.locator('#directSupportMessages .direct-support-copy svg').count()<1)throw Error('message copy icon is missing');if(await page.locator('#directSupportPanel').evaluate(el=>getComputedStyle(el).position)!=='fixed')throw Error('support panel must be independently movable');const panel=page.locator('#directSupportPanel'),before=await panel.boundingBox(),head=page.locator('.direct-support-head'),headBox=await head.boundingBox();await page.mouse.move(headBox.x+headBox.width/2,headBox.y+headBox.height/2);await page.mouse.down();await page.mouse.move(headBox.x+headBox.width/2-30,headBox.y+headBox.height/2-20,{steps:3});await page.mouse.up();const after=await panel.boundingBox();if(!after||(Math.abs(after.x-before.x)<10&&Math.abs(after.y-before.y)<5))throw Error('support panel drag did not move the panel: before='+JSON.stringify(before)+' after='+JSON.stringify(after));
  await page.locator('#directSupportInput').fill('Проверка чата прямой связи');
  await page.locator('#directSupportSend').click();
  await page.waitForFunction(()=>document.querySelector('#directSupportMessages')?.innerText.includes('Ожидайте, поддержка может ответить вам в течение 72 часов'),{timeout:10000});
  await page.locator('#directSupportModes [data-mode="developer"]').click();
  await page.waitForFunction(()=>document.querySelectorAll('#directSupportList button').length>0,{timeout:10000});
  await page.locator('#directSupportList button').first().click();
  await page.waitForFunction(()=>!document.querySelector('#directSupportChat').hidden);
  await page.locator('#directSupportInput').fill('Ответ агента Pongy AI');
  await page.locator('#directSupportSend').click();
  await page.waitForFunction(()=>document.querySelector('#directSupportMessages')?.innerText.includes('Ответ агента Pongy AI'),{timeout:10000});
  await page.locator('#directSupportModes [data-mode="user"]').click();
  await page.waitForFunction(()=>document.querySelector('#directSupportMessages')?.innerText.includes('Ответ агента Pongy AI'),{timeout:10000});
  await page.setViewportSize({width:390,height:844});await page.waitForFunction(()=>{const button=document.querySelector('#directSupportLauncher'),actions=document.querySelector('#topbar .tb-actions'),eye=document.querySelector('#hideSidebarBtn');return !!button&&button.parentElement===actions&&eye?.hidden===true;},{timeout:5000});const dockGeometry=await page.evaluate(()=>{const button=document.querySelector('#directSupportLauncher'),eye=document.querySelector('#hideSidebarBtn'),b=button.getBoundingClientRect();return {button:{x:b.x,y:b.y,width:b.width,height:b.height,right:b.right,bottom:b.bottom,position:getComputedStyle(button).position,parent:button.parentElement?.className},eyeHidden:eye?.hidden===true,viewport:{width:innerWidth,height:innerHeight}}});console.log('support mobile toolbar geometry',JSON.stringify(dockGeometry));if(!dockGeometry.eyeHidden||dockGeometry.button.position==='fixed'||Math.abs(dockGeometry.button.width-36)>2||Math.abs(dockGeometry.button.height-36)>2||dockGeometry.button.x<0||dockGeometry.button.right>dockGeometry.viewport.width||dockGeometry.button.y<0||dockGeometry.button.bottom>dockGeometry.viewport.height)throw Error('mobile support toolbar slot is invalid: '+JSON.stringify(dockGeometry));if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error('support UI caused mobile horizontal overflow');if(errors.length)throw Error('browser errors: '+errors.join('; '));
  console.log('Direct Support browser integration passed: session-gated floating launcher, copy icons, mobile floating alignment, user submission, developer inbox and reply delivery.');
 }finally{
  await browser.close();server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));runtime.close();fs.rmSync(dir,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error);process.exitCode=1});
