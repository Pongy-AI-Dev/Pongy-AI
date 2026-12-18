'use strict';
const {launchExtensionContext}=require('./browser.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
 const engine=process.env.BROWSER_ENGINE||'chromium';
 if(engine!=='chromium'){console.log('Focus extension popup UI is Chromium-only; MV3 popup integration skipped for '+engine+'.');return;}
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-focus-popup-'));
 const extension=path.resolve('native/browser-focus');
 const context=await launchExtensionContext(dir,extension);
 let checks=0;const check=(value,message)=>{if(!value)throw Error(message);checks++;};
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  const id=new URL(worker.url()).host;
  const page=await context.newPage();
  await page.goto('chrome-extension://'+id+'/popup.html');
  await page.locator('#enabled').waitFor();
  await page.waitForFunction(()=>{const status=document.querySelector('#status')?.textContent||'';return status!=='Loading setting…'&&status!=='Загружаем настройку…'});
  check((await page.title()).includes('Wake Focus'),'popup title missing');
  check(await page.locator('#enabled').getAttribute('role')==='switch','toggle is not an accessible switch');
  check(await page.locator('#enabled').getAttribute('aria-checked')==='false','new extension must be disabled by default');
  check((await page.locator('#status').innerText()).includes('выключ')||(await page.locator('#status').innerText()).toLowerCase().includes('off'),'initial status does not show disabled state');
  check(await page.locator('#stateBadge').getAttribute('data-state')==='off','initial status badge is incorrect');
  check(await page.locator('#version').innerText()==='v'+JSON.parse(fs.readFileSync('native/browser-focus/manifest.json','utf8')).version,'popup version differs from manifest');
  const rect=await page.locator('body').evaluate(el=>({width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height,scrollWidth:el.scrollWidth}));
  check(rect.width>=320&&rect.width<=420&&rect.scrollWidth<=rect.width+1,'popup dimensions or horizontal overflow are incorrect');
  await page.locator('#enabled').check();
  await page.waitForFunction(()=>document.querySelector('#enabled')?.getAttribute('aria-checked')==='true');
  check(await page.locator('#stateBadge').getAttribute('data-state')==='on','enabled badge did not update');
  const stored=await worker.evaluate(()=>chrome.storage.local.get('enabled'));
  check(stored.enabled===true,'toggle did not persist to extension storage');
  await page.reload();await page.locator('#enabled').waitFor();
  check(await page.locator('#enabled').isChecked(),'saved state was not restored on popup reopen');
  await page.locator('#enabled').uncheck();
  const disabled=await worker.evaluate(()=>chrome.storage.local.get('enabled'));
  check(disabled.enabled===false,'disabling the popup did not persist');
  const source=fs.readFileSync('native/browser-focus/popup.js','utf8');
  for(const locale of ['ru','en','es','de','fr','nl'])check(source.includes(locale+':{'),'popup translation for '+locale+' is missing');
  const manifest=JSON.parse(fs.readFileSync('native/browser-focus/manifest.json','utf8'));
  check(JSON.stringify(manifest.permissions)==='["storage"]','popup update added a broader permission');
  check(!manifest.permissions.includes('tabs')&&!manifest.permissions.includes('activeTab')&&!manifest.permissions.includes('microphone'),'popup must not request broad tab or microphone permissions');
  check(await page.locator('#openSite').getAttribute('href')==='https://pongy-ai.devs.surf/','site link must stay on the configured Pongy origin');
  console.log('Focus extension popup UI assertions passed:',checks);
 }finally{await context.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1});
