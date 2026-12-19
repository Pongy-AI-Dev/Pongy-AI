'use strict';
const {launchBrowser}=require('./browser.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
 const {createApp}=await import('../server.js');
 const {loadConfig}=await import('../lib/config.js');
 const bcrypt=(await import('bcryptjs')).default;
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-chat-sharing-ui-'));
 const runtime=createApp({config:loadConfig({
  DATA_DIR:dir,OPENROUTER_API_KEY:'fixture-key',
  JWT_SECRET:'fixture-chat-share-jwt-'.repeat(4),
  SESSION_SECRET:'fixture-chat-share-session-'.repeat(4),
 },dir),fetchImpl:async()=>Response.json({data:[]})});
 runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)')
  .run('share@example.test',bcrypt.hashSync('fixture-password',4));
 const user=runtime.db.prepare('SELECT id FROM users WHERE email=?').get('share@example.test');
 const chatId='share-ui-chat';
 const messages=[
  {role:'user',text:'Question one: <b>safe text</b>',createdAt:1700000000000,meta:{id:'message-1'}},
  {role:'assistant',text:'Answer one is here.',meta:{id:'message-2'}},
  {role:'user',text:'Question two must appear in the shared copy.',meta:{id:'message-3'}},
  {role:'assistant',text:'Answer two is exported as a document.',meta:{id:'message-4'}},
 ];
 runtime.db.prepare('INSERT INTO chats(id,user_id,title,messages,updated_at,pinned) VALUES(?,?,?,?,?,0)')
  .run(chatId,user.id,'Share UI test',JSON.stringify(messages),Date.now());
 const server=await new Promise(resolve=>{const s=runtime.app.listen(0,'127.0.0.1',()=>resolve(s));});
 const base='http://127.0.0.1:'+server.address().port;
 const browser=await launchBrowser();
 const context=await browser.newContext({viewport:{width:1280,height:900},acceptDownloads:true});
 const page=await context.newPage(),errors=[];let count=0;
 await page.addInitScript(()=>{let value='';try{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{value=String(text)},readText:async()=>value}})}catch(_){}});
 page.on('pageerror',error=>errors.push(error.message));
const check=(condition,message)=>{if(!condition)throw Error(message);count++;};
 async function downloadBy(selector,expected){
  const promise=page.waitForEvent('download');
  await page.locator(selector).click();
  const file=await promise;
  check(file.suggestedFilename().endsWith(expected),'wrong download filename: '+file.suggestedFilename());
  return fs.readFileSync(await file.path());
 }
 try{
  await page.goto(base);
  await page.locator('#authScreen.show').waitFor();
  await page.locator('#authEmail').fill('share@example.test');
  await page.locator('#authPassword').fill('fixture-password');
  await page.locator('#authBtn').click();
  await page.waitForFunction(()=>!document.querySelector('#userInput').disabled);
  await page.waitForFunction(()=>document.querySelectorAll('#chatList .chat-item').length>0);
  await page.locator('#chatList .chat-title').first().click();
  await page.waitForTimeout(900);
  await page.waitForFunction(()=>document.querySelectorAll('#messages .msg').length>=4);
  await page.locator('#shareBtn').click();
  await page.locator('#chatShareModal.open').waitFor();
  check(await page.locator('#chatShareModal').getAttribute('role')==='dialog','share modal is not an accessible dialog');
  check(await page.locator('.chat-share-message input').count()===4,'message selection list is incomplete');
  check(await page.locator('.chat-share-message input:checked').count()===4,'last four messages are not selected by default');
  await page.locator('.chat-share-select-tools button').nth(1).click();
  check(await page.locator('.chat-share-message input:checked').count()===0,'clear selection did not clear messages');
  check(await page.locator('[data-action="create-link"]').isDisabled(),'empty selection allowed public link creation');
  await page.locator('.chat-share-message input').nth(0).check();
  await page.locator('.chat-share-message input').nth(2).check();
  check(/^(Выбрано:|Selected:) 2 \/ 4$/.test(await page.locator('.chat-share-selected-count').innerText()),'selected count is incorrect');
  await page.locator('#chatShareExpiry').selectOption('24h');
  await page.locator('[data-action="create-link"]').click();
  await page.locator('.chat-share-link-value').waitFor();
  const publicUrl=await page.locator('.chat-share-link-value').inputValue();
  const token=new URL(publicUrl).pathname.split('/').pop();
  check(/^[A-Za-z0-9_-]{43}$/.test(token),'share URL does not contain a strong opaque token');
  check((await page.locator('.chat-share-existing-row').count())===1,'new share missing from active links list');
  const publicPage=await context.newPage();
  const response=await publicPage.goto(base+'/s/'+token);
  check(response.status()===200,'public share page did not load');
  const html=await publicPage.locator('body').innerText();
  check(html.includes('Question one: <b>safe text</b>'),'selected first message missing');
  check(html.includes('Question two must appear'),'selected second message missing');
  check(!html.includes('Answer one is here.'),'unselected answer was published');
  check(!html.includes('message-1')&&!html.includes('meta'),'private message metadata or attachments leaked');
  await publicPage.close();

  const docx=await downloadBy('[data-export="docx"]','.docx');
  check(docx.subarray(0,2).toString()==='PK','DOCX is not a real Office document');
  const pptx=await downloadBy('[data-export="pptx"]','.pptx');
  check(pptx.subarray(0,2).toString()==='PK','PPTX is not a real Office presentation');
  const markdown=await downloadBy('[data-download="markdown"]','.md');
  check(markdown.toString('utf8').includes('Question one'),'Markdown export lacks selected text');
  const png=await downloadBy('[data-download="png"]','.png');
  check(png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),'PNG export is invalid');
  const txt=await downloadBy('[data-download="txt"]','.txt');
  check(txt.toString('utf8').includes('Question two'),'TXT export lacks selected text');

  await page.locator('.chat-share-existing-row button').click();
  await page.locator('.chat-share-empty').waitFor();
  const revoked=await fetch(base+'/s/'+token);
  check(revoked.status===404,'revoked public link remained available');

  await page.locator('[data-action="save-note"]').click();
  await page.waitForFunction(()=>!document.querySelector('#notesEditor').hidden);
  await page.waitForFunction(()=>document.querySelector('#noteTitle').value==='Share UI test');
  check((await page.locator('#noteBody').innerText()).includes('Question one'),'share-to-note did not preserve selected messages');
  await page.waitForFunction(()=>document.querySelector('#noteStatus').textContent==='Saved');
  check(errors.length===0,'browser errors: '+errors.join('; '));
  console.log('Chat sharing UI assertions passed:',count);
 }finally{
  await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  runtime.close();fs.rmSync(dir,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
