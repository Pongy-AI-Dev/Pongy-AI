'use strict';
const {launchBrowser}=require('./browser.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
 const {createApp}=await import('../server.js');
 const {loadConfig}=await import('../lib/config.js');
 const bcrypt=(await import('bcryptjs')).default;
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-download-ui-'));
 const runtime=createApp({config:loadConfig({DATA_DIR:dir,JWT_SECRET:'download-ui-jwt-'.repeat(4),SESSION_SECRET:'download-ui-session-'.repeat(4)},dir)});
 runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)').run('download-ui@example.test',bcrypt.hashSync('download-ui-password',4));
 const server=await new Promise(resolve=>{const s=runtime.app.listen(0,'127.0.0.1',()=>resolve(s))});
 const browser=await launchBrowser(),context=await browser.newContext({acceptDownloads:true}),page=await context.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 let assertions=0;function check(v,m){if(!v)throw Error(m);assertions++;}
 try{
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.locator('#authScreen.show').waitFor();
  await page.locator('#authEmail').fill('download-ui@example.test');
  await page.locator('#authPassword').fill('download-ui-password');
  await page.locator('#authBtn').click();
  await page.waitForFunction(()=>!document.querySelector('#authScreen').classList.contains('show'));
  await page.locator('#downloadAppTop').click();
  await page.locator('#downloadAppModal.open').waitFor();
  await page.locator('#downloadAppActions button').first().waitFor();
  await page.locator('#downloadAppActions button').first().click();
  await page.locator('#downloadAppActions a.download-primary').first().waitFor();
  const pc=page.locator('#downloadAppActions a.download-primary').first();
  const pcName=await pc.getAttribute('download');
  const pcDownload=page.waitForEvent('download');await pc.click();const pcFile=await pcDownload;
  check(pcName.endsWith('.msi')&&pcFile.suggestedFilename()===pcName,'Windows installer link did not start a real MSI download');
  await page.locator('#downloadAppX').click();
  await page.locator('#downloadAppModal').waitFor({state:'hidden'});
  await page.locator('#downloadAppTop').click();
  await page.locator('#downloadAppModal.open').waitFor();
  await page.locator('#downloadAppActions button').first().waitFor();
  await page.locator('#downloadAppActions button').nth(1).click();
  await page.locator('#downloadAppActions a.download-primary').waitFor();
  const apk=page.locator('#downloadAppActions a.download-primary').first(),apkName=await apk.getAttribute('download');
  const apkDownload=page.waitForEvent('download');await apk.click();const apkFile=await apkDownload;
  check(apkName.endsWith('.apk')&&apkFile.suggestedFilename()===apkName,'Android installer link did not start a real APK download');
  await page.locator('#downloadAppX').click();
  check(errors.length===0,'download modal JavaScript errors: '+errors.join('; '));
  console.log('Download UI assertions passed: '+assertions+' (Windows MSI and Android APK links start real downloads)');
 }finally{await context.close();await browser.close();await new Promise(resolve=>server.close(resolve));runtime.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
