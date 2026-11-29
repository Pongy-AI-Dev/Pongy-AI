'use strict';
const {launchBrowser}=require('./browser.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
 const {createApp}=await import('../server.js'),{loadConfig}=await import('../lib/config.js'),bcrypt=(await import('bcryptjs')).default;
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-reflow-matrix-'));
 const fixtureText=[
  '# Responsive content stress fixture','',
  'A long unbroken token that must wrap safely:',
  'PONGYRESPONSIVECONTENT'.repeat(28),'',
  'A long URL: https://example.test/research/'.concat('deeply-nested-path/'.repeat(18),'?query=','responsive-layout-'.repeat(12)),'',
  'Русский текст с длинными словами: сверхдлинноесоставноесловодляпроверкипереносастрокивузкомконтейнере.','',
  'עברית ו العربية mixed with English and numbers 1234567890 to exercise bidirectional text.','',
  '| Column one | Column two | Column three |','| --- | --- | --- |',
  '| Long value '.concat('x'.repeat(36),' | Второе значение | 1234567890 |'),'',
  '\x60\x60\x60javascript',
  'const longIdentifier = "'.concat('responsive-token-'.repeat(14),'";'),
  'console.log(longIdentifier);',
  '\x60\x60\x60','',
  ...Array.from({length:18},(_,i)=>'Paragraph '+(i+1)+': '+('Readable content for narrow layouts. ').repeat(7))
 ].join('\n');
 const encoder=new TextEncoder();
 const runtime=createApp({config:loadConfig({DATA_DIR:dir,OPENROUTER_API_KEY:'fixture-key',JWT_SECRET:'reflow-matrix-jwt-'.repeat(4),SESSION_SECRET:'reflow-matrix-session-'.repeat(4)},dir),fetchImpl:async url=>{
  if(String(url).endsWith('/models'))return Response.json({data:[{id:'fixture:free',pricing:{prompt:'0',completion:'0'},architecture:{input_modalities:['text']},supported_parameters:[]}]});
  const event='data: '+JSON.stringify({choices:[{delta:{content:fixtureText}}]})+'\n\ndata: [DONE]\n\n';
  return new Response(encoder.encode(event),{headers:{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache'}});
 }});
 runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)').run('reflow@example.test',bcrypt.hashSync('fixture-password',4));
 const server=await new Promise(resolve=>{const s=runtime.app.listen(0,'127.0.0.1',()=>resolve(s));});
 const base='http://127.0.0.1:'+server.address().port,browser=await launchBrowser(),context=await browser.newContext({viewport:{width:1280,height:900}}),page=await context.newPage(),errors=[];
 page.setDefaultTimeout(20000);let checks=0;const check=(v,m)=>{if(!v)throw Error(m);checks++};page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.goto(base);await page.locator('#authScreen.show').waitFor();
  await page.locator('#authEmail').fill('reflow@example.test');await page.locator('#authPassword').fill('fixture-password');await page.locator('#authBtn').click();
  await page.waitForFunction(()=>!document.querySelector('#userInput').disabled);
  await page.locator('#userInput').fill('Check how this answer adapts to narrow screens.');await page.locator('#sendBtn').click();
  await page.waitForFunction(()=>document.querySelector('#stopBtn').style.display==='none'&&document.querySelector('.msg.ai .bubble')?.textContent.includes('PONGYRESPONSIVECONTENT'));
  const answer=page.locator('.msg.ai .bubble').last(),answerText=await answer.innerText();
  check(answerText.includes('עברית')&&answerText.includes('العربية'),'fixture lost mixed right-to-left text');
  check(answerText.includes('Column three'),'fixture table did not render');
  const viewports=[
   {width:320,height:640,name:'small-phone'},{width:360,height:740,name:'phone'},
   {width:390,height:844,name:'large-phone'},{width:844,height:390,name:'phone-landscape'},
   {width:768,height:900,name:'tablet'},{width:1024,height:768,name:'small-desktop'},
   {width:1280,height:900,name:'desktop'},{width:1440,height:1000,name:'wide-desktop'}
  ];
  for(const viewport of viewports){
   await page.setViewportSize({width:viewport.width,height:viewport.height});await page.waitForTimeout(80);
   const layout=await page.evaluate(()=>{
    const rect=el=>{if(!el)return null;const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}};
    const answer=document.querySelector('.msg.ai .bubble:last-of-type')||document.querySelector('.msg.ai .bubble');
    const composer=document.querySelector('#inputArea'),input=document.querySelector('#userInput'),send=document.querySelector('#sendBtn'),prose=[];
    if(answer){const walker=document.createTreeWalker(answer,NodeFilter.SHOW_TEXT);let node;while((node=walker.nextNode())){
     if(!node.nodeValue.trim()||node.parentElement?.closest('pre,code,table,[contenteditable="true"]'))continue;
     const range=document.createRange();range.selectNodeContents(node);for(const r of range.getClientRects())if(r.width&&r.height)prose.push({left:r.left,right:r.right});
    }}
    const containers=['html','body','#sidebar','#main','#chatViewport','#messages','.msg.ai','.msg.ai .msg-content','.msg.ai .bubble'].map(selector=>{const el=document.querySelector(selector);if(!el)return {selector,missing:true};const r=el.getBoundingClientRect(),s=getComputedStyle(el);return {selector,left:Math.round(r.left),right:Math.round(r.right),width:Math.round(r.width),scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,position:s.position,minWidth:s.minWidth,widthStyle:s.width,flex:s.flex,overflowX:s.overflowX}});
    const offenders=[...document.querySelectorAll('body *')].map(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return {tag:el.tagName,id:el.id,cls:typeof el.className==='string'?el.className.slice(0,90):'',left:Math.round(r.left),right:Math.round(r.right),width:Math.round(r.width),scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,overflowX:s.overflowX,whiteSpace:s.whiteSpace}}).filter(x=>x.right>innerWidth+1||x.left< -1||x.scrollWidth>x.clientWidth+2).sort((a,b)=>Math.max(b.right-innerWidth,b.scrollWidth-b.clientWidth)-Math.max(a.right-innerWidth,a.scrollWidth-a.clientWidth)).slice(0,12);
    return {documentWidth:document.documentElement.scrollWidth,bodyWidth:document.body.scrollWidth,containers,offenders,answer:rect(answer),composer:rect(composer),input:rect(input),send:rect(send),prose,
     sendVisible:!!send&&getComputedStyle(send).display!=='none'&&getComputedStyle(send).visibility!=='hidden',
     composerVisible:!!composer&&getComputedStyle(composer).display!=='none'};
   });
   check(layout.documentWidth<=viewport.width+1&&layout.bodyWidth<=viewport.width+1,viewport.name+': page gained horizontal overflow: '+JSON.stringify({documentWidth:layout.documentWidth,bodyWidth:layout.bodyWidth,width:viewport.width,offenders:layout.offenders,containers:layout.containers}));
   check(layout.answer&&layout.answer.left>=-1&&layout.answer.right<=viewport.width+1,viewport.name+': answer bubble escaped viewport: '+JSON.stringify(layout.answer));
   check(layout.answer&&layout.answer.width>viewport.width*.45,viewport.name+': answer bubble collapsed around a long code block: '+JSON.stringify(layout.answer));
   if(viewport.width<=700)check(layout.containers.find(item=>item.selector==='#sidebar')?.position==='fixed',viewport.name+': narrow viewport kept desktop sidebar in document flow');
   if(viewport.width<=700)check(await page.evaluate(()=>window.PongyDisplay.mobile())===true,viewport.name+': mobile layout preference did not override desktop mode at phone width');
   check(layout.composerVisible&&layout.composer&&layout.composer.bottom<=viewport.height+2,viewport.name+': composer clipped or hidden: '+JSON.stringify(layout.composer));
   check(layout.input&&layout.input.left>=-1&&layout.input.right<=viewport.width+1,viewport.name+': composer input escaped viewport: '+JSON.stringify(layout.input));
   check(layout.sendVisible&&layout.send&&layout.send.width>0&&layout.send.left>=-1&&layout.send.right<=viewport.width+1,viewport.name+': send action unreachable: '+JSON.stringify(layout.send));
   const escaped=layout.prose.filter(r=>r.left<layout.answer.left-2||r.right>layout.answer.right+2);
   check(escaped.length===0,viewport.name+': prose paints outside answer bubble: '+JSON.stringify(escaped.slice(0,4)));
  }
  await page.setViewportSize({width:320,height:720});await page.evaluate(()=>document.documentElement.style.setProperty('font-size','200%','important'));await page.waitForTimeout(120);
  const enlarged=await page.evaluate(()=>({width:innerWidth,height:innerHeight,documentWidth:document.documentElement.scrollWidth,bodyWidth:document.body.scrollWidth,composer:document.querySelector('#inputArea').getBoundingClientRect().toJSON(),send:document.querySelector('#sendBtn').getBoundingClientRect().toJSON()}));
  check(enlarged.documentWidth<=321&&enlarged.bodyWidth<=321,'200% root text scaling causes horizontal overflow: '+JSON.stringify(enlarged));
  check(enlarged.composer.bottom<=enlarged.height+2&&enlarged.send.width>0&&enlarged.send.right<=enlarged.width+1,'200% root text scaling makes composer unreachable: '+JSON.stringify(enlarged));
  await page.evaluate(()=>document.documentElement.style.removeProperty('font-size'));
  check(errors.length===0,'browser runtime errors: '+errors.join('; '));
  console.log('Deep responsive text-reflow matrix passed:',checks,'assertions across',viewports.length,'viewport profiles plus 200% text scaling.');
 }finally{await context.close();await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));runtime.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
