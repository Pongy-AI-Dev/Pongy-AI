import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = path => fs.readFileSync(new URL('../'+path,import.meta.url),'utf8');
const html=read('public/index.html'),app=read('public/app.js'),smart=read('public/smart-pc-panel.js'),native=read('native/windows/launcher.cpp'),smartNative=read('native/windows/smart-pc-windows.h'),site=read('lib/site-context.js');

test('desktop-only composer access control is placed next to attachments and exposes exactly three modes',()=>{
 const plus=html.indexOf('id="attachBtn"'),mode=html.indexOf('id="deviceAccessModeBtn"'),menu=html.indexOf('id="deviceAccessModeMenu"');
 assert.ok(plus>=0&&mode>=0&&mode<plus&&menu>plus);
 assert.match(html,/data-access-mode="ask"/);
 assert.match(html,/data-access-mode="allow"/);
 assert.match(html,/data-access-mode="full"/);
 assert.match(html,/<strong>Всегда спрашивать<\/strong>/);
 assert.match(html,/<strong>Разрешать частично<\/strong>/);
 assert.match(html,/<strong>Полный доступ<\/strong>/);
 assert.match(html,/безопасные поддерживаемые действия разрешать автоматически; остальные подтверждать/i);
 assert.match(app,/allow:authText\('Разрешать частично','Allow partially'\)/);
 assert.match(app,/full:authText\('Все поддерживаемые действия Pongy/);
 assert.match(app,/window\.PongyNative\?\.platform==='windows'/);
 assert.match(app,/pongy_device_access_mode:/);
});
test('access mode changes native action behavior and is sent as context',()=>{
 assert.match(app,/deviceAccessMode:deviceAccessMode/);
 assert.match(app,/deviceAccessMode==='full'\|\|deviceAccessMode==='allow'&&value\.app!=='explorer'/);
 assert.match(app,/showConfirm\(authText\('Действие Windows'/);
});
test('Smart PC asks for consent on each actual native action in ask mode, not for ordinary AI chat',()=>{
 const send=smart.slice(smart.indexOf('async function send('),smart.indexOf('function listen('));
 assert.ok(send.indexOf("api('/api/smart-pc/command'")<send.indexOf("bridgeWait('smart-consent'"));
 assert.match(send,/if\(mode==='ask'\|\|!consent\)/);
 assert.match(send,/if\(accessMode\(\)==='ask'\)consent=false/);
});
test('Smart PC shares the live model and reasoning choice and falls back when Plus expires',()=>{
 assert.ok(smart.includes('function modelContext()'));
 assert.ok(smart.includes("localStorage.getItem('pongy_settings_ui')"));
 assert.ok(smart.includes("if(selectedModel==='extra')selectedModel='standard'"));
 assert.ok(smart.includes("if(reasoningLevel==='extra')reasoningLevel='high'"));
 assert.ok(smart.includes('siteContext:{nativeApp:true,smartPC:true,...modelContext()}'));
});

test('Smart PC receives immediate account product changes across windows and coalesces refreshes',()=>{
 assert.ok(app.includes("localStorage.setItem('pongy_products_revision'"));
 assert.match(smart,/addEventListener\('storage',e=>\{if\(e\.key==='pongy_products_revision'\)\{void refresh\(\);return;/);
 assert.ok(smart.includes('if(refreshing){refreshAgain=true;return;}'));
 assert.ok(smart.includes('if(refreshAgain){refreshAgain=false;void refresh();}'));
});

test('session loss and network loss stop Smart PC immediately and require explicit re-enable',()=>{
 assert.match(app,/window\.PongyDesktop\?\.stopSmartPC\?\.\(\)/);
 assert.match(smart,/function endSession\(\)/);
 assert.match(smart,/e\.key==='pongy_authenticated'&&e\.newValue===null/);
 assert.match(smart,/e\.key==='pongy_cached_user'/);
 assert.match(smart,/addEventListener\('offline'/);
 assert.match(smart,/addEventListener\('online'/);
 assert.match(smart,/poll=setInterval\(refresh,5000\)/);
});

test('Smart PC is a compact separate panel with voice and local settings controls',()=>{const html=read('public/smart-pc.html');for(const id of ['pcSettings','pcSettingsPanel','pcWakeToggle','pcSpeakToggle','pcAccessMode'])assert.ok(html.includes('id="'+id+'"'));assert.match(smart,/function setWakeEnabled\(value\)/);assert.match(smart,/pongy_smart_pc_speak/);assert.match(smartNative,/MulDiv\(360/);assert.match(smartNative,/MulDiv\(560/);assert.match(smartNative,/CreateWindowExW\(WS_EX_TOOLWINDOW/);assert.match(smartNative,/smart-pc\.html/);});
test('native permission prompt distinguishes ask, allow and full while keeping the built-in action boundary',()=>{
 assert.match(native,/message\.rfind\(consentPrefix,0\)==0/);
 assert.match(native,/mode==L":ask"/);
 assert.match(native,/mode==L":full"/);
 assert.match(native,/unrestricted disk access/);
 assert.match(site,/wholeDeviceAccess:false,commandsAllowed:smartPC/);assert.match(site,/voiceInput:true,voiceResponses:true/);
 assert.match(site,/arbitrary shell commands/);
});
