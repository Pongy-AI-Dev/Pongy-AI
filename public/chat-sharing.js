(function(root){
'use strict';
var ctx=null,dialog=null,currentChat=null,selection=new Set(),messages=[],busy=false,latestShareUrl='';
var tr=(ru,en)=>ctx&&ctx.lang()==='ru'?ru:en;
function el(tag,cls,text){var n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
function button(label,fn,cls){var b=el('button',cls||'chat-share-action',label);b.type='button';b.addEventListener('click',fn);return b;}
function close(){if(dialog&&root.PongyModalManager)root.PongyModalManager.close(dialog);else if(dialog)dialog.classList.remove('open');}
function safeChat(){var c=ctx?.getChat?.();if(!c||!Array.isArray(c.messages))return null;return c;}
function selected(){return messages.filter(m=>selection.has(m.index));}
function plain(list){return list.map(m=>(m.role==='user'?'[You]':'[Pongy AI]')+'\n'+m.text).join('\n\n');}
function promptText(list){var item=[...list].reverse().find(m=>m.role==='user');return item?.text||'';}
function notify(text){ctx?.notify?.(text);}
async function copy(value,success){try{if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(value);else{var area=el('textarea');area.value=value;area.style.position='fixed';area.style.opacity='0';document.body.appendChild(area);area.select();if(!document.execCommand('copy'))throw Error('Clipboard unavailable');area.remove();}notify(success||tr('Скопировано','Copied'));return true;}catch(error){notify(tr('Не удалось скопировать. Выделите текст вручную.','Could not copy. Select the text manually.'));return false;}}
function download(name,mime,blob){var url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download=name;a.style.display='none';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
function textBlob(value,type){return new Blob([value],{type:type+';charset=utf-8'});}
function markdown(list){return '# '+(currentChat?.title||'Pongy AI')+'\n\n'+list.map(m=>'### '+(m.role==='user'?tr('Пользователь','User'):'Pongy AI')+'\n\n'+m.text).join('\n\n---\n\n')+'\n';}
function renderSelection(){
 var list=dialog.querySelector('.chat-share-message-list');list.replaceChildren();
 messages.forEach(m=>{
  var label=el('label','chat-share-message');
  var cb=el('input');cb.type='checkbox';cb.checked=selection.has(m.index);cb.addEventListener('change',()=>{if(cb.checked)selection.add(m.index);else selection.delete(m.index);syncCount();actionArea(selected())});
  var copy=el('span','chat-share-message-content');
  copy.append(el('strong','',m.role==='user'?tr('Вы','You'):'Pongy AI'),el('span','',m.text.replace(/\s+/g,' ').slice(0,220)+(m.text.length>220?'…':'')));
  label.append(cb,copy);list.appendChild(label);
 });
 syncCount();
}
function syncCount(){var count=dialog.querySelector('.chat-share-selected-count');if(count)count.textContent=tr('Выбрано: ','Selected: ')+selection.size+' / '+messages.length;var create=dialog.querySelector('[data-action="create-link"]');if(create)create.disabled=busy||selection.size===0||selection.size>100;}
function listItem(raw){if(!raw||typeof raw.text!=='string'||!['user','assistant'].includes(raw.role))return null;return {role:raw.role,text:raw.text,createdAt:raw.createdAt};}
async function loadShares(){
 var host=dialog.querySelector('.chat-share-existing');host.replaceChildren();
 try{
  var data=await ctx.api('/api/chats/'+encodeURIComponent(currentChat.id)+'/shares');
  if(!data.shares?.length){host.appendChild(el('p','chat-share-muted chat-share-empty',tr('Активных ссылок пока нет.','No active share links.')));return;}
  data.shares.forEach(share=>{
   var row=el('div','chat-share-existing-row'),detail=el('div','chat-share-existing-detail');
   detail.append(el('strong','',share.title||tr('Копия чата','Chat copy')),el('small','',tr('Действует до ','Expires ')+new Date(share.expiresAt).toLocaleString()));
   var revoke=button(tr('Отозвать','Revoke'),async()=>{revoke.disabled=true;try{await ctx.api('/api/chats/'+encodeURIComponent(currentChat.id)+'/shares/'+encodeURIComponent(share.id),{method:'DELETE'});await loadShares();notify(tr('Ссылка отозвана.','Share link revoked.'));}catch(e){revoke.disabled=false;notify(e.message)}},'chat-share-revoke');
   row.append(detail,revoke);host.appendChild(row);
  });
 }catch(error){host.appendChild(el('p','chat-share-muted',error.message||tr('Не удалось загрузить ссылки.','Could not load links.')));}
}
function linkResult(data){
 latestShareUrl=data.url;var box=dialog.querySelector('.chat-share-created');box.hidden=false;box.replaceChildren();
 var title=el('strong','',tr('Ссылка создана','Share link created'));
 var field=el('input','chat-share-link-value');field.type='url';field.readOnly=true;field.value=data.url;field.setAttribute('aria-label',tr('Ссылка на публикацию','Share URL'));
 var actions=el('div','chat-share-created-actions');
 actions.append(button(tr('Копировать ссылку','Copy link'),()=>copy(data.url,tr('Ссылка скопирована','Link copied'))),
  button(tr('Поделиться…','Share…'),async()=>{try{if(navigator.share)await navigator.share({title:data.title||'Pongy AI',url:data.url});else await copy(data.url);}catch(e){if(e.name!=='AbortError')notify(tr('Не удалось открыть системное меню.','Could not open the system share sheet.'));}}));
 box.append(title,field,actions);
}
async function createLink(){
 if(busy||selection.size<1||selection.size>100)return;
 busy=true;syncCount();var buttonEl=dialog.querySelector('[data-action="create-link"]');if(buttonEl)buttonEl.textContent=tr('Создаю…','Creating…');
 try{
  var expires=dialog.querySelector('#chatShareExpiry').value;
  var result=await ctx.api('/api/chats/'+encodeURIComponent(currentChat.id)+'/shares',{method:'POST',body:{messageIndexes:[...selection].sort((a,b)=>a-b),expiresIn:expires}});
  linkResult(result);await loadShares();notify(tr('Ссылка создана. Её можно отозвать в этом окне.','Link created. You can revoke it here.'));
 }catch(error){notify(error.message||tr('Не удалось создать ссылку.','Could not create link.'));}
 finally{busy=false;if(buttonEl)buttonEl.textContent=tr('Создать ссылку','Create link');syncCount();}
}
function openEmail(text){var subject=tr('Чат Pongy AI','Pongy AI chat');var body=text+(latestShareUrl?'\n\n'+tr('Ссылка на публикацию: ','Shared link: ')+latestShareUrl:'');var href='mailto:?subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent(body);root.location.href=href;}
function openMessenger(kind,text){
 var message=text+(latestShareUrl?'\n\n'+latestShareUrl:'');var url=kind==='telegram'?'https://t.me/share/url?text='+encodeURIComponent(message):'https://wa.me/?text='+encodeURIComponent(message);
 root.open(url,'_blank','noopener,noreferrer');
}
function pdfPrint(list){
 var transcript=plain(list),tab=root.open('','_blank');
 if(!tab){notify(tr('Браузер заблокировал окно печати. Разрешите всплывающие окна и повторите.','The browser blocked the print window. Allow pop-ups and retry.'));return;}
 tab.opener=null;var escaped=transcript.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 tab.document.open();tab.document.write('<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pongy AI chat</title><style>body{font:12pt/1.6 Arial,sans-serif;color:#222;max-width:820px;margin:36px auto;padding:0 20px}h1{font-size:20pt}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:11pt/1.6 Arial,sans-serif}@media print{body{margin:0 auto}}</style><h1>'+String(currentChat?.title||'Pongy AI').replace(/[&<>"]/g,'')+'</h1><pre>'+escaped+'</pre></html>');tab.document.close();tab.focus();setTimeout(()=>{try{tab.print()}catch(e){}},350);
}
function exportPng(list){
 var lines=[];
 list.forEach(m=>{var role=m.role==='user'?tr('Вы','You'):'Pongy AI';lines.push({text:role,bold:true});String(m.text).split(/\r?\n/).forEach(line=>lines.push({text:line,bold:false}));lines.push({text:'',bold:false});});
 var canvas=document.createElement('canvas'),ctx2=canvas.getContext('2d');if(!ctx2)throw Error('Canvas unavailable');
 var width=1200,pad=64,lineHeight=34,wrapWidth=width-pad*2,maxLines=1800,measured=[];
 ctx2.font='24px Arial';
 lines.forEach(line=>{if(!line.text){measured.push('');return;}var words=line.text.split(/\s+/),row='';words.forEach(word=>{var next=row?row+' '+word:word;if(ctx2.measureText(next).width>wrapWidth&&row){measured.push(row);row=word;}else row=next;});measured.push(row);});
 if(measured.length>maxLines)throw Error(tr('Слишком много текста для изображения. Выберите меньше сообщений.','Too much text for an image. Select fewer messages.'));
 var height=Math.max(500,180+measured.length*lineHeight);if(height>12000)throw Error(tr('Изображение слишком большое. Выберите меньше сообщений.','Image is too large. Select fewer messages.'));
 canvas.width=width;canvas.height=height;ctx2.fillStyle='#f4f5fa';ctx2.fillRect(0,0,width,height);ctx2.fillStyle='#5e55d9';ctx2.font='bold 28px Arial';ctx2.fillText('Pongy AI',pad,64);ctx2.fillStyle='#252638';ctx2.font='bold 34px Arial';ctx2.fillText(String(currentChat?.title||'Чат').slice(0,60),pad,122);
 var y=180;ctx2.font='24px Arial';measured.forEach(text=>{if(text===''){y+=lineHeight*.55;return;}if(text==='You'||text==='Вы'||text==='Pongy AI'){ctx2.font='bold 24px Arial';ctx2.fillStyle='#5e55d9';}else{ctx2.font='24px Arial';ctx2.fillStyle='#252638';}ctx2.fillText(text,pad,y);y+=lineHeight;});
 canvas.toBlob(blob=>{if(blob)download('pongy-chat.png','image/png',blob);else notify(tr('Не удалось создать изображение.','Could not create image.'));},'image/png');
}
async function exportOffice(format,list){
 var btn=dialog.querySelector('[data-export="'+format+'"]');if(btn)btn.disabled=true;
 try{
  var indexes=list.map(m=>m.index);
  var result=await ctx.api('/api/chats/'+encodeURIComponent(currentChat.id)+'/export',{method:'POST',body:{format,messageIndexes:indexes}});
  var binary=atob(result.base64),bytes=new Uint8Array(binary.length);for(var i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  download(result.fileName,result.mime,new Blob([bytes],{type:result.mime}));
  notify(tr('Документ подготовлен.','Document is ready.'));
 }catch(error){notify(error.message||tr('Не удалось подготовить документ.','Could not create document.'));}
 finally{if(btn)btn.disabled=false;}
}
function actionArea(list){
 var txt=plain(list),latest=promptText(list),section=dialog.querySelector('.chat-share-actions');
 section.querySelectorAll('[data-dynamic]').forEach(n=>n.remove());
 var add=(label,fn)=>{var b=button(label,fn,'chat-share-action');b.dataset.dynamic='true';section.appendChild(b);return b;};
 add(tr('Копировать чат','Copy chat'),()=>copy(txt));
 add(tr('Скопировать промпт','Copy prompt'),()=>latest?copy(latest):notify(tr('В выбранных сообщениях нет запроса пользователя.','No user prompt in the selected messages.')));
 var saveNoteButton=add(tr('Сохранить в заметки','Save to Notes'),()=>{var id=root.PongyNotes?.createFromText(currentChat?.title||tr('Чат','Chat'),txt);if(id){close();notify(tr('Сохранено в заметки.','Saved to Notes.'));}else notify(tr('Не удалось создать заметку.','Could not create a note.'));});saveNoteButton.dataset.action='save-note';
 add(tr('Системное меню «Поделиться»','System share menu'),async()=>{try{if(navigator.share)await navigator.share({title:currentChat?.title||'Pongy AI',text:txt+(latestShareUrl?'\n\n'+latestShareUrl:''),...(latestShareUrl?{url:latestShareUrl}:{})});else await copy(txt+(latestShareUrl?'\n\n'+latestShareUrl:''));}catch(e){if(e.name!=='AbortError')notify(tr('Не удалось открыть системное меню.','Could not open the system share sheet.'));}});
 add(tr('Электронная почта','Email'),()=>openEmail(txt));
 add('Telegram',()=>openMessenger('telegram',txt));
 add('WhatsApp',()=>openMessenger('whatsapp',txt));
 var markdownButton=add(tr('Скачать Markdown','Download Markdown'),()=>download('pongy-chat.md','text/markdown',textBlob(markdown(list),'text/markdown')));markdownButton.dataset.download='markdown';
 var txtButton=add(tr('Скачать TXT','Download TXT'),()=>download('pongy-chat.txt','text/plain',textBlob(txt,'text/plain')));txtButton.dataset.download='txt';
 add(tr('Печать / сохранить PDF','Print / Save PDF'),()=>pdfPrint(list));
 var docxButton=button(tr('Экспорт DOCX','Export DOCX'),()=>exportOffice('docx',list),'chat-share-action');docxButton.dataset.dynamic='true';docxButton.dataset.export='docx';section.appendChild(docxButton);
 var pptxButton=button(tr('Экспорт PPTX','Export PPTX'),()=>exportOffice('pptx',list),'chat-share-action');pptxButton.dataset.dynamic='true';pptxButton.dataset.export='pptx';section.appendChild(pptxButton);
 var pngButton=add(tr('Скачать изображение PNG','Download PNG image'),()=>{try{exportPng(list)}catch(e){notify(e.message)}});pngButton.dataset.download='png';
}
function selectionChanged(){var list=selected();syncCount();actionArea(list);}
function open(){
 currentChat=safeChat();latestShareUrl='';if(!currentChat||!currentChat.messages.length){notify(tr('В чате пока нет сообщений.','There are no messages in this chat.'));return;}
 messages=currentChat.messages.map((m,index)=>{var item=listItem(m);return item?{...item,index}:null;}).filter(Boolean);
 if(!messages.length){notify(tr('В чате нет текстовых сообщений для публикации.','There are no text messages to share.'));return;}
 selection=new Set(messages.slice(-100).map(m=>m.index));
 if(!dialog){
  dialog=el('section','overlay chat-share-overlay');dialog.id='chatShareModal';dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-labelledby','chatShareTitle');
  var box=el('div','modal-box chat-share-box'),head=el('div','modal-head'),title=el('h2','',tr('Поделиться чатом','Share chat')),closeBtn=button('×',close,'icon-btn');closeBtn.setAttribute('aria-label',tr('Закрыть','Close'));title.id='chatShareTitle';head.append(title,closeBtn);
  var body=el('div','modal-body chat-share-body'),desc=el('p','chat-share-description',tr('Выберите сообщения и решите, как поделиться. Публичная ссылка создаётся только после вашего нажатия. Вложения не публикуются.','Select messages and choose how to share. A public link is created only when you request it. Attachments are excluded.'));
  var selectedCount=el('p','chat-share-selected-count'),tools=el('div','chat-share-select-tools');
  tools.append(button(tr('Выбрать всё','Select all'),()=>{selection=new Set(messages.slice(-100).map(m=>m.index));renderSelection();syncCount();actionArea(selected());}),button(tr('Снять выбор','Clear'),()=>{selection.clear();renderSelection();syncCount();actionArea(selected());}));
  var list=el('div','chat-share-message-list');
  var linkPanel=el('section','chat-share-link-panel'),linkTitle=el('strong','',tr('Публичная ссылка','Public link')),expiry=el('select');expiry.id='chatShareExpiry';[['1h',tr('1 час','1 hour')],['24h',tr('24 часа','24 hours')],['7d',tr('7 дней','7 days')],['30d',tr('30 дней','30 days')]].forEach(([v,label])=>{var o=el('option','',label);o.value=v;expiry.appendChild(o);});expiry.value='7d';
  var create=button(tr('Создать ссылку','Create link'),createLink,'chat-share-primary');create.dataset.action='create-link';var created=el('div','chat-share-created');created.hidden=true;linkPanel.append(linkTitle,expiry,create,created);
  var existingTitle=el('h3','',tr('Активные ссылки','Active links')),existing=el('div','chat-share-existing');
  var actionsTitle=el('h3','',tr('Другие способы','Other ways')),actions=el('div','chat-share-actions');
  body.append(desc,selectedCount,tools,list,linkPanel,existingTitle,existing,actionsTitle,actions);
  box.append(head,body);dialog.appendChild(box);document.body.appendChild(dialog);
  dialog.addEventListener('click',e=>{if(e.target===dialog)close()});
  dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();close();}});

 }
 dialog.querySelector('#chatShareTitle').textContent=tr('Поделиться: ','Share: ')+(currentChat.title||tr('Чат','Chat'));
 renderSelection();actionArea(selected());loadShares();
 if(root.PongyModalManager)root.PongyModalManager.open(dialog);else dialog.classList.add('open');
 var first=dialog.querySelector('.chat-share-message input');if(first)first.focus();
}
function init(options){ctx=options;var target=document.getElementById('shareBtn');if(target)target.addEventListener('click',e=>{if(root.PongyNotes?.active?.())return;e.stopImmediatePropagation();open();},true);}
root.PongyChatSharing={init,open,close};
})(window);
