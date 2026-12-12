import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=(p)=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const app=read('public/app.js'),display=read('public/display.js'),css=read('public/app.css'),refresh=read('public/chat-refresh.css'),html=read('public/index.html'),startup=read('public/startup-guard.js'),server=read('server.js'),site=read('lib/site-context.js'),ai=read('lib/ai.js');
import {requestProfile} from '../lib/model-policy.js';
test('Default is the standard theme and legacy seasonal preferences migrate to it',()=>{
 assert.match(app,/theme:'light'/);
 assert.match(startup,/root\.dataset\.theme=appearance\.theme==='dark'\?'dark':'light'/);
 assert.match(app,/choices=\[\{k:'light',l:settings\.lang==='ru'\?'По умолчанию':\(tt\.light\|\|'Default'\)\},\{k:'dark',l:tt\.dark\|\|'Dark'\}\]/);
 assert.match(app,/document\.body\.classList\.remove\('holiday'\)/);
 assert.match(app,/!\['light','dark'\]\.includes\(settings\.theme\)/);
 assert.match(app,/action==='set_theme'&&\['dark','light'\]\.indexOf\(value\)!==-1/);
 assert.match(app,/T\.en\.light="Default";T\.ru\.light="По умолчанию"/);
 assert.doesNotMatch(css,/html\[data-theme=holiday\]/);
 assert.doesNotMatch(html,/holiday-effects\.js/);
 assert.match(server,/theme:merged\.theme==='dark'\?'dark':'light'/);
 assert.match(site,/set_theme:\['dark','light'\]/);
});
test('five core preset colors persist locally and three core fonts are available outside beta',()=>{
 assert.match(app,/\$\('accentPreferenceSetting'\)\.hidden=false/);
 assert.match(app,/var extended=extendedAppearanceEnabled\(\),colors=extended\?ACCENT_COLORS\.concat\(EXTENDED_ACCENT_COLORS\):ACCENT_COLORS,legacyAccent=settings\.accentColor/);assert.match(app,/PongyDisplay\?\.hasAccent\?\.\(\)!==true/);assert.match(display,/hasAccent:\(\)=>accentStored,setAccent/);
 assert.match(app,/function extendedAppearanceEnabled\(\)\{return settings\.betaFunctions===true&&settings\.betaFeatures&&settings\.betaFeatures\.earlyAccess===true\}/);
 assert.doesNotMatch(html,/accentCustomControls|accentHue|accentSaturation|accentLightness/);\n assert.match(display,/localStorage\.setItem\(key,JSON\.stringify\(prefs\)\)/);\n assert.match(app,/PongyDisplay\?\.change\?\.\('accent',color\.id\)/);\n assert.match(app,/\$\('fontPreferenceSetting'\)\.hidden=false/);
 assert.match(startup,/var accents=\['default','yellow','red','green','blue'\],extendedAccents=\['gray','pink','orange','teal','cyan'\],earlyAccess=appearance\.betaFunctions===true&&appearance\.betaFeatures&&appearance\.betaFeatures\.earlyAccess===true/);assert.match(startup,/if\(earlyAccess\)accents=accents\.concat\(extendedAccents\)/);assert.match(startup,/root\.dataset\.accent=accents\.includes\(display\.accent\)\?display\.accent:'default'/);
});
test('guest users can dismiss generated suggestions without applying them',()=>{
 assert.match(app,/proposal\.dismissed\|\|!siteActionLabel/);assert.match(app,/proposal\.dismissed=true;var chat=chats\.find/);assert.match(app,/site-proposal-dismiss/);assert.match(css,/body\.guest-mode :is\(\.pongy-dismiss,\.site-proposal-dismiss\)/);
});
test('composer seams, sidebar overflow, model text and API checkboxes are aligned',()=>{
 assert.match(css,/#inputArea:has\(#slowdownNotice/);assert.match(css,/#sidebarSections,.sb-sections\{flex:1 1 auto/);assert.match(css,/#chatModelName:hover,#chatModelName\[aria-expanded=true\]\{background:transparent/);assert.match(css,/#settingsModal \.settings-section input\[type=checkbox\]:not\(\.display-switch\)/);
});
test('all brand placements use the same original mark without a square tile',()=>{
 assert.match(css,/mask:url\('\/app-logo-192\.png'\)/);assert.match(refresh,/#logoTop\{width:32px!important;height:32px!important/);assert.match(refresh,/#authLogo img,.big-logo \.welcome-icon\{opacity:1!important/);assert.match(refresh,/box-shadow:none!important/);
});
test('Thinking toggle stays above the composer; per-model thinking lives in the sidebar model menu and multi-agent routing is automatic',()=>{
 assert.match(html,/<div class="modes">[\s\S]*?<button class="mode-btn active" id="smartBtn"/);
 assert.doesNotMatch(html,/<div id="chatModelBar" class="chat-model-bar">\s*<button class="mode-btn active" id="smartBtn"/);
 assert.match(html,/<button id="chatModelName"/);assert.match(app,/chat-model-thinking-toggle/);assert.match(app,/dataset\.thinking=th\.id/);
 assert.doesNotMatch(html,/multiAgentBtn|multiAgentLabel/);assert.doesNotMatch(app,/multiAgent/);
 assert.match(ai,/multiAgentRequested=shouldUseMultiAgent\(profile,lastUserText\)/);
 assert.equal(requestProfile([{role:'user',content:'Сравни три архитектуры и подготовь подробный анализ рисков'}]),'complex');
 assert.equal(requestProfile([{role:'user',content:'Research and compare these approaches'}]),'complex');
});

test('core and expanded accent colors have readable contrast and matching styles',()=>{
 assert.match(css,/html\[data-accent=yellow\] body\{--accent:#8a6200/);
 assert.match(css,/--accent:#595bd5;--accent-h:#4b4dc4;--accent-rgb:89,91,213/);
 assert.ok(['gray','pink','orange','teal','cyan'].every(color=>css.includes('html[data-accent='+color+']')));
});
