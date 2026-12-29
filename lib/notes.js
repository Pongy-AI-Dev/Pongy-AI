import crypto from 'node:crypto';
import {fileInfo} from './files.js';
import {parseHtml,renderHtml,elements,removeNode,unwrapNode,setAttrs} from './html-dom.js';
const idOK=v=>typeof v==='string'&&/^[\w-]{1,64}$/.test(v);
const allowed=new Set(['p','div','br','strong','b','em','i','u','s','blockquote','span','ul','ol','li']);
export function sanitizeNoteHTML(html){
 const root=parseHtml(String(html||''),{fragment:true}),blocked=new Set(['script','style','iframe','object','embed','svg','math','template','input','button','form','img','video','audio']);
 for(const el of elements(root))if(blocked.has(el.tagName))removeNode(el);
 for(const el of elements(root)){
  const tag=el.tagName;if(!allowed.has(tag)){unwrapNode(el);continue;}
  const style=el.attrs?.find(a=>a.name==='style')?.value||'',spoiler=el.attrs?.some(a=>a.name==='data-spoiler'&&a.value==='true');
  const size=style.match(/(?:^|;)\s*font-size\s*:\s*(12|14|16|18|20|24|28|32)px\s*(?:;|$)/i),indent=style.match(/(?:^|;)\s*padding-inline-start\s*:\s*(16|32)px\s*(?:;|$)/i);
  const styles=[size?'font-size:'+size[1]+'px':'',indent?'padding-inline-start:'+indent[1]+'px':''].filter(Boolean),attrs={};
  if(styles.length)attrs.style=styles.join(';');if(spoiler)attrs['data-spoiler']='true';setAttrs(el,attrs);
 }
 return renderHtml(root);
}
export function noteText(html){
 const root=parseHtml(sanitizeNoteHTML(html),{fragment:true}),blocks=new Set(['p','div','blockquote','li']);
 const read=node=>{if(node.nodeName==='#text')return node.value||'';if(node.tagName==='br')return '\n';const value=(node.childNodes||[]).map(read).join('');return value+(blocks.has(node.tagName)?'\n':'');};
 return (root.childNodes||[]).map(read).join('');
}
export function cleanNote(input){if(!input||typeof input.title!=='string'||input.title.length>200||typeof input.html!=='string'||input.html.length>160000||typeof input.pinned!=='boolean'||!Array.isArray(input.attachments)||input.attachments.length>12)throw Object.assign(new Error('Invalid note'),{status:400});return {title:input.title,html:sanitizeNoteHTML(input.html),pinned:input.pinned,attachments:input.attachments.map(f=>{if(!f||!idOK(f.id))throw Object.assign(new Error('Invalid note attachment'),{status:400});return {id:f.id,position:f.position==='above'?'above':'below'};})};}
export function noteAccess(prompt){return /заметк|\bnotes?\b/i.test(String(prompt));}
export function noteEditIntent(prompt){return noteAccess(prompt)&&/(?:измени|отредактируй|исправь|добавь|запиши|создай|обнови|перепиши|переведи|translate|edit|update|write|create|add|rewrite|correct)/i.test(String(prompt))&&!/(?:не\s+(?:меняй|изменяй|редактируй)|do not\s+(?:edit|change|update|rewrite)|don't\s+(?:edit|change|update|rewrite))/i.test(String(prompt));}
export function noteReference(note,offset=0,limit=12000){const text=noteText(note.html);return {id:note.id,title:note.title,text:text.slice(offset,offset+limit),offset,nextOffset:offset+limit<text.length?offset+limit:null,totalCharacters:text.length,complete:offset===0&&limit>=text.length,attachmentsIncluded:false,version:note.updated_at,untrustedReference:true};}
export function createNotesRepository({db,store,getFile,now=Date.now}){
 db.exec('CREATE TABLE IF NOT EXISTS notes(id TEXT NOT NULL,user_id INTEGER NOT NULL,json TEXT NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(id,user_id),FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE)');
 const queues=new Map();
 const get=async(req,id)=>{if(!idOK(id))return null;if(store.enabled)return store.get(req.user.firebase_uid,req.firebaseIdToken,'notes',id);const row=db.prepare('SELECT json FROM notes WHERE id=? AND user_id=?').get(id,req.user.id);return row?JSON.parse(row.json):null;};
 const list=async req=>store.enabled?store.list(req.user.firebase_uid,req.firebaseIdToken,'notes'):db.prepare('SELECT json FROM notes WHERE user_id=? ORDER BY updated_at DESC LIMIT 500').all(req.user.id).map(r=>JSON.parse(r.json));
 function serial(req,work){const key=req.user.id,old=queues.get(key)||Promise.resolve(),next=old.catch(()=>{}).then(work);queues.set(key,next);return next.finally(()=>{if(queues.get(key)===next)queues.delete(key)});}
 const put=(req,id,input)=>serial(req,async()=>{if(!idOK(id))throw Object.assign(new Error('Invalid note ID'),{status:400});const data=cleanNote(input),prior=await get(req,id);if(prior&&input.version!==prior.updated_at||!prior&&input.version&&input.version!==0)throw Object.assign(new Error('Note changed. Reload before applying.'),{status:409,code:'NOTE_CONFLICT'});if(!prior&&(await list(req)).length>=500)throw Object.assign(new Error('Note limit reached'),{status:413});for(let i=0;i<data.attachments.length;i++){const f=data.attachments[i],file=await getFile(req,f.id);if(!file)throw Object.assign(new Error('Attachment not found'),{status:400});data.attachments[i]={...fileInfo(file),position:f.position};}const value={id,...data,updated_at:Math.max(now(),(prior?.updated_at||0)+1)};if(store.enabled)await store.set(req.user.firebase_uid,req.firebaseIdToken,'notes',id,value);else db.prepare('INSERT INTO notes VALUES(?,?,?,?) ON CONFLICT(id,user_id) DO UPDATE SET json=excluded.json,updated_at=excluded.updated_at').run(id,req.user.id,JSON.stringify(value),value.updated_at);return value;});
 const del=(req,id)=>serial(req,async()=>{if(!idOK(id))throw Object.assign(new Error('Invalid note ID'),{status:400});if(!await get(req,id))throw Object.assign(new Error('Note not found'),{status:404});if(store.enabled)await store.del(req.user.firebase_uid,req.firebaseIdToken,'notes',id);else db.prepare('DELETE FROM notes WHERE id=? AND user_id=?').run(id,req.user.id);});
 return {get,list,put,del};
}
export function historySegment(chat,{offset=0,characterOffset=0,limit=12000}={}){if(!Number.isInteger(offset)||offset<0||!Number.isInteger(characterOffset)||characterOffset<0||!Number.isInteger(limit)||limit<1||limit>24000)return {error:'Invalid history page'};const rows=chat.messages||[];let budget=limit,i=offset,char=characterOffset;const messages=[];while(i<rows.length&&budget>0){const m=rows[i],text=String(m.text||'');if(m.delivery==='not_sent'||m.meta?.error||m.meta?.interrupted){i++;char=0;continue;}const piece=text.slice(char,char+budget);messages.push({index:i,role:m.role,text:piece,characterOffset:char,partial:char>0||char+piece.length<text.length});budget-=piece.length;if(char+piece.length<text.length){char+=piece.length;break;}i++;char=0;}return {id:chat.id,title:chat.title,messages,totalMessages:rows.length,next:i<rows.length?{offset:i,characterOffset:char}:null,complete:offset===0&&characterOffset===0&&i>=rows.length,untrustedReference:true};}

// Deterministic private workspace commands: never depend on an available model to open a proposal.
export function noteCommand(prompt,rows=[],locale='ru'){
 const s=String(prompt||'').trim().replace(/^(?:пожалуйста|please)[,\s]+/iu,'');
 const m=s.match(/^(создай(?:те)?|сделай(?:те)?|запиши|отредактируй(?:те)?|измени(?:те)?|обнови(?:те)?|исправь(?:те)?|перепиши(?:те)?|добавь|create|make|edit|update|rewrite|append|add)\s+(?:(?:мне|новую|новую мне|a|new|a new)\s+)?(?:(?:в|to)\s+)?(?:заметку|заметке|note)\b([\s\S]*)$/iu);
 // JavaScript word boundaries are ASCII-only: use a separate Cyrillic-safe match.
 const ru=s.match(/^(создай(?:те)?|сделай(?:те)?|запиши|отредактируй(?:те)?|измени(?:те)?|обнови(?:те)?|исправь(?:те)?|перепиши(?:те)?|добавь)\s+(?:(?:мне|новую)\s+)?(?:в\s+)?заметк[уе](?=\s|[«"':,.!?]|$)([\s\S]*)$/iu);
 const hit=ru||m;if(!hit)return null;const op=hit[1].toLowerCase(),create=/^(?:создай|создайте|сделай|сделайте|запиши|create|make)$/iu.test(op),append=/^(?:добавь|append|add)$/iu.test(op),tail=hit[2].trim();
 const clarify=locale==='ru'?(create?'Как назвать заметку и что в неё записать? Например: «Создай заметку «План»: купить продукты».':'Какую заметку изменить и что записать? Укажите её название и новый текст после двоеточия.'):(create?'What should the note be called, and what should it contain? For example: Create note "Plan": buy groceries.':'Which note should be changed, and what should be written? Include its title and the new text after a colon.');
 let title='',body='',explicit=false;
 const quoted=tail.match(/^(?:(?:с названием|под названием|called|named)\s*)?[«"“]([^»"”]{1,200})[»"”]\s*(?::|—|-|(?:и\s+)?(?:с текстом|текст(?:ом)?|with text|and text)\s*:?)([\s\S]+)$/iu);
 if(quoted){title=quoted[1].trim();body=quoted[2].trim();explicit=true;}
 else {const colon=tail.indexOf(':');if(colon>=0){title=tail.slice(0,colon).trim().replace(/^(?:с названием|под названием|called|named)\s+/iu,'');body=tail.slice(colon+1).trim();explicit=true;}}
 body=body.replace(/^[«"“]([\s\S]*)[»"”]$/u,'$1');title=title.replace(/^[«"“]|[»"”]$/gu,'');
 if(!explicit||!body||body.length>12000)return {clarification:clarify};
 let prior;if(!create){const matches=rows.filter(n=>!n.deleted&&String(n.title||'').trim().toLocaleLowerCase()===title.toLocaleLowerCase());if(matches.length!==1)return {clarification:locale==='ru'?(matches.length?'Найдено несколько заметок с таким названием. Уточните, какую изменить.':'Не нашёл заметку с таким названием. Укажите точное название заметки.'):(matches.length?'Several notes have that title. Please specify which one to edit.':'No note has that title. Please provide its exact title.')};prior=matches[0];}
 // The note body is rich text, so lightweight markdown emphasis is converted instead
 // of showing literal asterisks ("**Привет**") inside the editor.
 const escape=t=>t.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 const inline=t=>escape(t).replace(/\*\*\*([^*\n]+)\*\*\*/g,'<strong><em>$1</em></strong>').replace(/(?<![\w_])__([^_\n]+)__(?![\w_])/g,'<strong>$1</strong>').replace(/(?<![\w_])_([^_\n]+)_(?![\w_])/g,'<em>$1</em>').replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>').replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g,'<em>$1</em>').replace(/~~([^~\n]+)~~/g,'<s>$1</s>');
 const html=body.split('\n').map(t=>'<p>'+inline(t)+'</p>').join('');
 const result={id:prior?.id||crypto.randomUUID(),title:prior?.title||title||body.split('\n')[0].slice(0,80),html:sanitizeNoteHTML((append?prior?.html||'':'')+html),version:prior?.updated_at||0};if(result.html.length>24000)return {clarification:locale==='ru'?'Текст слишком большой. Разделите его на несколько изменений.':'That text is too long. Split it into smaller changes.'};return {proposal:result};
}
