import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {smartCommand} from '../lib/smart-pc.js';
import {userSiteContext} from '../lib/site-context.js';

const nativeActions=readFileSync(new URL('../native/windows/smart-pc-actions.h',import.meta.url),'utf8');
const server=readFileSync(new URL('../server.js',import.meta.url),'utf8');

test('Smart PC recognizes the supported Windows app launch commands',()=>{
 assert.deepEqual(smartCommand('Открой настройки'),{kind:'open',value:'settings'});
 assert.deepEqual(smartCommand('Открой диспетчер задач'),{kind:'open',value:'task_manager'});
 assert.deepEqual(smartCommand('Запусти Paint'),{kind:'open',value:'paint'});
 assert.deepEqual(smartCommand('Открой браузер'),{kind:'open',value:'browser'});
 assert.deepEqual(smartCommand('Открой калькулятор'),{kind:'open',value:'calculator'});
});

test('Smart PC recognizes volume, media and show-desktop commands',()=>{
 assert.deepEqual(smartCommand('Сделай звук тише'),{kind:'volume',value:'down'});
 assert.deepEqual(smartCommand('Выключи звук'),{kind:'volume',value:'mute'});
 assert.deepEqual(smartCommand('Следующий трек'),{kind:'media',value:'next'});
 assert.deepEqual(smartCommand('Пауза'),{kind:'media',value:'play_pause'});
 assert.deepEqual(smartCommand('Покажи рабочий стол'),{kind:'window',value:'show_desktop'});
});

test('Smart PC rejects arbitrary paths and does not treat questions as commands',()=>{
 assert.deepEqual(smartCommand('Открой C:\\Users\\Public'),{kind:'unsupported',value:'automation'});
 assert.equal(smartCommand('Как открыть настройки?'),null);
 assert.equal(smartCommand(''),null);
 assert.equal(smartCommand('x'.repeat(2001)),null);
});

test('only the separate native Smart PC chat receives its bounded computer capability context',()=>{
 const context=userSiteContext({}, {}, {chatId:'smart-pc',siteContext:{nativeApp:true,deviceAccessMode:'ask'}});
 assert.equal(context.smartPC.available,true);
 assert.equal(context.smartPC.voiceInput,true);
 assert.equal(context.smartPC.voiceResponses,true);
 assert.equal(context.deviceAccess.commandsAllowed,true);
 assert.equal(context.deviceAccess.wholeDeviceAccess,false);
 const ordinary=userSiteContext({}, {}, {chatId:'regular-chat',siteContext:{nativeApp:true}});
 assert.equal(ordinary.smartPC,null);
 assert.equal(ordinary.deviceAccess.commandsAllowed,false);
});

test('server lease validation and Windows native host share the same bounded action allowlist',()=>{
 for(const value of ['settings','paint','task_manager','browser']) {
  assert.ok(server.includes(value));
  assert.ok(nativeActions.includes(value));
 }
 for(const value of ['show_desktop','play_pause','next','previous']) {
  assert.ok(server.includes(value));
  assert.ok(nativeActions.includes(value));
 }
 assert.match(nativeActions,/SendInput/);
 assert.doesNotMatch(nativeActions,/CreateProcess|system\s*\(/);
});

test('Smart PC understands natural polite variants for supported commands',()=>{
 assert.deepEqual(smartCommand('Пожалуйста, открой мне калькулятор'),{kind:'open',value:'calculator'});
 assert.deepEqual(smartCommand('Запусти Хром'),{kind:'open',value:'browser'});
 assert.deepEqual(smartCommand('Открой диспетчер задач Windows'),{kind:'open',value:'task_manager'});
 assert.deepEqual(smartCommand('Сделай звук громче'),{kind:'volume',value:'up'});
 assert.deepEqual(smartCommand('Сделай экран ярче'),{kind:'brightness',value:'up'});
 assert.deepEqual(smartCommand('Сверни окна'),{kind:'window',value:'show_desktop'});
});

test('Smart PC labels unsupported PC automation instead of treating it as ordinary chat',()=>{
 assert.deepEqual(smartCommand('Открой панель управления'),{kind:'unsupported',value:'automation'});
 assert.deepEqual(smartCommand('Удали файл из загрузок'),{kind:'unsupported',value:'automation'});
});

test('Smart PC chat receives explicit bounded Windows capability guidance',()=>{
 assert.match(server,/Smart PC mode: you are running inside the separate compact Windows assistant/);
 assert.match(server,/Every native action requires the configured Windows consent flow/);
});
