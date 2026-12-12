'use strict';
const {launchBrowser}=require('./browser.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
 const {createApp}=await import('../server.js'),{loadConfig}=await import('../lib/config.js'),bcrypt=(await import('bcryptjs')).default;
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-settings-nav-'));
 const runtime=createApp({config:loadConfig({DATA_DIR:dir,PONGY_DEVELOPER_EMAILS:'admin@example.test',JWT_SECRET:'navigation-jwt-'.repeat(4),SESSION_SECRET:'navigation-session-'.repeat(4)},dir)});
 runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)').run('admin@example.test',bcrypt.hashSync('fixture-password',4));
 const server=await new Promise(resolve=>{const s=runtime.app.listen(0,'127.0.0.1',()=>resolve(s))});
 const browser=await launchBrowser(),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 const traffic=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().includes('/api/'))traffic.push('REQ '+r.method()+' '+new URL(r.url()).pathname)});page.on('requestfailed',r=>{if(r.url().includes('/api/'))traffic.push('FAIL '+r.method()+' '+new URL(r.url()).pathname+' '+r.failure()?.errorText)});page.on('response',r=>{if(r.url().includes('/api/')){const item='RES '+r.status()+' '+r.request().method()+' '+new URL(r.url()).pathname;traffic.push(item);}});const out=path.resolve('tests/artifacts');fs.mkdirSync(out,{recursive:true});let checks=0;
 function check(value,message){if(!value)throw Error(message);checks++;}
 async function visibleTab(id){return page.locator('#settings-tab-'+id).evaluate(el=>{const r=el.getBoundingClientRect(),rail=el.closest('.settings-tabs').getBoundingClientRect();return r.width>0&&r.left>=rail.left-1&&r.right<=rail.right+1;});}
 try{
  await page.goto('http://127.0.0.1:'+server.address().port);
  check((await page.locator('#sidebar').evaluate(el=>Array.from(el.querySelectorAll('#guideBtn,#sidebarChatsSection,#sidebarNotesSection,#sidebarProjectsSection,#sectionLibrary,#archiveChatsBtn')).map(node=>node.id))).join(',')==='guideBtn,sidebarChatsSection,sidebarNotesSection,sidebarProjectsSection,sectionLibrary,archiveChatsBtn','sidebar navigation order does not match Overview, Chats, Notes, Projects, Library, Archive');
  await page.locator('#authEmail').fill('admin@example.test');await page.locator('#authPassword').fill('fixture-password');await page.locator('#authBtn').click();
  await page.waitForFunction(()=>!document.getElementById('userInput').disabled);
  await page.locator('#settingsBtn').click();await page.waitForFunction(()=>document.querySelector('#settingsModal').classList.contains('open'));
  await page.evaluate(()=>window.PongySettings.openAccount());await page.waitForFunction(()=>document.getElementById('settings-panel-account')&&!document.getElementById('settings-panel-account').hidden);check(await page.locator('#guestAccountStatus').evaluate(el=>getComputedStyle(el).display==='none'&&el.getBoundingClientRect().height===0),'hidden guest-account placeholder leaves an empty block in signed-in settings');
  check(await page.locator('#nickInput').isDisabled(),'nickname field must start inactive');check(await page.locator('#nickSave').isVisible()&&/^(Изменить имя|Edit name)$/.test(await page.locator('#nickSave').getAttribute('aria-label')),'pencil activation control is missing');await page.waitForTimeout(250);
  const pencilGeometry=await page.locator('#nickSave').evaluate(e=>{const b=e.getBoundingClientRect(),s=e.querySelector('svg'),p=s.querySelector('path').getBBox();return {button:[b.width,b.height],icon:[s.getBoundingClientRect().width,s.getBoundingClientRect().height],path:[p.width,p.height],stroke:s.getAttribute('stroke-width')}});
  await page.locator('#nickSave').click();await page.mouse.move(0,0);await page.waitForTimeout(150);const checkGeometry=await page.locator('#nickSave').evaluate(e=>{const b=e.getBoundingClientRect(),s=e.querySelector('svg'),p=s.querySelector('path').getBBox();return {button:[b.width,b.height],icon:[s.getBoundingClientRect().width,s.getBoundingClientRect().height],path:[p.width,p.height],stroke:s.getAttribute('stroke-width')}});check(pencilGeometry.button.every((v,i)=>Math.abs(v-checkGeometry.button[i])<.1)&&pencilGeometry.icon.every((v,i)=>Math.abs(v-checkGeometry.icon[i])<.1)&&pencilGeometry.path.every((v,i)=>Math.abs(v-checkGeometry.path[i])<=2.5)&&pencilGeometry.stroke===checkGeometry.stroke,'pencil and confirmation check have mismatched size/proportions '+JSON.stringify({pencilGeometry,checkGeometry}));check(await page.locator('#nickInput').isEnabled()&&/^(Сохранить имя|Save name)$/.test(await page.locator('#nickSave').getAttribute('aria-label')),'pencil did not activate nickname editing');check(await page.locator('#nickInput').evaluate(e=>e.selectionStart===e.value.length&&e.selectionEnd===e.value.length),'nickname activation must place the caret at the end without selecting the whole value');check(await page.locator('#nickSave').evaluate(e=>{const b=e.getBoundingClientRect(),f=document.querySelector('#nickInput').getBoundingClientRect();return b.left>=f.left&&b.right<=f.right&&b.top>=f.top&&b.bottom<=f.bottom&&e.querySelectorAll('svg').length===1;}),'nickname action icon must be a single aligned control inside the field');
  await page.locator('#nickInput').fill('Pongy QA Name');const nicknameResponse=page.waitForResponse(r=>r.url().endsWith('/api/me')&&r.request().method()==='PUT');await page.locator('#nickSave').click();const savedNickname=await nicknameResponse;check(savedNickname.ok(),'nickname save API failed');check(await page.locator('#nickInput').isDisabled()&&/^(Изменить имя|Edit name)$/.test(await page.locator('#nickSave').getAttribute('aria-label')),'successful save did not return to inactive pencil state');check(runtime.db.prepare('SELECT nickname FROM users WHERE email=?').get('admin@example.test').nickname==='Pongy QA Name','nickname was not persisted by the server');
  await page.locator('#nickSave').click();await page.locator('#nickInput').fill('Discard this edit');await page.keyboard.press('Escape');check(await page.locator('#nickInput').isDisabled()&&await page.locator('#nickInput').inputValue()==='Pongy QA Name','Escape did not discard an unfinished nickname edit');
  const initialFirmwareLoad=page.waitForResponse(response=>response.url().includes('/api/admin/ai-firmware')&&response.request().method()==='GET');
  await page.locator('#settings-tab-developer').click();await initialFirmwareLoad;
  await page.waitForFunction(()=>document.querySelector('#settings-tab-developer').getAttribute('aria-selected')==='true');
  check(await page.locator('#settings-panel-developer').isVisible(),'chat command did not open Developer settings directly');
  const maskPolicy=await page.evaluate(async()=>{const response=await fetch('/api/admin/ai-firmware',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({style:'balanced',discussion:'contextual',maskModels:false})});return response.json();});
  check(maskPolicy.maskModels===true&&await page.locator('#aiFirmwareMaskModels').isDisabled(),'internal model-name masking can be disabled');
  await page.locator('#aiFirmwareStyle').waitFor();await page.waitForFunction(()=>document.querySelector('#aiFirmwareStatus')?.textContent.length>0);
  await page.locator('#settings-tab-main').click();check(await page.locator('#pongyAbout').count()===0,'unrequested product information remains in settings');
  await page.locator('#settings-tab-interface').click();
  check(await page.locator('#accentPreferenceSetting').isVisible(),'five basic accent colors must be available without beta access');
  check(await page.locator('#accentGrid .accent-swatch').count()===5,'basic appearance palette must contain exactly five colors');await page.locator('#accentGrid .accent-swatch[title="Yellow"]').click();await page.waitForFunction(()=>document.documentElement.dataset.accent==='yellow'&&!document.getElementById('displayApplying')&&document.querySelector('#accentGrid .accent-swatch[title="Yellow"]')?.getAttribute('aria-pressed')==='true');check(await page.locator('#accentGrid .accent-swatch[title="Yellow"]').getAttribute('aria-pressed')==='true','yellow accent selection did not persist in the active palette');
  await page.locator('#fontDropdownTrigger').click();check(await page.locator('#fontDropdownMenu [role=option]').count()===3,'three basic font choices must be available without beta access');await page.locator('#fontDropdownMenu [role=option]').filter({hasText:'Serif'}).click();
  await page.locator('#languageDropdownTrigger').click();check(await page.locator('#languageDropdownMenu [role=option]').count()===2,'English and Russian must be available without beta access');await page.locator('#languageDropdownMenu button').filter({hasText:'Русский'}).click();await page.locator('#betaFunctions').check();
  check(await page.locator('#settings-panel-beta').isVisible(),'beta panel not selected');await page.locator('#betaFeature-earlyAccess').check();await page.locator('#settings-tab-interface').click();await page.locator('#languageDropdownTrigger').click();check(await page.locator('#languageDropdownMenu [role=option]').count()>2,'expanded languages should remain available when Beta is enabled');await page.locator('#languageDropdownTrigger').click();await page.locator('#themeDropdownTrigger').click();check(await page.locator('#themeDropdownMenu [role=option]').count()===2,'theme menu must contain only Default and Dark');check((await page.locator('#themeDropdownMenu [role=option]').first().textContent()).trim()==='По умолчанию','standard theme must be labelled По умолчанию');await page.locator('#themeDropdownMenu [role=option]').filter({hasText:'По умолчанию'}).click();await page.waitForFunction(()=>document.documentElement.dataset.theme==='light');
  for(const [name,width,height] of [['desktop',1440,1000],['mobile',390,844],['landscape',844,390]]){
   await page.setViewportSize({width,height});await page.locator('.settings-tabs [aria-selected=true]').focus();await page.keyboard.press('Home');
   await page.waitForFunction(()=>document.querySelector('.settings-tabs').scrollLeft<2);
   check(await visibleTab('main'),name+': keyboard Home leaves the first tab clipped '+JSON.stringify(await page.evaluate(()=>{const e=document.querySelector('#settingsModal>.modal-box'),o=document.getElementById('settingsModal'),t=document.querySelector('.settings-tabs'),r=x=>{const b=x.getBoundingClientRect(),s=getComputedStyle(x);return {rect:[b.x,b.y,b.width,b.height],cssWidth:s.width,maxWidth:s.maxWidth,display:s.display,position:s.position,transform:s.transform,zoom:s.zoom}};return {innerWidth,clientWidth:document.documentElement.clientWidth,visualViewport:window.visualViewport&&{width:visualViewport.width,scale:visualViewport.scale},layout:document.documentElement.dataset.layout,uiScale:getComputedStyle(document.documentElement).getPropertyValue('--ui-scale'),media700:matchMedia('(max-width:700px)').matches,overlay:r(o),modal:r(e),tabs:r(t),meta:document.querySelector('meta[name=viewport]')?.content}})));
   check(await page.locator('.settings-nav-search').isVisible(),name+': settings search is missing');
   check(await page.locator('#settings-tab-main').evaluate(e=>getComputedStyle(e,'::before').content!=='none'&&getComputedStyle(e,'::before').content!=='normal'),name+': sidebar category icon is missing');
   await page.locator('.settings-nav-search').fill('developer');
   await page.waitForFunction(()=>!document.getElementById('settings-tab-main').offsetWidth&&document.getElementById('settings-tab-developer').offsetWidth>0);
   check(await visibleTab('developer'),name+': search does not reveal matching section');
   await page.locator('.settings-nav-search').fill('');
   await page.waitForFunction(()=>document.getElementById('settings-tab-main').offsetWidth>0&&document.getElementById('settings-tab-developer').offsetWidth>0);
   const firmwareLoad=page.waitForResponse(response=>response.url().includes('/api/admin/ai-firmware')&&response.request().method()==='GET');await page.locator('#settings-tab-developer').click();await firmwareLoad;check(await page.locator('#settings-panel-developer').isVisible(),name+': Developer cannot be opened');
   await page.locator('#aiFirmwareStyle').waitFor();await page.waitForFunction(()=>document.querySelector('#aiFirmwareStatus')?.textContent.length>0);await page.waitForFunction(()=>document.querySelector('#aiFirmwareMaskModels')?.checked===true);
   check(await page.locator('#aiFirmwareMaskModels').isChecked(),name+': model masking is not enabled by default');
   await page.locator('#aiFirmwareStyle').selectOption('concise');await page.locator('#aiFirmwareDiscussion').selectOption('academic');
   await page.locator('#aiFirmwareSave').click();await page.getByText('Глобальная прошивка сохранена.',{exact:true}).waitFor({timeout:10000}).catch(()=>page.getByText('Global AI firmware saved.',{exact:true}).waitFor({timeout:10000}));
   const firmware=JSON.parse(runtime.db.prepare('SELECT json FROM ai_firmware WHERE id=1').get().json);
   check(firmware.style==='concise'&&firmware.discussion==='academic'&&firmware.maskModels===true,name+': firmware settings did not persist on the server: '+JSON.stringify(firmware));
   check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+': page overflows horizontally');
   const body=page.locator('#settingsModal .modal-body');
   if(await body.evaluate(e=>e.scrollHeight>e.clientHeight+2)){
    const rect=await body.boundingBox();await page.mouse.move(rect.x+rect.width-20,rect.y+rect.height/2);await page.mouse.wheel(0,900);
    await page.waitForFunction(()=>document.querySelector('#settingsModal .modal-body').scrollTop>0);
    check(true,name+': settings content did not scroll');
   }
   check(await page.locator('.settings-tabs [aria-selected=true]').evaluate(e=>getComputedStyle(e).backgroundColor!=='rgba(0, 0, 0, 0)'),name+': selected navigation item has no active background');
   await page.screenshot({path:out+'/settings-navigation-tabs-'+name+'.png'});
   await page.locator('#adminCheckButton').click();
   await page.waitForFunction(()=>{const e=document.getElementById('adminCheckDialog'),r=e.getBoundingClientRect();return e.open&&Math.abs(r.x+r.width/2-innerWidth/2)<2&&Math.abs(r.y+r.height/2-innerHeight/2)<2;});
   check(await page.locator('#adminCheckDialog').evaluate(e=>e.parentElement===document.body&&e.matches(':modal')),name+': check selector is not in the modal top layer');
   check(await page.locator('#adminCheckDialog').evaluate(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1;}),name+': check dialog escapes viewport');
   await page.evaluate(()=>{const e=document.createElement('div');e.id='fixtureMaximumOverlay';Object.assign(e.style,{position:'fixed',inset:'0',zIndex:'2147483647'});document.body.append(e);});
   check(await page.locator('#adminCheckDialog').evaluate(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),name+': ordinary overlay covers the check dialog');
   await page.locator('#fixtureMaximumOverlay').evaluate(e=>e.remove());
   for(let i=0;i<5;i++)await page.keyboard.press('Tab');
   check(await page.locator('#adminCheckDialog').evaluate(e=>e.contains(document.activeElement)),name+': keyboard focus escapes modal');
   await page.screenshot({path:out+'/settings-navigation-check-'+name+'.png'});
   if(name==='mobile')fs.writeFileSync(out+'/settings-navigation-preview.html',(await page.content()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/(href|src)="\/(?!\/)/g,'$1="file://'+path.resolve('public')+'/'));
   await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.getElementById('adminCheckDialog').open);
   check(await page.locator('#adminCheckButton').evaluate(e=>e===document.activeElement),name+': focus not restored to Check');
   await page.locator('.settings-tabs [aria-selected=true]').focus();await page.keyboard.press('ArrowDown');
   await page.waitForFunction(()=>document.querySelector('.settings-tabs [aria-selected=true]')===document.activeElement);
   check(true,name+': vertical keyboard navigation did not select the next section');
   await page.locator('.settings-tabs [aria-selected=true]').focus();await page.keyboard.press('Home');await page.keyboard.press('End');
   await page.waitForFunction(()=>document.getElementById('settings-tab-developer').getAttribute('aria-selected')==='true');
   check(await visibleTab('developer'),name+': keyboard End does not reveal Developer');
  }
  check(errors.length===0,'browser errors: '+errors.join('; '));console.log('Settings navigation and centered top-layer check UI assertions passed:',checks);
 }catch(e){console.error('navigation network',traffic.slice(-40));console.error('navigation diagnostics',await page.locator('.settings-tabs').evaluate(e=>({scroll:e.scrollLeft,width:e.clientWidth,total:e.scrollWidth,tabs:[...e.querySelectorAll('[role=tab]')].map(t=>({id:t.id,left:t.offsetLeft,selected:t.getAttribute('aria-selected')}))})));await page.screenshot({path:out+'/settings-navigation-failure.png'}).catch(()=>{});throw e;}
 finally{await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));runtime.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
