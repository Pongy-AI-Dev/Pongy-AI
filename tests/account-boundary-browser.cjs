'use strict';
const {launchBrowser}=require('./browser.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
 const {createApp}=await import('../server.js');
 const {loadConfig}=await import('../lib/config.js');
 const bcrypt=(await import('bcryptjs')).default;
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-browser-boundary-'));
 const runtime=createApp({config:loadConfig({DATA_DIR:dir,JWT_SECRET:'browser-boundary-jwt-'.repeat(4),SESSION_SECRET:'browser-boundary-session-'.repeat(4)},dir)});
 const ownerId=runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)').run('browser-owner@example.test',bcrypt.hashSync('fixture-password',4)).lastInsertRowid;
 runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)').run('browser-other@example.test',bcrypt.hashSync('fixture-password',4));
 const privateText='PRIVATE-OWNER-CONTENT-'+cryptoRandom();
 const file={id:'browser-private-file',name:'owner-private.md',mime:'text/plain',bytes:Buffer.byteLength(privateText),text:privateText,base64:Buffer.from(privateText).toString('base64'),updated_at:Date.now(),analysisKind:'text',analysisComplete:true,editable:true};
 runtime.db.prepare('INSERT INTO files VALUES(?,?,?)').run(file.id,ownerId,JSON.stringify(file));
 const server=await new Promise(resolve=>{const instance=runtime.app.listen(0,'127.0.0.1',()=>resolve(instance));});
 const base='http://127.0.0.1:'+server.address().port,browser=await launchBrowser();
 const ownerContext=await browser.newContext(),otherContext=await browser.newContext();
 const ownerPage=await ownerContext.newPage(),otherPage=await otherContext.newPage();
 let assertions=0;
 const check=(condition,message)=>{if(!condition)throw Error(message);assertions++;};
 async function login(page,email){
  await page.goto(base);
  await page.locator('#authScreen.show').waitFor();
  await page.locator('#authEmail').fill(email);
  await page.locator('#authPassword').fill('fixture-password');
  await page.locator('#authBtn').click();
  await page.waitForFunction(()=>!document.querySelector('#userInput').disabled);
 }
 async function api(page,route){
  return page.evaluate(async path=>{const response=await fetch(path,{credentials:'same-origin',cache:'no-store'});return {status:response.status,body:await response.text(),cache:response.headers.get('cache-control')};},route);
 }
 try{
  await login(ownerPage,'browser-owner@example.test');
  const ownerList=await api(ownerPage,'/api/files');
  check(ownerList.status===200&&ownerList.body.includes('browser-private-file'),'owner cannot list own file');
  check(/private/.test(ownerList.cache||'')&&/no-store/.test(ownerList.cache||''),'private file list is cacheable');
  const ownerPreview=await api(ownerPage,'/api/files/browser-private-file/preview');
  check(ownerPreview.status===200&&ownerPreview.body.includes(privateText),'owner cannot preview own file');
  const ownerDownload=await api(ownerPage,'/api/files/browser-private-file');
  check(ownerDownload.status===200&&ownerDownload.body===privateText,'owner cannot download own file');
  const ownerCookies=await ownerContext.cookies(base);
  check(ownerCookies.some(cookie=>cookie.httpOnly&&/session|token/i.test(cookie.name)),'owner session is not held in an HttpOnly cookie');
  check((await otherContext.cookies(base)).length===0,'separate browser context inherited owner cookies');
  await login(otherPage,'browser-other@example.test');
  const otherList=await api(otherPage,'/api/files');
  check(otherList.status===200&&!otherList.body.includes('browser-private-file')&&!otherList.body.includes(privateText),'other account sees owner file in its list');
  for(const route of ['/api/files/browser-private-file','/api/files/browser-private-file/preview']){
   const response=await api(otherPage,route);
   check(response.status===404,'cross-account direct access must be hidden: '+route);
   check(!response.body.includes(privateText),'cross-account response disclosed private content: '+route);
  }
  await ownerPage.reload();
  await ownerPage.waitForFunction(()=>!document.querySelector('#userInput').disabled);
  const ownerAfterReload=await api(ownerPage,'/api/files/browser-private-file/preview');
  check(ownerAfterReload.status===200&&ownerAfterReload.body.includes(privateText),'owner session did not survive reload');
  await otherPage.reload();
  await otherPage.waitForFunction(()=>!document.querySelector('#userInput').disabled);
  const otherAfterReload=await api(otherPage,'/api/files/browser-private-file/preview');
  check(otherAfterReload.status===404&&!otherAfterReload.body.includes(privateText),'other account gained access after reload');
  check(await ownerPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'owner app has horizontal page overflow');
  check(await otherPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'other account app has horizontal page overflow');
  console.log('Cross-account browser isolation assertions passed:',assertions);
 }finally{
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
  runtime.close();
  fs.rmSync(dir,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
function cryptoRandom(){return require('node:crypto').randomBytes(8).toString('hex');}
