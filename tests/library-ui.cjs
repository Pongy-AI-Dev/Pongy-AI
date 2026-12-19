'use strict';
const {launchBrowser}=require('./browser.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
 const {createApp}=await import('../server.js'),{loadConfig}=await import('../lib/config.js'),bcrypt=(await import('bcryptjs')).default;
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-library-workspace-'));
 const runtime=createApp({config:loadConfig({DATA_DIR:dir,JWT_SECRET:'library-workspace-jwt-'.repeat(4),SESSION_SECRET:'library-workspace-session-'.repeat(4)},dir)});
 runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)').run('library@example.test',bcrypt.hashSync('fixture-password',4));
 const now=Date.now(),pixel='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC9sAAAAASUVORK5CYII=';
 const files=[
  {id:'library-alpha',name:'Algebra notes.txt',mime:'text/plain',bytes:1200,text:'quadratic equations and roots',base64:Buffer.from('quadratic equations and roots').toString('base64'),analysisKind:'text',analysisComplete:true,editable:true,updated_at:now-5000},
  {id:'library-beta',name:'Beta design.pdf',mime:'application/pdf',bytes:5000,text:'wireframe and design system',base64:Buffer.from('fixture pdf').toString('base64'),analysisKind:'document',analysisComplete:true,editable:false,updated_at:now-4000},
  {id:'library-gamma',name:'Gamma science.txt',mime:'text/plain',bytes:900,text:'science experiment notes',base64:Buffer.from('science experiment notes').toString('base64'),analysisKind:'text',analysisComplete:true,editable:true,updated_at:now-3000},
  {id:'old-unused',name:'Old unused notes.txt',mime:'text/plain',bytes:128,text:'old unused',base64:Buffer.from('old unused').toString('base64'),analysisKind:'text',analysisComplete:true,editable:true,updated_at:now-120*86400000},
  {id:'library-image',name:'Reference image.png',mime:'image/png',bytes:68,image:true,base64:pixel,analysisKind:'image',analysisComplete:true,editable:false,updated_at:now-1000}
 ];
 for(const f of files)runtime.db.prepare('INSERT INTO files VALUES(?,?,?)').run(f.id,1,JSON.stringify(f));
 const server=await new Promise(resolve=>{const s=runtime.app.listen(0,'127.0.0.1',()=>resolve(s))});
 const base='http://127.0.0.1:'+server.address().port,browser=await launchBrowser(),context=await browser.newContext({viewport:{width:1280,height:900}}),page=await context.newPage();let count=0;
 const check=(v,m)=>{if(!v)throw Error(m);count++};
 async function login(){await page.locator('#authScreen.show').waitFor();await page.locator('#authEmail').fill('library@example.test');await page.locator('#authPassword').fill('fixture-password');await page.locator('#authBtn').click();await page.waitForFunction(()=>!document.querySelector('#userInput').disabled)}
 try{
  await page.goto(base);await login();
  const seeded=await page.evaluate(async()=>fetch('/api/library',{method:'PUT',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({fileId:'library-image',name:'Reference image.png',description:'Pinned visual reference',folder:'References',tags:['reference']})}).then(response=>response.ok));
  check(seeded,'Reference fixture should be saved through the Library API');
  await page.locator('#sectionLibrary').click();
  await page.locator('#libraryPage:not([hidden])').waitFor();
  await page.locator('#workspaceLibrarySearch').waitFor();
  await page.waitForFunction(()=>document.querySelectorAll('.library-file-card').length===5);
  check(await page.locator('#workspaceModal.open').count()===0,'Library should not open as an overlay modal');
  check(await page.locator('#sidebar').evaluate(el=>el.getBoundingClientRect().width>100),'Sidebar should remain visible while Library is open');
  check(await page.locator('.library-file-card').count()===5,'Library must include every uploaded chat file');
  check(await page.locator('.library-category-tabs').count()===1,'Library should show the five main categories');
  check(await page.locator('.library-category-tab').count()===5,'Library categories should include Recommended, Favorites, Folders, Images and All');
  check(await page.locator('#libraryReferences .library-reference-card').count()===1,'Saved reference images should appear in the References strip');
  check(await page.locator('.workspace-cleanup').count()===0,'Library should not show a file-maintenance admin panel');
  await page.locator('#workspaceLibrarySearch').fill('quadratic');
  check(await page.locator('.library-file-card').count()===1,'Search should match file content/excerpts');
  check((await page.locator('.library-file-name').first().textContent()).includes('Algebra notes'),'Search returned the wrong file');
  await page.locator('#workspaceLibrarySearch').fill('');
  const beta=page.locator('.library-file-card[data-file-id="library-beta"]');
  await beta.locator('.library-favorite').click();
  await page.locator('.library-category-tab[data-tab="favorites"]').click();
  check(await page.locator('.library-file-card').count()===1,'Favorites tab should filter to favourited files');
  await page.locator('.library-category-tab[data-tab="all"]').click();
  page.once('dialog',dialog=>dialog.accept('School'));
  await beta.locator('.library-card-menu-toggle').click();
  await beta.locator('.library-menu-item').filter({hasText:'Move to folder'}).click();
  await page.locator('.library-category-tab[data-tab="folders"]').click();
  check(await page.locator('.library-folder-card').count()===2,'Folders tab should show saved folders');
  await page.locator('.library-folder-card').filter({hasText:'School'}).click();
  check(await page.locator('.library-file-card[data-file-id="library-beta"]').count()===1,'Opening a folder should filter files to that folder');
  await page.locator('.library-folder-crumb button').click();
  await page.locator('.library-category-tab[data-tab="all"]').click();
  const imageCard=page.locator('.library-file-card[data-file-id="library-image"]');
  page.once('dialog',dialog=>dialog.accept('Z Reference image.png'));
  await imageCard.locator('.library-card-menu-toggle').click();
  await imageCard.locator('.library-menu-item').filter({hasText:'Rename'}).click();
  await page.waitForFunction(()=>document.querySelector('.library-file-card[data-file-id="library-image"] .library-file-name')?.textContent.includes('Z Reference image'));
  check((await imageCard.locator('.library-file-name').textContent()).includes('Z Reference image'),'Rename should persist the Library display title');
  await page.locator('#workspaceLibraryType').selectOption('image');
  check(await page.locator('.library-file-card').count()===1,'Image filter should isolate uploaded images');
  check(await page.locator('.library-file-card').first().getAttribute('data-file-id')==='library-image','Image filter returned the wrong file');
  await page.locator('#workspaceLibraryType').selectOption('all');
  await page.locator('#workspaceLibrarySort').selectOption('name');
  const sorted=await page.locator('.library-file-name').allTextContents();
  check(sorted[0]==='Algebra notes.txt','Alphabetical sorting should start with Algebra notes');
  await page.locator('#libraryViewToggle').click();
  check(await page.locator('.library-grid').getAttribute('data-layout')==='list','List view toggle did not change the layout');
  await page.locator('#libraryViewToggle').click();
  check(await page.locator('.library-grid').getAttribute('data-layout')==='grid','Grid view toggle did not restore the layout');
  const alpha=page.locator('.library-file-card[data-file-id="library-alpha"]');
  await alpha.locator('.library-open-file').click();
  await page.locator('#workspacePreview:not([hidden])').waitFor();
  check(await page.locator('#previewTitle').textContent().then(v=>v.includes('Algebra notes')),'Open action did not display the file preview');
  await page.locator('#previewClose').click();
  page.once('dialog',dialog=>dialog.accept());
  const old=page.locator('.library-file-card[data-file-id="old-unused"]');
  await old.locator('.library-card-menu-toggle').click();
  await old.locator('.library-trash-file').click();
  await old.waitFor({state:'detached'});
  check(await page.locator('.library-file-card').count()===4,'Move to Trash should remove the file from the active Library');
  await page.locator('#libraryTrashToggle').click();
  await page.waitForFunction(()=>document.querySelectorAll('.library-file-card').length===1);
  check((await page.locator('.library-file-card').first().innerText()).includes('Old unused notes.txt'),'Trash should contain the removed file');
  await page.locator('.library-restore-file').click();
  await page.waitForFunction(()=>document.querySelectorAll('.library-file-card').length===0);
  await page.locator('#libraryTrashToggle').click();
  await page.waitForFunction(()=>document.querySelectorAll('.library-file-card').length===5);
  check(await page.locator('.library-file-card').count()===5,'Restored file should return to the active Library');
  await page.locator('#sectionProjects').click();
  await page.locator('#workspaceModal.open').waitFor();
  check(await page.locator('#libraryPage:not([hidden])').count()===0,'Opening Projects should leave the Library screen');
  await page.locator('#workspaceClose').click();
  await page.locator('#sectionLibrary').click();
  await page.locator('#libraryPage:not([hidden])').waitFor();
  await page.setViewportSize({width:390,height:844});
  check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Library layout overflows on a mobile viewport');
  await page.setViewportSize({width:1280,height:900});
  console.log('Library redesign passed: category tabs, reference strip, favorites, folder management, rename, search, filters, sorting, grid/list, preview, Trash/restore and responsive layout:',count,'assertions');
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));runtime.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(error=>{console.error(error);process.exitCode=1});
