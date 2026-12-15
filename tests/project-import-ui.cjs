'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {launchBrowser}=require('./browser.cjs');
(async()=>{
 const {createApp}=await import('../server.js');
 const {loadConfig}=await import('../lib/config.js');
 const bcrypt=(await import('bcryptjs')).default;
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-project-import-'));
 const source=path.join(dir,'source');fs.mkdirSync(path.join(source,'assets'),{recursive:true});fs.mkdirSync(path.join(source,'docs'),{recursive:true});
 fs.writeFileSync(path.join(source,'assets','logo.txt'),'asset-logo-content');fs.writeFileSync(path.join(source,'docs','logo.txt'),'document-logo-content');
 const runtime=createApp({config:loadConfig({DATA_DIR:path.join(dir,'data'),JWT_SECRET:'project-import-jwt-'.repeat(4),SESSION_SECRET:'project-import-session-'.repeat(4)},path.join(dir,'data'))});
 runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)').run('project-import@example.test',bcrypt.hashSync('fixture-password',4));
 const server=await new Promise(resolve=>{const s=runtime.app.listen(0,'127.0.0.1',()=>resolve(s));});
 const browser=await launchBrowser(),context=await browser.newContext({viewport:{width:1280,height:900}}),page=await context.newPage(),errors=[],traffic=[];let checks=0;page.on('request',r=>{if(r.url().includes('/api/'))traffic.push('REQ '+r.method()+' '+new URL(r.url()).pathname)});page.on('response',r=>{if(r.url().includes('/api/'))traffic.push('RES '+r.status()+' '+r.request().method()+' '+new URL(r.url()).pathname)});
 page.on('pageerror',error=>errors.push(error.message));
 const check=(value,message)=>{if(!value)throw Error(message);checks++;};
 try{
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.locator('#authScreen.show').waitFor();
  await page.locator('#authEmail').fill('project-import@example.test');await page.locator('#authPassword').fill('fixture-password');await page.locator('#authBtn').click();
  await page.waitForFunction(()=>!document.querySelector('#userInput').disabled);
  await page.locator('#createProjectBtn').click();await page.locator('#workspaceModal.open').waitFor();
  await page.locator('#workspaceContent input[placeholder="Project name"],#workspaceContent input[placeholder="Название проекта"]').fill('Folder import QA');
  await page.locator('#projectFolderPicker').setInputFiles(source);
  await page.waitForFunction(()=>document.querySelector('.workspace-import-summary')?.textContent.includes('2'));
  check(await page.locator('#workspaceContent input[placeholder="Project name"],#workspaceContent input[placeholder="Название проекта"]').inputValue()==='Folder import QA','Background project refresh erased the unsaved project name');
  check(await page.locator('#projectFolderPicker').getAttribute('webkitdirectory')!==null,'Folder import input is missing directory mode');
  check(await page.locator('.workspace-import-summary').innerText().then(text=>/2/.test(text)),'Folder file count was not updated');
  const uploadResponse=page.waitForResponse(response=>response.url().endsWith('/api/files')&&response.request().method()==='POST'&&response.ok());
  await page.locator('.workspace-create button[type="submit"]').click();
  try{await uploadResponse;}catch(error){console.error('Project import API traffic before upload timeout:',traffic.slice(-80));throw error;}
  await page.waitForFunction(()=>document.querySelector('#workspaceStatus')?.textContent.includes('2'));
  const stored=runtime.db.prepare('SELECT json FROM projects').all().map(row=>JSON.parse(row.json));
  check(stored.length===1,'Project was not created');
  const project=stored[0];
  check(project.fileIds.length===2,'Expected two uploaded project file IDs');
  check(project.filePaths.length===2,'Expected two stored relative file paths');
  const actual=project.filePaths.map(entry=>entry.path).sort();
  check(actual.join('|')==='source/assets/logo.txt|source/docs/logo.txt','Folder-relative paths were not preserved: '+actual.join(', '));
  check(new Set(project.filePaths.map(entry=>entry.id)).size===2,'Duplicate basenames were merged into one file reference');
  await page.locator('#workspaceClose').click();
  await page.locator('#createProjectBtn').click();
  await page.waitForFunction(()=>document.querySelectorAll('.workspace-project-path').length===2);
  const visible=await page.locator('.workspace-project-path').allTextContents();
  check(visible.map(value=>value.trim()).sort().join('|')==='source/assets/logo.txt|source/docs/logo.txt','Project UI does not show both relative paths');
  check(errors.length===0,'Browser errors: '+errors.join('; '));
  console.log('Project file/folder import UI, duplicate basenames, saved relative paths and rendering passed:',checks);
 }finally{
  await browser.close();server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));runtime.close();fs.rmSync(dir,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
