'use strict';
const {launchBrowser}=require('./browser.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
 const {createApp}=await import('../server.js');
 const {loadConfig}=await import('../lib/config.js');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-legal-ui-'));
 const rt=createApp({config:loadConfig({DATA_DIR:dir},dir)});
 const server=await new Promise(r=>{const s=rt.app.listen(0,'127.0.0.1',()=>r(s));});
 const base='http://127.0.0.1:'+server.address().port,browser=await launchBrowser();
 let checks=0;
 const pages=['privacy','terms','about','copyright','security','support','guide'];
 try{
  for(const width of [320,390,1280]){
   const ctx=await browser.newContext({javaScriptEnabled:false,viewport:{width,height:844}});
   const page=await ctx.newPage();
   try{
    for(const name of pages){
     const response=await page.goto(base+'/'+name);
     if(response.status()!==200)throw Error(name+' returned HTTP '+response.status());
     checks++;
     if(!await page.locator('h1').isVisible())throw Error(name+' has no visible heading');
     checks++;
     if(!await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))throw Error(name+' overflows at '+width);
     checks++;
     if(!await page.locator('a[href="/guide"]').first().isVisible())throw Error(name+' is missing the guide link');
     checks++;
     await page.locator('a[href="/terms"]').first().click();
     if(!page.url().endsWith('/terms'))throw Error(name+' cannot navigate to terms');
     checks++;
    }
   }finally{await ctx.close();}
  }
  console.log('Public legal/support/security pages / no JS / mobile-desktop checks:',checks);
 }finally{
  await browser.close();server.closeAllConnections?.();await new Promise(r=>server.close(r));rt.close();fs.rmSync(dir,{recursive:true,force:true});
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
