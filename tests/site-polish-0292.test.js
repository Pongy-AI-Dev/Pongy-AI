import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (file) => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const app = read('public/app.js');
const css = read('public/app.css');
const settings = read('public/settings-panel.js');
const index = read('public/index.html');
const server = read('server.js');
const extensions = read('public/extensions.js');
const interfaceUi = read('public/interface.js');
const startupGuard = read('public/startup-guard.js');
const products = read('public/products.js');
const pongx = read('pongx/bin/pongx.js');

test('sound settings expose one on/off switch, enabled by default', () => {
  assert.match(settings, /soundToggle\.id = "soundEnabled"/);
  assert.match(settings, /localStorage\.getItem\("pongy_sound"\) !== "off"/);
  assert.doesNotMatch(settings, /masterVolume|Master volume|sound-volume-row/);
  assert.match(app, /function soundEnabled\(\)\{try\{return localStorage.getItem\('pongy_sound'\)!=='off'\}/);
});

test('message viewport and long answers fade at their clipped edges', () => {
  assert.match(app, /has-below-content/);
  assert.match(css, /#messages\.has-below-content/);
  assert.match(css, /\.answer-body\.answer-collapsed::after/);
});

test('settings and subscription windows are mutually exclusive and the same panel toggles closed', () => {
  assert.match(index, /id="settingsModal"/);assert.match(index, /id="subModal"/);assert.doesNotMatch(index,/data-stack-group/);
  assert.match(app,/function closeOtherPanels\(except\)/);assert.match(app,/function openPanel\(el\)/);assert.match(app,/restorePanelLayer/);assert.match(app,/PongyModalManager/);
});

test('English and Russian are core languages and untranslated labels fall back to English', () => {
  assert.match(app, /languages=enabled\?LANGS:LANGS\.filter\(function\(l\)\{return l\.code==='en'\|\|l\.code==='ru'\}\)/);
  assert.match(app, /lang:'en'/);
});

test('developer user listing is protected and excludes guest test accounts', () => {
  assert.match(server, /\/api\/admin\/users',auth,developer/);
  assert.match(server, /admin-guest-%@guest\.pongy\.invalid/);
  assert.match(settings, /adminUsers/);
  assert.match(settings, /Retry loading/);
});

test('plugin install opens a directory picker and rejects executable payloads', () => {
  assert.match(extensions, /setAttribute\('webkitdirectory',''\)/);
  assert.match(extensions, /pluginFolderInput\.click\(\)/);
  assert.match(extensions, /\.exe.*\.dll.*\.bat/);
  assert.doesNotMatch(extensions, /function pluginForm\(/);
});

test('Smart PC does not offer a desktop download from its launch action', () => {
  assert.match(products, /launch\.hidden = !active \|\| !native\(\)/);
  assert.match(products, /Open Smart PC/);
  assert.doesNotMatch(products, /Download Pongy Desktop/);
});

test('PongX bounds external requests, DPAPI execution and in-memory chat history', () => {
  assert.match(pongx, /timeout:15000/);
  assert.match(pongx, /AbortSignal\.timeout\(120000\)/);
  assert.match(pongx, /history\.length>40/);
});

test('Smart PC speech respects the selected voice, input language and sound preference', () => {
  const panel = read('public/smart-pc-panel.js');
  assert.match(panel, /pongy_tts_voice:/);
  assert.match(panel, /pongy_speech_language/);
  assert.match(panel, /u\.volume=1/);
  assert.match(panel, /localStorage.getItem\('pongy_sound'\)!=='off'/);
  assert.doesNotMatch(panel, /pongy_volume/);
});

test('sidebar expand arrow and visibility control stay synchronized', () => {
  assert.match(app, /function updateEyeIcon\(\)\{var icon=\$\('eyeIcon'\),mobile=window\.PongyDisplay\?PongyDisplay\.mobile\(\):window\.matchMedia\('\(max-width: 1024px\)'\)\.matches,isHidden=mobile\?/);
  assert.match(app, /updateEyeIcon\(\);renderChats\(\)/);
});

test('chat export remains the only local history action', () => {
  assert.match(index, /id="exportHistory"/);
  assert.doesNotMatch(app, /importHistory|historyImport/i);
});

test('guest settings hide account email, lock nickname and retain sign-out', () => {
  assert.match(app, /if\(email\)\{email\.hidden=guest/);
  assert.match(app, /emailInput\.value=guest\?'':/);
  assert.match(app, /guestDisplayName\(\)/);
  assert.match(app, /function guestDisplayName\(\)\{var names=\{/);
  assert.match(app, /\$\('nickInput'\)\.disabled=true/);assert.match(app, /\$\('nickSave'\)\.hidden=true/);
  assert.match(app, /guest\?\(settings\.nickname\|\|guestDisplayName\(\)\)/);
  assert.match(app, /if\(currentUser&&\(currentUser\.adminGuest\|\|currentUser\.guest\)\)/);
  assert.match(app, /el!==nickRow&&el!==email&&el!==\$\('logoutBtnSettings'\)/);
  assert.match(app, /guestHistoryFromWarning/);
  assert.match(app, /local-history-card/);
});

test('font and accent choices apply across the interface', () => {
  assert.match(app, /var BASIC_FONT_CHOICES=\['Default','Serif','Monospace'\]/);assert.match(app,/var FONT_CHOICES=BASIC_FONT_CHOICES\.concat\(EXTENDED_FONT_CHOICES\)/);
  assert.match(app, /item\.style\.setProperty\('font-family',fontCss\(font\),'important'\)/);
  assert.match(app, /document\.documentElement\.style\.setProperty\('--pongy-font',fontCss\(family\)\)/);
  assert.match(app, /function fontAvailable\(font\)/);assert.match(app, /function loadFontAsset\(font\).*document\.fonts\.load\(spec,sample\).*document\.fonts\.check\(spec,sample\)/);assert.match(app,/Pongy Inter/);assert.match(app,/Pongy Roboto Flex/);assert.match(css,/@font-face\{font-family:"Pongy Inter"/);for(const name of ['inter','roboto-flex','noto-sans','montserrat'])for(const subset of ['cyrillic','latin'])assert.ok(fs.existsSync(new URL('../public/fonts/'+name+'-'+subset+'.woff2',import.meta.url)));
  assert.doesNotMatch(app, /fonts\.googleapis\.com/);
  assert.match(app, /function extendedAppearanceEnabled\(\)\{return settings\.betaFunctions===true&&settings\.betaFeatures&&settings\.betaFeatures\.earlyAccess===true\}/);
  assert.match(app, /\$\('accentPreferenceSetting'\)\.hidden=false/);
  assert.match(app,/legacyAccent=settings\.accentColor/);assert.match(app,/PongyDisplay\?\.hasAccent\?\.\(\)!==true/);
  assert.match(app,/var extended=extendedAppearanceEnabled\(\),colors=extended\?ACCENT_COLORS\.concat\(EXTENDED_ACCENT_COLORS\):ACCENT_COLORS,legacyAccent=settings\.accentColor/);assert.match(app,/PongyDisplay\?\.change\?\.\('accent',color\.id\)/);assert.match(app,/grid\.setAttribute\('aria-disabled','false'\)/);
  assert.match(app, /fontPreferenceSetting'\)\.hidden=false/);
  assert.match(app,/availableFonts=extendedAppearanceEnabled\(\)\?FONT_CHOICES\.slice\(\):BASIC_FONT_CHOICES\.slice\(\)/);
  assert.match(app, /betaFeature:function\(key,value\)/);
  assert.match(startupGuard,/extendedAccents=\['gray','pink','orange','teal','cyan'\]/);assert.match(startupGuard,/if\(earlyAccess\)accents=accents\.concat\(extendedAccents\)/);
  assert.match(index, /startup-guard\.js\?v=[^\"' ]+/);
});

test('expanded composer stays usable for long text and keeps its controls anchored',()=>{assert.match(index,/id="composerExpand"/);assert.match(app,/function resizeComposerInput\(\)/);assert.match(app,/composer-expanded/);assert.match(css,/body\.composer-expanded \.input-box\{align-items:flex-end\}/);assert.match(css,/body\.composer-expanded \.composer-editor #userInput\{max-height:min\(62vh,560px\)/)});
test('short answers are never clipped or faded; only long answers get an expand control',()=>{assert.match(app,/b\.classList\.toggle\('answer-collapsed',!open&&b\.dataset\.answerLong==='true'\)/);assert.match(app,/var isLong=lines\.length>collapseLines;b\.dataset\.answerLong=String\(isLong\)/);assert.match(app,/toggle\.hidden=!isLong;update\(\)/)});
test('voice input reports silence instead of leaving a false listening state',()=>{assert.match(app,/voiceHasSpeech=false/);assert.match(app,/showNoSpeech=!voiceHasSpeech&&!voiceFinishing/);assert.match(app,/showVoiceHelp\('no-speech'\)/)});
test('Default is the standard theme, with Light and Dark as separate options',()=>{assert.match(startupGuard,/root\.dataset\.theme=\['default','light','dark'\]\.includes\(appearance\.theme\)\?appearance\.theme:'default'/);assert.match(server,/theme:\['default','light','dark'\]\.includes\(merged\.theme\)\?merged\.theme:'default'/);assert.match(app,/choices=\[\{k:'default',l:ru\?/);assert.match(app,/\{k:'light',l:ru\?/);assert.match(app,/\{k:'dark',l:ru\?/);assert.match(app,/document\.body\.classList\.remove\('holiday'\)/);assert.doesNotMatch(css,/data-theme=holiday/);});
test('Smart PC shows payment only as the final action and does not display an early unavailable warning',()=>{assert.match(products,/buy\.textContent = current\?\.smart_pc\?\.active \? tr\("Скачать", "Download"\) : tr\("Оплатить", "Pay"\)/);assert.match(products,/buy\.disabled = false/);assert.match(products,/catch \(e\) \{\s*status\.textContent = "";/)});
test('the old always-on duplicate accent palette is removed', () => {
  assert.doesNotMatch(interfaceUi, /interfaceColour|const colours=/);
});
