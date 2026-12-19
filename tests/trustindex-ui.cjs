'use strict';
const {launchBrowser}=require('./browser.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
 const {createApp}=await import('../server.js');
 const {loadConfig}=await import('../lib/config.js');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-trustindex-ui-'));
 const widgetId='trustindexdemo123456';
 const runtime=createApp({config:loadConfig({
  NODE_ENV:'test',DATA_DIR:dir,FRONTEND_URL:'https://pongy.example',
  JWT_SECRET:'trustindex-ui-jwt-secret-'.repeat(2),
  SESSION_SECRET:'trustindex-ui-session-secret-'.repeat(2),
  TRUSTINDEX_WIDGET_ID:widgetId,
 },dir)});
 const server=await new Promise(resolve=>{const s=runtime.app.listen(0,'127.0.0.1',()=>resolve(s));});
 const base='http://127.0.0.1:'+server.address().port;
 const browser=await launchBrowser();
 const context=await browser.newContext({viewport:{width:1280,height:900},locale:'ru-RU'});
 const page=await context.newPage();
 const errors=[];let externalRequests=0,count=0;
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',req=>{if(req.url().startsWith('https://cdn.trustindex.io/'))externalRequests++;});
 await page.route('https://cdn.trustindex.io/loader.js?*',route=>route.fulfill({
  status:200,contentType:'application/javascript',
  body:"document.getElementById('trustindexWidget').dataset.fixtureLoaded='true';",
 }));
 const check=(v,m)=>{if(!v)throw Error(m);count++;};
 try{
  await page.goto(base+'/reviews');
  await page.locator('#loadReviewsBtn').waitFor({state:'visible'});
  check(await page.locator('#loadReviewsBtn').innerText()==='Загрузить отзывы','RU language did not apply');
  check(await page.locator('#loadReviewsBtn').isEnabled(),'configured widget is not loadable');
  check(externalRequests===0,'Trustindex loaded before the visitor opted in');
  check((await page.locator('#reviewsStatus').innerText()).includes('готов'),'widget readiness state is missing');
  await page.locator('#loadReviewsBtn').click();
  await page.waitForFunction(()=>document.getElementById('trustindexWidget').dataset.fixtureLoaded==='true');
  check(externalRequests===1,'Trustindex loader was not requested exactly once after consent click');
  check(await page.locator('#loadReviewsBtn').isHidden(),'load button remained enabled after success');
  check(await page.locator('#trustindexWidget').getAttribute('aria-busy')==='false','widget busy state was not cleared');
  const script=await page.locator('#trustindexWidget script').getAttribute('src');
  check(script==='https://cdn.trustindex.io/loader.js?'+widgetId,'unexpected Trustindex loader URL');

  const disabled=await context.newPage();
  await disabled.route('**/reviews-config.json',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({enabled:false,widgetId:''})}));
  await disabled.goto(base+'/reviews');
  await page.waitForTimeout(100);
  check(await disabled.locator('#loadReviewsBtn').isHidden(),'disabled widget still shows a load button');
  check((await disabled.locator('#reviewsStatus').innerText()).includes('не подключён'),'missing-widget message is not informative');
  check(externalRequests===1,'disabled widget still requested the Trustindex CDN');
  check(errors.length===0,'browser errors: '+errors.join('; '));
  console.log('Trustindex opt-in/widget UI assertions passed:',count);
 }finally{
  await context.close();await browser.close();
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  runtime.close();fs.rmSync(dir,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
