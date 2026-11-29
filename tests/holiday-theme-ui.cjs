'use strict';
const {launchBrowser}=require('./browser.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
function colorChannels(value,label){const channels=value.match(/[\d.]+/g);if(!channels||channels.length<3)throw Error('Could not parse '+label+' color: '+value);return channels.map(Number);}
(async()=>{
 const {createApp}=await import('../server.js'),{loadConfig}=await import('../lib/config.js'),{default:bcrypt}=await import('bcryptjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-holiday-ui-'));
 const runtime=createApp({config:loadConfig({DATA_DIR:dir,JWT_SECRET:'holiday-fixture-jwt-'.repeat(4),SESSION_SECRET:'holiday-fixture-session-'.repeat(4)},dir)});
 runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)').run('holiday@example.test',bcrypt.hashSync('fixture-password',4));
 const server=await new Promise(r=>{const s=runtime.app.listen(0,'127.0.0.1',()=>r(s));});
 const browser=await launchBrowser(),page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.locator('#authEmail').fill('holiday@example.test');await page.locator('#authPassword').fill('fixture-password');await page.locator('#authBtn').click();
  await page.waitForFunction(()=>window.PongyAppSession?.user()?.email==='holiday@example.test'&&!document.querySelector('#userInput').disabled);
  await page.locator('#settingsBtn').click();await page.locator('#settingsModal.open').waitFor();
  await page.locator('#settings-tab-interface').click();await page.locator('#betaFunctions').check();await page.waitForFunction(()=>!document.querySelector('#settings-tab-beta').hidden);await page.locator('#settings-tab-beta').click();await page.waitForFunction(()=>!document.querySelector('#betaFeature-earlyAccess').disabled);await page.locator('#betaFeature-earlyAccess').check();
  await page.locator('#settings-tab-interface').click();await page.locator('#accentHue').evaluate(el=>{el.value='52';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});await page.waitForFunction(()=>PongyDisplay.accent()==='custom'&&getComputedStyle(document.body).getPropertyValue('--accent').includes('52'));
  await page.locator('#fontDropdownTrigger').click();await page.waitForFunction(()=>document.querySelectorAll('#fontDropdownMenu .appearance-font-preview[data-available="true"]').length>=2);
  const fontPreview=await page.locator('#fontDropdownMenu .appearance-font-preview').evaluateAll(els=>({samples:els.map(el=>el.textContent),families:new Set(els.map(el=>getComputedStyle(el).fontFamily)).size}));
  if(!fontPreview.samples.some(v=>v.includes('Аа')&&v.includes('Бб'))||fontPreview.families<3)throw Error('font previews do not show Cyrillic samples in distinct font families: '+JSON.stringify(fontPreview));
  await page.locator('#fontDropdownTrigger').click();
  await page.locator('#themeDropdownTrigger').click();await page.locator('#themeDropdownMenu [role=option]').filter({hasText:'Holiday'}).click();
  await page.waitForFunction(()=>document.documentElement.dataset.theme==='holiday');
  const accentState=await page.evaluate(()=>({accent:PongyDisplay.accent(),dataset:document.documentElement.dataset.accent,buttons:Array.from(document.querySelectorAll('#accentGrid .accent-swatch')).map(b=>({disabled:b.disabled,pressed:b.getAttribute('aria-pressed')})),customHidden:document.querySelector('#accentCustomControls').hidden,settings:(()=>{const u=PongyAppSession.user(),p=JSON.parse(localStorage.getItem('pongy_settings_ui:'+u.email)||'{}');return {accent:p.accentColor,custom:!!p.accentCustom}})()}));
  if(accentState.accent!=='default'||accentState.dataset!=='default'||!accentState.buttons.length||accentState.buttons.some(b=>!b.disabled||b.pressed!=='false')||!accentState.customHidden||accentState.settings.accent!=='default'||accentState.settings.custom)throw Error('holiday theme did not clear and disable all accent controls: '+JSON.stringify(accentState));
  const controls=page.locator('#holidayEffectsControls');if(!await controls.isVisible())throw Error('holiday snow controls are not visible in settings');
  const snow=controls.locator('input[type=checkbox]');if(!await snow.isChecked())throw Error('snow should be enabled by default for the holiday theme');
  await page.waitForFunction(()=>{const c=document.getElementById('holidaySnowCanvas');return !!c&&!c.hidden&&c.width>0&&c.height>0;});
  await snow.uncheck();await page.waitForFunction(()=>document.getElementById('holidaySnowCanvas').hidden);
  const intensity=controls.locator('input[type=range]');await intensity.fill('85');if(await controls.locator('output').textContent()!=='85%')throw Error('snow intensity output did not update');
  await snow.check();await page.waitForFunction(()=>!document.getElementById('holidaySnowCanvas').hidden);
  await page.mouse.move(700,300);await page.waitForTimeout(120);await page.mouse.click(700,300);
  const model=await page.locator('#chatModelName').evaluate(el=>({bg:getComputedStyle(el).backgroundColor,border:getComputedStyle(el).borderTopWidth,font:getComputedStyle(el).fontSize}));
  if(model.bg!=='rgba(0, 0, 0, 0)'||model.border!=='0px'||parseFloat(model.font)<14)throw Error('model selector is not a clean, enlarged clickable text label: '+JSON.stringify(model));
  const seam=await page.locator('#inputArea').evaluate(el=>getComputedStyle(el).borderTopWidth);if(seam!=='0px')throw Error('composer top border remains visible in holiday theme: '+seam);
  const rows=await page.evaluate(()=>({chat:getComputedStyle(document.querySelector('#chatList .chat-item')||document.querySelector('#notesList .chat-item')||document.querySelector('#recentList .sb-recent-item')).minHeight,recent:getComputedStyle(document.querySelector('#recentList .sb-recent-item')||document.querySelector('#chatList .chat-item')).minHeight,canvasPointer:getComputedStyle(document.querySelector('#holidaySnowCanvas')).pointerEvents}));
  if(rows.chat!==rows.recent||rows.canvasPointer!=='none')throw Error('sidebar rows are inconsistent or snow canvas intercepts the cursor: '+JSON.stringify(rows));
  await page.locator('#themeDropdownTrigger').hover();await page.waitForTimeout(220);
  const hover=await page.locator('#themeDropdownTrigger').evaluate(el=>({color:getComputedStyle(el).color,bg:getComputedStyle(el).backgroundColor,transition:getComputedStyle(el).transitionDuration}));
  if(hover.color==='rgba(0, 0, 0, 0)'||hover.bg==='rgba(0, 0, 0, 0)'||!hover.transition.includes('0.18s'))throw Error('holiday hover is not soft and visible: '+JSON.stringify(hover));
  const sidebar=await page.locator('#sidebarSections').evaluate(el=>getComputedStyle(el).overflowY);if(!['auto','scroll'].includes(sidebar))throw Error('sidebar navigation is not scrollable');
  await page.locator('#closeSettings').click();await page.locator('#settingsModal').waitFor({state:'hidden'});
  const download=await page.locator('#downloadAppTop').evaluate(el=>({width:el.getBoundingClientRect().width,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,visible:getComputedStyle(el).display!=='none'}));
  if(download.visible&&(download.width<75||download.scrollWidth>download.clientWidth+1))throw Error('topbar download action is clipped: '+JSON.stringify(download));
  for(const selector of ['#newChatBtn','#newNoteBtn']){await page.locator(selector).hover();await page.waitForTimeout(260);const hover=await page.locator(selector).evaluate(el=>({bg:getComputedStyle(el).backgroundColor,image:getComputedStyle(el).backgroundImage,color:getComputedStyle(el).color,transform:getComputedStyle(el).transform}));const bg=colorChannels(hover.bg,selector+' background'),fg=colorChannels(hover.color,selector+' foreground');if(bg.length<3||(bg.length===4&&bg[3]<.9)||hover.image!=='none'||fg.slice(0,3).some(channel=>channel<220))throw Error('holiday button hover loses its fill or readable text: '+selector+' '+JSON.stringify(hover));}
  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(120);
  const header=await page.evaluate(()=>{const a=document.querySelector('#topbar .tb-left').getBoundingClientRect(),b=document.querySelector('#topbar .tb-actions').getBoundingClientRect(),t=document.querySelector('#topbar').getBoundingClientRect(),m=document.querySelector('#chatModelBar').getBoundingClientRect();return {overlap:a.right>b.left+1,stacked:m.top>=t.bottom-1,overflow:document.documentElement.scrollWidth>innerWidth+1};});
  if(header.overlap||!header.stacked||header.overflow)throw Error('mobile header rows overlap or overflow: '+JSON.stringify(header));
  await page.evaluate(()=>{const el=document.createElement('div');el.id='dismissFixture';el.setAttribute('data-dismissible','');el.textContent='Dismiss this notice';document.body.append(el);});await page.locator('#dismissFixture .pongy-dismiss').waitFor({state:'visible'});await page.locator('#dismissFixture .pongy-dismiss').click();if(!await page.locator('#dismissFixture').evaluate(el=>el.hidden))throw Error('guest cannot dismiss a dismissible notice');
  const logo=await page.locator('#logoTop').evaluate(el=>({bg:getComputedStyle(el).backgroundColor,border:getComputedStyle(el).borderTopWidth}));if(logo.bg!=='rgba(0, 0, 0, 0)'||logo.border!=='0px')throw Error('logo still has a surrounding square');
const polish=await page.evaluate(()=>{const colorChannels=value=>{const values=value.match(/[\\d.]+/g);return values?values.map(Number):[];};const buttons=['#newChatBtn','#newNoteBtn'].map(selector=>{const el=document.querySelector(selector),s=getComputedStyle(el);const rgb=colorChannels(s.color,selector+' foreground'),bg=colorChannels(s.backgroundColor,selector+' background');const lum=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4};const L=a=>.2126*lum(a[0])+.7152*lum(a[1])+.0722*lum(a[2]);return {selector,color:s.color,bg:s.backgroundColor,image:s.backgroundImage,contrast:(Math.max(L(rgb),L(bg))+.05)/(Math.min(L(rgb),L(bg))+.05),transition:s.transitionDuration};});const header=document.querySelector('#topbar'),controls=[...header.querySelectorAll('.tb-actions>button')].filter(el=>getComputedStyle(el).display!=='none'),centers=controls.map(el=>{const r=el.getBoundingClientRect();return r.top+r.height/2});return {buttons,headerHeight:header.getBoundingClientRect().height,centerSpread:centers.length?Math.max(...centers)-Math.min(...centers):0,stylesheet:[...document.styleSheets].some(s=>s.href&&s.href.includes('ui-polish.css'))};});
  if(!polish.stylesheet||polish.centerSpread>1.5)throw Error('polished stylesheet missing or topbar controls misaligned: '+JSON.stringify(polish));

  if(polish.buttons.some(b=>b.contrast<4.5||b.bg==='rgba(0, 0, 0, 0)'||b.image!=='none'))throw Error('new chat/note buttons lack contrast or stable fill: '+JSON.stringify(polish));
    if(errors.length)throw Error('browser errors: '+errors.join('; '));
  console.log('Holiday theme UI passed: snow toggle/intensity, canvas, dismissible guest notice, clean model label, composer seam and scrollable sidebar.');
 }finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));runtime.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});