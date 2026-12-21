'use strict';
const {launchBrowser}=require('./browser.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
 const {createApp}=await import('../server.js');
 const {loadConfig}=await import('../lib/config.js');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-trustindex-ui-'));
 const runtime=createApp({config:loadConfig({
  NODE_ENV:'test',DATA_DIR:dir,FRONTEND_URL:'https://pongy.example',
  JWT_SECRET:'trustindex-ui-jwt-secret-'.repeat(2),
  SESSION_SECRET:'trustindex-ui-session-secret-'.repeat(2),
 },dir)});
 const server=await new Promise(resolve=>{const s=runtime.app.listen(0,'127.0.0.1',()=>resolve(s));});
 const base='http://127.0.0.1:'+server.address().port;
 const browser=await launchBrowser();
 const context=await browser.newContext({viewport:{width:1280,height:900},locale:'ru-RU'});
 const page=await context.newPage();
 const errors=[];let externalRequests=0,count=0;
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',req=>{if(req.url().includes('trustindex.io'))externalRequests++;});
 const check=(v,m)=>{if(!v)throw Error(m);count++;};
 try{
  await page.goto(base+'/reviews');
  await page.locator('#trustindexReviewLink').waitFor({state:'visible'});
  check(await page.locator('#trustindexReviewLink').innerText()==='Оставить отзыв на Trustindex','RU CTA text did not apply');
  check(await page.locator('#trustindexReviewLink').getAttribute('href')==='https://www.trustindex.io/reviews/pongy-ai.devs.surf','CTA target URL is incorrect');
  check(await page.locator('#trustindexReviewLink').getAttribute('target')==='_blank','CTA must open in a new tab');
  check((await page.locator('#trustindexReviewLink').getAttribute('rel')).includes('noopener'),'external link must use noopener');
  check((await page.locator('.reviews-status').innerText()).includes('Пока опубликованных отзывов нет'),'empty-state copy is missing');
  check(await page.locator('#loadReviewsBtn').count()===0,'legacy empty-widget control remains');
  check(externalRequests===0,'page connected to Trustindex without visitor click');
  const english=await context.newPage();
  await english.addInitScript(()=>Object.defineProperty(navigator,'language',{get:()=> 'en-US'}));
  await english.goto(base+'/reviews');
  check(await english.locator('#trustindexReviewLink').innerText()==='Leave a review on Trustindex','EN CTA text did not apply');
  const home=await page.goto(base+'/');
  check(await page.locator('#reviewsLink').count()===1,'main sidebar link is missing');
  check(await page.locator('#reviewsLink').getAttribute('href')==='https://www.trustindex.io/reviews/pongy-ai.devs.surf','main sidebar Trustindex URL is incorrect');
  check(await page.locator('#reviewsLink').getAttribute('target')==='_blank','main sidebar link must open a new tab');
  check(externalRequests===0,'main UI fetched Trustindex resources instead of waiting for user navigation');
  check(errors.length===0,'browser errors: '+errors.join('; '));
  console.log('Trustindex direct-link UI assertions passed:',count);
 }finally{
  await context.close();await browser.close();
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  runtime.close();fs.rmSync(dir,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
