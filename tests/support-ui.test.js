import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const app=read('public/app.js'),html=read('public/index.html'),css=read('public/app.css'),chatRefresh=read('public/chat-refresh.css'),uiFixes=read('public/ui-fixes-2026-12-16.css'),support=read('public/support-chat.js'),downloads=read('public/downloads.js'),server=read('server.js'),store=read('lib/support-chat.js');

test('model picker uses the branded names and gates Plasmon to verified developers',()=>{
 for(const name of ['Pongy 1.9 Boson','Pongy 2 Lattice','Pongy 2.1 Flux','Pongy 2.1.5 Photon','Pongy 2.2 Plasmon','Pongy 2.3'])assert.ok(app.includes(name));
 assert.match(app,/agentRouteAvailable/);assert.match(app,/agentStatusLabel/);
 assert.ok(server.includes("req.body?.siteContext?.selectedModel==='plasmon'&&!req.user.developer"));
 assert.match(app,/function agentName\(a\)\{return a\.name/);
 assert.match(app,/subscriptionExpiryTimer=setTimeout/);assert.match(app,/function renderChatModelSelector/);
});
test('thinking picker controls reasoning levels independently from model choice',()=>{
 assert.match(app,/REASONING_STOPS=\['low','medium','high','extra_high','ultra','max'\]/);assert.match(app,/function reasoningSliderMarkup\(agentId,mode,disabled\)/);
 assert.ok(app.includes("authText('Модель: ','Model: ')+modelLabel"));
 assert.match(app,/preferredModel/);assert.match(app,/state\.thinkingByAgent\[agentId\]=id/);
});
test('accent choice changes logo treatment and footer spacing is compact',()=>{
 for(const accent of ['yellow','red','green','blue'])assert.match(css,new RegExp('data-accent='+accent));
 for(const accent of ['gray','pink','orange','teal','cyan'])assert.match(css,new RegExp('data-accent='+accent));
 assert.match(css,/\.footer-text[^}]*margin-top:calc\(4px/);assert.match(css,/\.legal-links[^}]*font-size:10\.5px/);
});
test('modal ownership, independent workspaces and compact rail have regression guards',()=>{
 assert.match(app,/PongyModalManager/);assert.match(app,/dialog\[open\]/);assert.match(app,/function resetSidebarSearch/);
 assert.doesNotMatch(html,/class="workspace-tabs"/);assert.match(uiFixes,/body\.collapsed #sidebar/);
 assert.match(uiFixes,/direct-support-modes/);assert.match(uiFixes,/mcp-connection-card/);assert.match(uiFixes,/local-history-card/);
});
test('direct support and download controls use the responsive icon-only toolbar layout',()=>{
 for(const id of ['directSupportLauncher','directSupportPanel','directSupportModes','directSupportBack','directSupportPaperclip','directSupportReport'])assert.ok(html.includes(id));
 assert.match(html,/data-mode="developer"/);assert.match(support,/function placeLauncher\(\)/);
 assert.match(support,/matchMedia\('\(max-width:700px\)'\)/);assert.match(support,/topbarActions/);
 assert.match(support,/addEventListener\('resize',placeLauncher/);assert.match(downloads,/function syncToolbarDownload\(\)/);
 assert.match(downloads,/addEventListener\('resize',syncToolbarDownload/);
 assert.match(downloads,/style\.setProperty\(entry\[0\],entry\[1\],'important'\)/);
 assert.match(downloads,/if\(!client\)\{[^}]*syncToolbarDownload\(\);return;\}/s);
 assert.match(html,/downloads\.js\?v=0\.29\.6-native-update1/);
 assert.match(chatRefresh,/@media\(max-width:700px\)/);assert.match(uiFixes,/#topbar \.tb-actions>#directSupportLauncher/);
 assert.match(uiFixes,/#topbar \.tb-actions>#downloadAppTop/);assert.match(uiFixes,/font-size:0!important/);
 assert.match(chatRefresh,/body:has\(#voiceMeter/);assert.match(chatRefresh,/body:has\(#workspacePreview:not\(\[hidden\]\)\)/);
 assert.match(chatRefresh,/body\.preview-open #workspacePreview\{pointer-events:auto!important\}/);
 assert.match(support,/bubble\.textContent=m\.body/);assert.match(support,/navigator\.clipboard/);
});
test('support chat endpoints enforce account ownership and developer-only reply permissions',()=>{
 assert.match(server,/\/api\/support\/conversations\/:id\/messages/);
 assert.match(server,/\/api\/admin\/support\/conversations\/:id\/messages',auth,developer/);
 assert.match(store,/AES-256-GCM|aes-256-gcm/);assert.match(store,/encrypt\(body\)/);assert.match(server,/moderation_notifications/);
});

test('the sign-in and settings UI expose only the official support email',()=>{
 assert.ok(html.includes('mailto:pongy.support@gmail.com'));
 assert.ok(html.includes('<div class="support-email">pongy.support@gmail.com</div>'));
 assert.equal(html.split('pongy.support@gmail.com').length-1,3);
 assert.ok(!html.includes('support@pongy' + '.ai'));
 assert.ok(app.includes('mailto:pongy.support@gmail.com'));
 assert.ok(app.includes("var supportEmails=['pongy.support@gmail.com'];"));
 assert.ok(!app.includes('support@pongy' + '.ai'));
 assert.ok(!app.includes(['pongy.suppot','gmail.com'].join('@')));
});
