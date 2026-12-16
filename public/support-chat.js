(function(){
'use strict';
const $=id=>document.getElementById(id),root=$('directSupport');if(!root)return;const launcher=$('directSupportLauncher'),topbarActions=document.querySelector('#topbar .tb-actions'),hideEye=$('hideSidebarBtn');function placeLauncher(){const mobile=window.matchMedia?window.matchMedia('(max-width:700px)').matches:window.innerWidth<=700;if(!launcher)return;if(mobile&&topbarActions){if(hideEye&&hideEye.parentElement===topbarActions)topbarActions.insertBefore(launcher,hideEye);else topbarActions.append(launcher)}else if(launcher.parentElement!==root)root.append(launcher)}placeLauncher();window.addEventListener('resize',placeLauncher,{passive:true});window.addEventListener('orientationchange',placeLauncher,{passive:true});
let mode='user',conversationId=null,reportId=null,developer=false,poll=null;
function syncLauncher(){const user=window.PongyAppSession?.user?.();const hiddenScreen=!!(document.body.classList.contains('booting')||document.body.classList.contains('library-screen-open')||document.body.classList.contains('archive-mode')||$('authScreen')?.classList.contains('show')||$('workspaceModal')?.classList.contains('open')||document.querySelector('.overlay.open')||document.querySelector('dialog[open]')||window.PongyNotes?.active?.());const visible=!!user&&!user.guest&&!hiddenScreen;const button=$('directSupportLauncher');if(button)button.hidden=!visible;if(!visible)close()}
window.addEventListener('pongy-session-ready',syncLauncher);window.addEventListener('pongy-session-ended',syncLauncher);window.addEventListener('pageshow',syncLauncher);syncLauncher();new MutationObserver(syncLauncher).observe(document.body,{attributes:true,attributeFilter:['class']});document.querySelectorAll('.overlay,#workspaceModal,dialog').forEach(panel=>new MutationObserver(syncLauncher).observe(panel,{attributes:true,attributeFilter:['class','aria-hidden','open']}));document.addEventListener('click',()=>Promise.resolve().then(syncLauncher),true);
const api=async(path,options={})=>{const r=await fetch(path,{credentials:'include',cache:'no-store',headers:{'Content-Type':'application/json',...(options.headers||{})},...options});let data={};try{data=await r.json()}catch{}if(!r.ok)throw new Error(data.error||('HTTP '+r.status));return data};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time=v=>new Date(v).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
function renderMessages(rows){const host=$('directSupportMessages');host.textContent='';(rows||[]).forEach(m=>{const item=document.createElement('article');item.className='direct-support-message'+(m.senderType==='user'?' mine':'');item.dataset.sender=m.senderType;const bubble=document.createElement('div');bubble.className='direct-support-bubble';bubble.textContent=m.body;const meta=document.createElement('div');meta.className='direct-support-meta';const rank=m.senderType==='agent'?'Агент':m.senderType==='bot'?'Бот':'Пользователь';const name=document.createElement('span');name.textContent=rank+' · '+m.senderName;const copy=document.createElement('button');copy.type='button';copy.className='direct-support-copy';copy.title='Копировать сообщение';copy.setAttribute('aria-label','Копировать сообщение');copy.innerHTML='<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg>';copy.onclick=async()=>{try{if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(m.body);else{const field=document.createElement('textarea');field.value=m.body;field.style.position='fixed';field.style.opacity='0';document.body.append(field);field.select();const copied=document.execCommand('copy');field.remove();if(!copied)throw Error('copy failed')}copy.title='Скопировано';copy.setAttribute('aria-label','Скопировано');copy.classList.add('copied');setTimeout(()=>{if(copy.isConnected){copy.title='Копировать сообщение';copy.setAttribute('aria-label','Копировать сообщение');copy.classList.remove('copied')}},1400)}catch{copy.title='Не удалось скопировать';}};const stamp=document.createElement('span');stamp.textContent=time(m.createdAt);meta.append(name,copy,stamp);item.append(bubble,meta);host.append(item)});host.scrollTop=host.scrollHeight}
async function ensureUserChat(){const data=await api('/api/support/conversations');let row=data.conversations?.[0];if(row)conversationId=row.id;else{const created=await api('/api/support/conversations',{method:'POST',body:'{}'});conversationId=created.conversation.id}await loadChat()}
async function loadChat(){if(!conversationId)return;const d=mode==='developer'?await api('/api/admin/support/conversations/'+encodeURIComponent(conversationId)):await api('/api/support/conversations/'+encodeURIComponent(conversationId));if(mode==='developer')$('directSupportSubhead').textContent=d.conversation.name+' · '+d.conversation.email;else $('directSupportSubhead').textContent='Поддержка Pongy AI';renderMessages(d.messages);$('directSupportChat').hidden=false;$('directSupportList').hidden=true}
async function loadList(){conversationId=null;$('directSupportBack').hidden=true;const d=await api('/api/admin/support/conversations');const list=$('directSupportList');list.textContent='';(d.conversations||[]).forEach(c=>{const b=document.createElement('button');b.type='button';b.className='direct-support-thread';const a=document.createElement('strong');a.textContent=c.nickname||c.email;const m=document.createElement('small');m.textContent=c.lastMessage||'Новое обращение';b.append(a,m);b.onclick=async()=>{conversationId=c.id;$('directSupportBack').hidden=false;await loadChat();};list.append(b)});if(!d.conversations?.length){const empty=document.createElement('div');empty.className='direct-support-empty';empty.textContent='Обращений пока нет';list.append(empty)}list.hidden=false;$('directSupportChat').hidden=true}
async function open(){const session=window.PongyAppSession?.user?.();if(!session||session.guest)return;$('directSupportPanel').hidden=false;$('directSupportLauncher').setAttribute('aria-expanded','true');try{const me=await api('/api/me');developer=me.developer===true}catch{developer=false}$('directSupportModes').hidden=!developer;if(mode==='developer'&&developer){await loadList()}else{mode='user';$('directSupportModes').querySelector('[data-mode=user]').setAttribute('aria-pressed','true');await ensureUserChat()}clearInterval(poll);poll=setInterval(async()=>{try{if(mode==='developer'&&!$('directSupportChat').hidden&&conversationId)await loadChat();else if(mode==='developer')await loadList();else if(conversationId)await loadChat()}catch{}},12000)}
function close(){ $('directSupportPanel').hidden=true;$('directSupportLauncher').setAttribute('aria-expanded','false');clearInterval(poll)}
$('directSupportLauncher').onclick=()=> $('directSupportPanel').hidden?open().catch(e=>alert(e.message)):close();$('directSupportClose').onclick=close;

$('directSupportModes').querySelectorAll('button').forEach(b=>b.onclick=async()=>{mode=b.dataset.mode;$('directSupportModes').querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));conversationId=null;if(mode==='developer')await loadList();else await ensureUserChat()});
$('directSupportForm').onsubmit=async e=>{e.preventDefault();const body=$('directSupportInput').value.trim();if(!body&&!reportId)return;const send=$('directSupportSend');send.disabled=true;try{let d;if(mode==='developer'){d=await api('/api/admin/support/conversations/'+encodeURIComponent(conversationId)+'/messages',{method:'POST',body:JSON.stringify({body})})}else{d=await api('/api/support/conversations/'+encodeURIComponent(conversationId)+'/messages',{method:'POST',body:JSON.stringify({body,reportId})})}$('directSupportInput').value='';reportId=null;$('directSupportAttach').hidden=true;renderMessages(d.messages)}catch(err){alert(err.message)}finally{send.disabled=false}};
$('directSupportPaperclip').onclick=async()=>{try{const reports=await api('/api/moderation/my-reports');const host=$('directSupportReport');host.textContent='';const mine=reports.reports||[];if(!mine.length){alert('У вас пока нет зарегистрированных жалоб.');return}const opt=document.createElement('option');opt.value='';opt.textContent='Выберите жалобу';host.append(opt);mine.forEach(x=>{const o=document.createElement('option');o.value=x.id;o.textContent='№'+x.id.slice(0,8)+' · '+x.category;host.append(o)});$('directSupportAttach').hidden=false;host.onchange=()=>{reportId=host.value||null}}catch(e){alert('Не удалось загрузить список жалоб: '+e.message)}};
$('directSupportDetach').onclick=()=>{reportId=null;$('directSupportAttach').hidden=true};
$('directSupportInput').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('directSupportForm').requestSubmit()}});

$('directSupportBack').onclick=async()=>{conversationId=null;$('directSupportBack').hidden=true;$('directSupportSubhead').textContent='Все обращения';await loadList()};



function bindSupportPanelDrag(){
 const panel=$('directSupportPanel'),handle=panel?.querySelector('.direct-support-head');
 if(!panel||!handle)return;
 let drag=null;
 const mobile=()=>window.matchMedia?window.matchMedia('(max-width:700px)').matches:window.innerWidth<=700;
 function resetDock(){if(!mobile())return;['left','top','right','bottom','transform'].forEach(name=>panel.style.removeProperty(name));}
 handle.style.cursor='grab';
 handle.addEventListener('pointerdown',event=>{
  if(mobile()||event.button!==0||event.target.closest('button,a,input,textarea,select'))return;
  const rect=panel.getBoundingClientRect();
  drag={id:event.pointerId,x:event.clientX,y:event.clientY,left:rect.left,top:rect.top,width:rect.width,height:rect.height};
  panel.style.position='fixed';panel.style.left=rect.left+'px';panel.style.top=rect.top+'px';panel.style.right='auto';panel.style.bottom='auto';panel.style.transform='none';
  try{handle.setPointerCapture(event.pointerId)}catch{}
  event.preventDefault();
 });
 handle.addEventListener('pointermove',event=>{
  if(!drag||event.pointerId!==drag.id)return;
  const left=Math.max(8,Math.min(window.innerWidth-drag.width-8,drag.left+event.clientX-drag.x));
  const top=Math.max(8,Math.min(window.innerHeight-drag.height-8,drag.top+event.clientY-drag.y));
  panel.style.left=left+'px';panel.style.top=top+'px';
 });
 function endDrag(event){if(drag&&(!event||event.pointerId===drag.id)){try{if(handle.hasPointerCapture(drag.id))handle.releasePointerCapture(drag.id)}catch{}drag=null;}}
 handle.addEventListener('pointerup',endDrag);handle.addEventListener('pointercancel',endDrag);
 window.addEventListener('resize',resetDock,{passive:true});window.addEventListener('orientationchange',resetDock,{passive:true});
}
bindSupportPanelDrag();
window.PongySupport=Object.freeze({close:close});

})();
