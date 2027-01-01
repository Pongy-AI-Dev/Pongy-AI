'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {launchBrowser}=require('./browser.cjs');
(async()=>{
 const {createApp}=await import('../server.js');
 const {loadConfig}=await import('../lib/config.js');
 const bcrypt=(await import('bcryptjs')).default;
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-appearance-ui-'));
 const runtime=createApp({config:loadConfig({DATA_DIR:dir,JWT_SECRET:'appearance-ui-jwt-'.repeat(4),SESSION_SECRET:'appearance-ui-session-'.repeat(4)},dir)});
 runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)').run('appearance@example.test',bcrypt.hashSync('fixture-password',4));
 const server=await new Promise(resolve=>{const s=runtime.app.listen(0,'127.0.0.1',()=>resolve(s))});
 const browser=await launchBrowser(),context=await browser.newContext({viewport:{width:1280,height:900}}),page=await context.newPage();let checks=0;
 const check=(v,m)=>{if(!v)throw Error(m);checks++};
 async function login(){if(await page.locator('#authScreen.show').count()===0){await page.waitForFunction(()=>!document.querySelector('#userInput').disabled);return;}await page.locator('#authEmail').fill('appearance@example.test');await page.locator('#authPassword').fill('fixture-password');await page.locator('#authBtn').click();await page.waitForFunction(()=>!document.querySelector('#userInput').disabled)}
 async function openInterface(){await page.locator('#settingsBtn').click();await page.locator('#settingsModal.open').waitFor();await page.locator('#settings-tab-interface').click();await page.locator('#themeDropdownTrigger').waitFor()}
 async function chooseTheme(label,value){await page.locator('#themeDropdownTrigger').click();await page.locator('#themeDropdownMenu .appearance-select-option').filter({hasText:label}).click();await page.waitForFunction(v=>document.documentElement.dataset.theme===v,value);check(await page.locator('#themeDropdownValue').textContent()===label,'Theme label was not updated: '+label)}
 try{
  await page.goto('http://127.0.0.1:'+server.address().port);const panelSource=await page.evaluate(async()=>{const el=document.querySelector('script[src*=\"settings-panel\"]');const text=await (await fetch(el.src,{cache:'no-store'})).text();return {src:el.src,updated:text.includes('const soundLabel=node(\"span\"'),snippet:text.slice(text.indexOf('soundTitle.textContent'),text.indexOf('soundTitle.textContent')+220)}});await login();
  await page.locator('#chatModelName').click();await page.locator('#chatModelPopup:not([hidden])').waitFor();
  await page.waitForFunction(()=>{const badges=[...document.querySelectorAll('#chatModelPopup .chat-model-option small')];return badges.length>0&&badges.every(el=>{const rect=el.getBoundingClientRect();return rect.width>=78&&rect.height>=28.5})},{timeout:5000});
  const badgeLayout=await page.locator('#chatModelPopup .chat-model-option small').evaluateAll(elements=>elements.map(el=>{const style=getComputedStyle(el),rect=el.getBoundingClientRect();return {width:rect.width,height:rect.height,minHeight:style.minHeight,lineHeight:parseFloat(style.lineHeight),scrollHeight:el.scrollHeight,text:el.textContent.trim()}}));
  check(badgeLayout.length>0&&badgeLayout.every(item=>item.width>=78&&item.height>=28.5&&item.height<=item.lineHeight*2+10&&item.scrollHeight<=item.lineHeight*2+8),'Model status labels must align and stay within two lines: '+JSON.stringify(badgeLayout));
  const freeTag=badgeLayout.find(item=>/Бесплатная модель|Free model/.test(item.text));check(!!freeTag,'Free model badge is missing');
  const availableThinking=page.locator('.chat-model-thinking-toggle:not(:disabled)').first();check(await availableThinking.count()===1,'At least one available model should expose a thinking-level selector');await availableThinking.click();await page.locator('.chat-model-thinking-menu:not([hidden])').first().waitFor();
  const thinkingLayout=await page.locator('.chat-model-thinking-menu:not([hidden])').first().evaluate(menu=>({width:menu.clientWidth,scroll:menu.scrollWidth,grid:getComputedStyle(menu).gridTemplateColumns,options:[...menu.querySelectorAll('.chat-model-thinking-option')].map(el=>({width:el.getBoundingClientRect().width,scroll:el.scrollWidth,description:el.querySelector('small')?.getBoundingClientRect().height||0,text:el.innerText}))}));
  check(thinkingLayout.width>=200&&thinkingLayout.scroll<=thinkingLayout.width+1&&thinkingLayout.options.every(item=>item.width>0&&item.scroll<=item.width+1&&item.description>=23.5),'Thinking-level options overflow or collapse: '+JSON.stringify(thinkingLayout));
  await page.locator('#chatModelName').click();await page.setViewportSize({width:390,height:844});await page.locator('#chatModelName').click();await page.locator('#chatModelPopup:not([hidden])').waitFor();
  check(await page.locator('#chatModelPopup').evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth),'Model chooser overflows the mobile viewport');await page.locator('#chatModelName').click();await page.setViewportSize({width:1280,height:900});
  check(await page.locator('#aiDisclaimer').evaluate(el=>el.tagName==='A'),'Disclaimer must be a single clickable link');
  check(await page.locator('#aiDisclaimer').getAttribute('href')==='/guide.html','Disclaimer must lead to the Pongy AI documentation');
  check(!(await page.locator('#aiDisclaimer').innerText()).endsWith('.'),'Disclaimer should not end with a period');
  check(await page.locator('.legal-links').count()===0,'Old legal links are still present');
  const footer=await page.locator('#aiDisclaimer').evaluate(el=>({width:el.getBoundingClientRect().width,scrollWidth:el.scrollWidth,text:el.innerText}));
  check(footer.scrollWidth<=footer.width+1,'Disclaimer text overflows its footer');
  await openInterface();
  check(await page.locator('#themeDropdownMenu .appearance-select-option').count()===3,'Theme menu should contain exactly Default, Light and Dark');
  const labels=await page.locator('#themeDropdownMenu .appearance-select-option').allTextContents();
  check(labels.map(x=>x.trim()).join('|')==='Default|Light|Dark','Theme options order/labels are incorrect: '+labels.join(','));
  await chooseTheme('Light','light');check(!(await page.locator('body').evaluate(el=>el.classList.contains('dark'))),'Light theme must not use dark body styling');
  await chooseTheme('Dark','dark');check(await page.locator('body').evaluate(el=>el.classList.contains('dark')),'Dark theme did not activate dark styling');
  await chooseTheme('Default','default');check(!(await page.locator('body').evaluate(el=>el.classList.contains('dark'))),'Default theme should not inherit dark styling');
  await page.locator('#accentPreferenceSetting').waitFor({state:'visible'});
  const swatch=page.locator('#accentGrid .accent-swatch').first();
  check(await swatch.getAttribute('aria-label')==='Pongy AI','First accent must be the Pongy brand swatch');
  check((await swatch.evaluate(el=>getComputedStyle(el).backgroundImage)).includes('linear-gradient'),'Default accent swatch must use the brand gradient');
  const checkboxStyle=await page.evaluate(()=>{const el=document.createElement('input');el.type='checkbox';el.checked=true;el.style.cssText='position:fixed;left:8px;top:8px;z-index:99999;display:inline-grid;width:18px;height:18px;';document.body.append(el);const base=getComputedStyle(el),tick=getComputedStyle(el,'::before'),value={width:base.width,height:base.height,appearance:base.appearance,mask:tick.maskImage,opacity:tick.opacity,bg:base.backgroundColor};el.remove();return value});
  check(checkboxStyle.width==='18px'&&checkboxStyle.height==='18px'&&checkboxStyle.mask!=='none','Checkbox tick/geometry styling was not applied: '+JSON.stringify(checkboxStyle));
  const modeColors=await page.evaluate(()=>['smartBtn','searchBtn'].map(id=>{const el=document.getElementById(id),label=el.querySelector('span'),a=getComputedStyle(label),b=getComputedStyle(el);return {id,text:a.color,background:b.backgroundColor,visibility:a.visibility,opacity:a.opacity}}));
  check(modeColors.every(x=>x.visibility==='visible'&&Number(x.opacity)>.9),'Thinking/Search labels are hidden');
  check(modeColors.every(x=>x.text!==x.background),'Thinking/Search labels do not have sufficient color separation from their button backgrounds');
  const download=await page.locator('#downloadAppTop').evaluate(el=>({rect:el.getBoundingClientRect().toJSON(),client:el.clientWidth,scroll:el.scrollWidth,text:el.innerText}));
  check(download.rect.width>0&&download.rect.height>30,'Download button geometry is invalid');
  check(download.scroll<=download.client+1,'Download button label overflows its button');
  const sound=page.locator('#soundSettings');
  await sound.waitFor();
  
  const arrow=sound.locator(':scope > summary .settings-section-chevron');
  check(await arrow.count()===1,'Sound section must have a chevron');
  const before=await arrow.evaluate(el=>getComputedStyle(el).transform);
  await sound.locator(':scope > summary').click();
  await page.waitForFunction(()=>document.querySelector('#soundSettings').open);
  const after=await arrow.evaluate(el=>getComputedStyle(el).transform);
  check(before!==after,'Sound chevron did not rotate when the section expanded');
  await page.locator('#closeSettings').click();
  await page.reload();await login();await openInterface();
  check(await page.locator('#themeDropdownValue').textContent()==='Default','Default theme was not persisted across reload');
  check(await page.locator('#themeDropdownMenu .appearance-select-option').count()===3,'Three themes disappeared after reload');
  await page.setViewportSize({width:390,height:844});
  check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Appearance/footer layout overflows on mobile');
  console.log('Theme persistence, one-link footer, theme palette, gradient swatch, button readability, sound chevron, checkbox and responsive layout passed:',checks);
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));runtime.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(error=>{console.error(error);process.exitCode=1});
