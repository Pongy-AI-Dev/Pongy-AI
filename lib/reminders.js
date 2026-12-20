import {reminderWords} from './reminder-language.js';
import {createMailer} from './mail.js';
import crypto from 'node:crypto';import fs from 'node:fs';import path from 'node:path';import webpush from 'web-push';
export function mailErrorCode(error){const code=String(error?.code||'');return ['EAUTH','ETIMEDOUT','ECONNECTION','ESOCKET','EDNS','EENVELOPE','EMESSAGE'].includes(code)?code:'MAIL_REJECTED';}
const DAY=86400000,STEP=300000,idOK=v=>typeof v==='string'&&/^[\w-]{1,64}$/.test(v),fail=(s,status=400)=>Object.assign(Error(s),{status,publicMessage:true});
export {reminderIntent} from './reminder-language.js';

export function validZone(z){try{if(typeof z!=='string'||z.length>80)return false;new Intl.DateTimeFormat('en',{timeZone:z}).format();return true;}catch{return false;}}
function parts(t,z){return Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:z,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(t).filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)]));}
export function localInstant(date,time,zone){if(!validZone(zone)||typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw fail('Некорректные дата, время или часовой пояс.');const [y,m,d]=date.split('-').map(Number),[h,n]=time.split(':').map(Number),target=Date.UTC(y,m-1,d,h,n),check=new Date(target);if(y<2025||y>2100||check.getUTCFullYear()!==y||check.getUTCMonth()!==m-1||check.getUTCDate()!==d)throw fail('Некорректная дата.');let guess=target;for(let i=0;i<4;i++){const p=parts(guess,zone),diff=target-Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute);if(!diff)return guess;guess+=diff;}throw fail('Такого местного времени нет из-за перевода часов. Выберите другое время.');}
export function nextDaily(after,time,zone,count=1){const p=parts(after,zone);for(let day=-1;day<4;day++){const date=new Date(Date.UTC(p.year,p.month-1,p.day+day)).toISOString().slice(0,10);let base;try{base=localInstant(date,time,zone);}catch{continue;}for(let i=0;i<count;i++){const due=base+i*STEP;if(due>after)return due;}}throw fail('Не удалось вычислить следующее время.');}
export function reminderSummary(v){const s=String(v||'').replace(/<[^>]*>/g,' ').replace(/[\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim();if(!s)throw fail('Укажите текст напоминания.');if(s.length<=240)return s;const first=s.slice(0,240).match(/^.*?[.!?](?=\s|$)/u)?.[0];return first||s.slice(0,237).replace(/\s+\S*$/,'')+'…';}
export function cleanReminder(v,at){if(!v||!validZone(v.zone)||!['daily','once'].includes(v.mode))throw fail('Некорректный режим или часовой пояс.');if(typeof v.time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(v.time))throw fail('Укажите время.');const count=v.mode==='daily'?Number(v.count):1;if(!Number.isInteger(count)||count<1||count>10)throw fail('Количество: от 1 до 10.');if(v.text!=null&&(typeof v.text!=='string'||v.text.length>2000))throw fail('Текст: до 2000 символов.');if(v.description!=null&&(typeof v.description!=='string'||v.description.length>2000))throw fail('Описание: до 2000 символов.');if(v.noteId!=null&&!idOK(v.noteId))throw fail('Некорректная заметка.');let next_at=v.mode==='once'?localInstant(v.date,v.time,v.zone):nextDaily(at,v.time,v.zone,count);if(v.mode==='once'&&v.dueAt!=null){if(!Number.isSafeInteger(v.dueAt)||Math.floor(v.dueAt/60000)!==Math.floor(next_at/60000))throw fail('Некорректное точное время.');next_at=v.dueAt;}if(v.mode==='once'&&v.dueAt==null&&next_at<=at&&next_at+60000>at)next_at=at+1000;if(next_at<=at)throw Object.assign(fail('Это время уже прошло. Выберите текущее или будущее время.'),{code:'REMINDER_PAST'});if(next_at>at+366*DAY)throw Object.assign(fail('Выберите дату не позднее чем через год.'),{code:'REMINDER_TOO_FAR'});return {text:reminderSummary((v.text||'').trim()||(v.locale==='ru'?'Напоминание':'Reminder')),...(v.description?.trim()?{description:v.description.trim()}:{}),mode:v.mode,date:v.mode==='once'?v.date:null,time:v.time,zone:v.zone,count,noteId:v.noteId||null,locale:v.locale==='ru'?'ru':'en',enabled:true,next_at};}
export function cleanSubscription(v){let u;try{if(typeof v?.endpoint!=='string'||v.endpoint.length>2048)throw Error();u=new URL(v.endpoint);}catch{throw fail('Некорректная push-подписка.');}const trusted=['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(u.hostname)||/^[a-z0-9-]+\.notify\.windows\.com$/.test(u.hostname);if(!trusted||u.protocol!=='https:'||u.username||u.password||u.port||u.hash)throw fail('Этот push-сервис пока не поддерживается.');const decode=s=>typeof s==='string'&&/^[\w-]+={0,2}$/.test(s)?Buffer.from(s,'base64url'):Buffer.alloc(0);if(decode(v.keys?.p256dh).length!==65||decode(v.keys?.p256dh)[0]!==4||decode(v.keys?.auth).length!==16)throw fail('Некорректные push-ключи.');return {endpoint:u.href,keys:{p256dh:v.keys.p256dh,auth:v.keys.auth}};}
export function createReminders({db,config,now=Date.now,fetchImpl=fetch,pushSend=webpush.sendNotification,transportFactory,autoStart=true}){
 db.exec(`CREATE TABLE IF NOT EXISTS reminders(id TEXT PRIMARY KEY,user_id INTEGER NOT NULL,json TEXT NOT NULL,next_at INTEGER NOT NULL,enabled INTEGER NOT NULL,FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE);CREATE INDEX IF NOT EXISTS reminders_due ON reminders(enabled,next_at);CREATE TABLE IF NOT EXISTS reminder_events(id TEXT PRIMARY KEY,reminder_id TEXT NOT NULL,user_id INTEGER NOT NULL,chat_id TEXT NOT NULL,json TEXT NOT NULL,created_at INTEGER NOT NULL,hidden INTEGER NOT NULL DEFAULT 0);CREATE INDEX IF NOT EXISTS reminder_events_user ON reminder_events(user_id,created_at);CREATE TABLE IF NOT EXISTS reminder_targets(user_id INTEGER PRIMARY KEY,chat_id TEXT);CREATE TABLE IF NOT EXISTS reminder_push(user_id INTEGER NOT NULL,endpoint TEXT NOT NULL,json TEXT NOT NULL,PRIMARY KEY(user_id,endpoint));`);
 if(!db.prepare('PRAGMA table_info(reminder_events)').all().some(c=>c.name==='seen_at'))db.exec('ALTER TABLE reminder_events ADD COLUMN seen_at INTEGER');
 if(!db.prepare('PRAGMA table_info(reminder_targets)').all().some(c=>c.name==='message_count'))db.exec('ALTER TABLE reminder_targets ADD COLUMN message_count INTEGER NOT NULL DEFAULT 0');
 const legacyKey=path.join(config.dataDir,'reminder-vapid.json'),keyfile=config.reminderKeyPath||legacyKey;
 const validKeys=v=>v&&typeof v.publicKey==='string'&&typeof v.privateKey==='string'&&/^[\w-]+$/.test(v.publicKey)&&Buffer.from(v.publicKey,'base64url').length===65&&/^[\w-]+$/.test(v.privateKey)&&Buffer.from(v.privateKey,'base64url').length===32;
 // Store the VAPID identity in SQLite so the encrypted Firestore database snapshot preserves it across Render instance replacements.
 db.exec('CREATE TABLE IF NOT EXISTS reminder_vapid_keys(id INTEGER PRIMARY KEY CHECK(id=1),public_key TEXT NOT NULL,private_key TEXT NOT NULL,created_at INTEGER NOT NULL)');
 const storedKeys=db.prepare('SELECT public_key,private_key FROM reminder_vapid_keys WHERE id=1').get();
 let keys;
 if(storedKeys){
  keys={publicKey:storedKeys.public_key,privateKey:storedKeys.private_key};
  if(!validKeys(keys))throw new Error('Persisted VAPID keys are invalid; refusing to rotate push identity.');
 }else{
  try{keys=JSON.parse(fs.readFileSync(keyfile,'utf8'));if(!validKeys(keys))throw Error('Invalid VAPID file');}
  catch(e){if(e.code!=='ENOENT')throw e;try{keys=JSON.parse(fs.readFileSync(legacyKey,'utf8'));if(!validKeys(keys))throw Error('Invalid VAPID file');}catch(old){if(old.code!=='ENOENT')throw old;keys=webpush.generateVAPIDKeys();}
   fs.mkdirSync(path.dirname(keyfile),{recursive:true,mode:0o700});const temp=keyfile+'.'+crypto.randomBytes(6).toString('hex')+'.tmp';fs.writeFileSync(temp,JSON.stringify(keys),{mode:0o600,flag:'wx'});
   try{try{fs.linkSync(temp,keyfile);}catch(err){if(err.code!=='EEXIST')throw err;}keys=JSON.parse(fs.readFileSync(keyfile,'utf8'));if(!validKeys(keys))throw Error('Invalid VAPID file');}finally{fs.unlinkSync(temp);}
  }
  db.prepare('INSERT OR IGNORE INTO reminder_vapid_keys(id,public_key,private_key,created_at) VALUES(1,?,?,?)').run(keys.publicKey,keys.privateKey,now());
  const persisted=db.prepare('SELECT public_key,private_key FROM reminder_vapid_keys WHERE id=1').get();
  keys={publicKey:persisted?.public_key,privateKey:persisted?.private_key};
  if(!validKeys(keys))throw new Error('Could not persist a valid VAPID identity.');
 }
 let closed=false,timer;const flights=new Set(),workers={email:0,push:0};
 const mailer=createMailer({config,fetchImpl,transportFactory});
 const channels=()=>({chat:true,email:mailer.configured,push:true,requiresRunningServer:true,persistentStorageRequired:true});
 const list=user=>db.prepare('SELECT id,json FROM reminders WHERE user_id=? ORDER BY next_at LIMIT 100').all(user).map(r=>({id:r.id,...JSON.parse(r.json)}));
 function put(user,v,id=crypto.randomUUID()){if(!idOK(id))throw fail('Некорректное напоминание.');const old=db.prepare('SELECT * FROM reminders WHERE id=?').get(id);if(old&&old.user_id!==user)throw fail('Напоминание не найдено.',404);if(v?.enabled===false){if(!old)throw fail('Напоминание не найдено.',404);const data={...JSON.parse(old.json),enabled:false};db.prepare('UPDATE reminders SET json=?,enabled=0 WHERE id=?').run(JSON.stringify(data),id);return {id,...data};}const data=cleanReminder(v,now());if(!old&&list(user).length>=100||list(user).filter(r=>r.id!==id&&r.enabled).length>=30)throw fail('Лимит: 30 активных и 100 сохранённых напоминаний.',429);data.created_at=old?JSON.parse(old.json).created_at:now();db.prepare('INSERT INTO reminders VALUES(?,?,?,?,1) ON CONFLICT(id) DO UPDATE SET json=excluded.json,next_at=excluded.next_at,enabled=1').run(id,user,JSON.stringify(data),data.next_at);return {id,...data};}
 const remove=(user,id)=>{if(!db.prepare('SELECT id FROM reminders WHERE user_id=? AND id=?').get(user,id))throw fail('Напоминание не найдено.',404);return db.prepare('DELETE FROM reminders WHERE user_id=? AND id=?').run(user,id);};
 const target=(user,id,count=0)=>{if(idOK(id))db.prepare('INSERT INTO reminder_targets(user_id,chat_id,message_count) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET chat_id=excluded.chat_id,message_count=excluded.message_count').run(user,id,Math.max(0,Math.min(1000,Number(count)||0)));};
 const events=user=>db.prepare('SELECT * FROM reminder_events WHERE user_id=? AND hidden=0 ORDER BY created_at DESC LIMIT 1000').all(user).reverse().map(r=>({id:r.id,reminderId:r.reminder_id,chatId:r.chat_id,createdAt:r.created_at,...JSON.parse(r.json)}));
 function merge(user,chats){const out=chats.map(c=>({...c,messages:[...(c.messages||[])]})),map=new Map(out.map(c=>[c.id,c]));for(const e of events(user)){if(e.kind)continue;let c=map.get(e.chatId);if(!c){c={id:e.chatId,title:e.locale==='ru'?'Напоминания':'Reminders',messages:[],pinned:false,updated_at:e.createdAt};out.push(c);map.set(c.id,c);}if(!c.messages.some(m=>m.meta?.id===e.id)&&c.messages.length<1000)c.messages.push({role:'assistant',text:(e.locale==='ru'?'Напоминание: ':'Reminder: ')+e.text,createdAt:e.createdAt,meta:{id:e.id,startTime:e.createdAt,endTime:e.createdAt}});c.updated_at=Math.max(c.updated_at||0,e.createdAt);}return out.sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.updated_at-a.updated_at);}
 function hideChat(user,id){db.prepare('UPDATE reminder_events SET hidden=1 WHERE user_id=? AND chat_id=?').run(user,id);db.prepare('DELETE FROM reminder_targets WHERE user_id=? AND chat_id=?').run(user,id);}
 function subscribe(user,v){const sub=cleanSubscription(v);if(db.prepare('SELECT COUNT(*) n FROM reminder_push WHERE user_id=?').get(user).n>=5&&!db.prepare('SELECT 1 FROM reminder_push WHERE user_id=? AND endpoint=?').get(user,sub.endpoint))throw fail('Лимит: 5 устройств.',429);db.transaction(()=>{db.prepare('DELETE FROM reminder_push WHERE endpoint=? AND user_id<>?').run(sub.endpoint,user);db.prepare('INSERT INTO reminder_push VALUES(?,?,?) ON CONFLICT(user_id,endpoint) DO UPDATE SET json=excluded.json').run(user,sub.endpoint,JSON.stringify(sub));})();return {ok:true};}
 const unsubscribe=(user,endpoint)=>db.prepare('DELETE FROM reminder_push WHERE user_id=? AND endpoint=?').run(user,String(endpoint||''));
 function collect(){const at=now();db.transaction(()=>{for(const r of db.prepare('SELECT * FROM reminders WHERE enabled=1 AND next_at<=? ORDER BY next_at LIMIT 100').all(at)){const d=JSON.parse(r.json),id='rem-'+crypto.createHash('sha256').update(r.id+':'+r.next_at).digest('hex').slice(0,48);const last=db.prepare('SELECT chat_id,message_count FROM reminder_targets WHERE user_id=?').get(r.user_id);let chat=last?.chat_id||db.prepare('SELECT id FROM chats WHERE user_id=? ORDER BY updated_at DESC LIMIT 1').get(r.user_id)?.id||'reminders-'+r.user_id;const local=db.prepare('SELECT messages FROM chats WHERE user_id=? AND id=?').get(r.user_id,chat);let count=Math.max(last?.message_count||0,local?JSON.parse(local.messages).length:0);if(count>=999){chat='reminders-'+crypto.randomUUID();count=0;}target(r.user_id,chat,count+1);db.prepare('INSERT OR IGNORE INTO reminder_events(id,reminder_id,user_id,chat_id,json,created_at) VALUES(?,?,?,?,?,?)').run(id,r.id,r.user_id,chat,JSON.stringify({text:d.text,...(d.description?{description:d.description}:{}),locale:d.locale,scheduledAt:r.next_at,lateByMs:Math.max(0,at-r.next_at),email:'pending',push:'pending',attempts:0,retry_at:at}),at);if(d.mode==='once'){d.enabled=false;d.completed_at=at;}else d.next_at=nextDaily(Math.max(at,r.next_at),d.time,d.zone,d.count);db.prepare('UPDATE reminders SET json=?,next_at=?,enabled=? WHERE id=?').run(JSON.stringify(d),d.next_at,d.enabled?1:0,r.id);}})();}

 function enqueueNotification(user,kind,locale='en',id=crypto.randomUUID(),deliverChannels=true){
  if(closed||!['ready','error'].includes(kind))return false;
  if(db.prepare("SELECT COUNT(*) n FROM reminder_events WHERE user_id=? AND created_at>=? AND json_extract(json,'$.kind') IS NOT NULL").get(user,now()-DAY).n>=100)return false;
  const key='notice-'+crypto.createHash('sha256').update(String(user)+':'+id).digest('hex').slice(0,48),ru=locale==='ru',text=kind==='ready'?(ru?'Ответ Pongy AI готов. Откройте чат, чтобы прочитать его.':'Your Pongy AI answer is ready. Open the chat to read it.'):(ru?'Не удалось завершить ответ Pongy AI. Откройте чат для подробностей.':'Pongy AI could not finish the answer. Open the chat for details.');
  return db.prepare('INSERT OR IGNORE INTO reminder_events(id,reminder_id,user_id,chat_id,json,created_at) VALUES(?,?,?,?,?,?)').run(key,key,user,'notifications-'+user,JSON.stringify({kind,text,locale:ru?'ru':'en',email:deliverChannels?'pending':'disabled',push:deliverChannels?'pending':'disabled',attempts:0,retry_at:now()}),now()).changes>0;
 }
 const retryLimit=8,recoveryWindow=48*60*60*1000;
 const backoff=n=>[60000,120000,300000,900000,3600000,10800000,21600000,21600000][Math.max(0,Math.min(7,n-1))];
 const persist=(id,e)=>{if(!closed)db.prepare('UPDATE reminder_events SET json=? WHERE id=?').run(JSON.stringify(e),id);};
 function commitChannel(id,channel,e){
  if(closed)return;const fields=channel==='email'?['email','emailAttempts','emailSentAt','emailRetryAt','emailError']:['push','pushAttempts','pushSentAt','pushDelivered','pushRetryAt'],patch={};
  for(const key of fields)if(e[key]!==undefined)patch[key]=e[key];
  db.prepare('UPDATE reminder_events SET json=json_patch(json,?) WHERE id=?').run(JSON.stringify(patch),id);
  const saved=db.prepare('SELECT json FROM reminder_events WHERE id=?').get(id);if(saved){const all=JSON.parse(saved.json),due=['email','push'].filter(k=>all[k]==='pending').map(k=>all[k+'RetryAt']??all.retry_at??0);db.prepare("UPDATE reminder_events SET json=json_set(json,'$.attempts',?,'$.retry_at',?) WHERE id=?").run(Math.max(all.emailAttempts||0,all.pushAttempts||0),due.length?Math.min(...due):now(),id);}
 }
 async function deliver(row,channel){
  const e=JSON.parse(row.json),retryKey=channel+'RetryAt';if((e[retryKey]??e.retry_at??0)>now()||e[channel]!=='pending')return;
  const u=db.prepare('SELECT email,email_verified FROM users WHERE id=?').get(row.user_id);if(closed)return;if(!u){e[channel]='account_missing';commitChannel(row.id,channel,e);return;}
  const attempts=channel+'Attempts';e[attempts]=Number(e[attempts])||0;
  if(channel==='push'){
   const subs=db.prepare('SELECT endpoint,json FROM reminder_push WHERE user_id=?').all(row.user_id),sent=new Set(Array.isArray(e.pushDelivered)?e.pushDelivered:[]);
   if(!subs.length)e.push='no_subscription';else{
    e.pushAttempts++;let failed=false,delivered=false;
    for(const sub of subs){
     if(closed)return;if(!db.prepare('SELECT 1 FROM reminder_push WHERE user_id=? AND endpoint=?').get(row.user_id,sub.endpoint))continue;
     const key=crypto.createHash('sha256').update(sub.endpoint).digest('hex');if(sent.has(key)){delivered=true;continue;}
     try{await pushSend(JSON.parse(sub.json),JSON.stringify({id:row.id,title:e.kind?'Pongy AI':e.locale==='ru'?'Напоминание Pongy AI':'Pongy AI reminder',body:e.text,url:'/'}),{TTL:86400,timeout:8000,vapidDetails:{subject:'https://pongy-ai.devs.surf/',...keys}});sent.add(key);delivered=true;e.pushSentAt=now();e.pushDelivered=[...sent].slice(-10);commitChannel(row.id,channel,e);}
     catch(err){if([404,410].includes(err.statusCode))unsubscribe(row.user_id,sub.endpoint);else failed=true;}
    }
    e.push=failed?(e.pushAttempts>=retryLimit?'failed':'pending'):delivered?'sent':'no_subscription';
   }
  }else{
   if(!channels().email)e.email='not_configured';else if(!u.email_verified)e.email='unverified';
   else try{e.emailAttempts++;await mailer.send({to:u.email,subject:e.kind?'Pongy AI':e.locale==='ru'?'Pongy AI — напоминание':'Pongy AI — reminder',text:e.text+(e.description&&e.description!==e.text?'\n\n'+e.description:''),id:row.id});e.email='sent';e.emailSentAt=now();e.emailError='';}catch(err){e.emailError=mailErrorCode(err);e.email=e.emailAttempts>=retryLimit?'failed':'pending';}
  }
  e[retryKey]=e[channel]==='pending'?now()+backoff(e[attempts]||1):0;commitChannel(row.id,channel,e);
 }

 function recover(){
  const candidates=db.prepare("SELECT e.* FROM reminder_events e JOIN users u ON u.id=e.user_id WHERE e.created_at>=? AND ((json_extract(e.json,'$.email') IN ('not_configured','unverified') AND ?=1 AND u.email_verified=1) OR (json_extract(e.json,'$.push')='no_subscription' AND e.created_at>=? AND EXISTS(SELECT 1 FROM reminder_push p WHERE p.user_id=e.user_id)) OR (json_extract(e.json,'$.email')='failed' AND json_extract(e.json,'$.emailAttempts') IS NULL) OR (json_extract(e.json,'$.push')='failed' AND json_extract(e.json,'$.pushAttempts') IS NULL)) ORDER BY e.created_at,e.id LIMIT 200").all(now()-recoveryWindow,channels().email?1:0,now()-3600000);
  for(const row of candidates){const e=JSON.parse(row.json);let changed=false;if(e.email==='failed'&&e.emailAttempts==null){e.email='pending';e.emailAttempts=Math.min(7,Number(e.attempts)||3);e.emailRetryAt=now();changed=true;}if(e.push==='failed'&&e.pushAttempts==null){e.push='pending';e.pushAttempts=Math.min(7,Number(e.attempts)||3);e.pushRetryAt=now();changed=true;}if(['not_configured','unverified'].includes(e.email)&&channels().email&&db.prepare('SELECT email_verified FROM users WHERE id=?').get(row.user_id)?.email_verified){e.email='pending';e.emailAttempts=0;e.emailRetryAt=now();changed=true;}
   if(e.push==='no_subscription'&&row.created_at>=now()-3600000&&db.prepare('SELECT 1 FROM reminder_push WHERE user_id=? LIMIT 1').get(row.user_id)){e.push='pending';e.pushAttempts=0;e.pushRetryAt=now();changed=true;}
   if(changed){e.retry_at=now();persist(row.id,e);}
  }
 }
 async function pump(channel){
  const limit=channel==='email'?2:3;if(closed||workers[channel]>=limit)return;workers[channel]++;
  try{while(!closed){
   const row=db.prepare("SELECT * FROM reminder_events WHERE json_extract(json,'$."+channel+"')='pending' AND COALESCE(json_extract(json,'$."+channel+"RetryAt'),json_extract(json,'$.retry_at'),0)<=? ORDER BY CASE WHEN json_extract(json,'$.kind') IS NULL THEN 0 ELSE 1 END,created_at,id LIMIT 100").all(now()).find(r=>!flights.has(channel+':'+r.id));
   if(!row)break;const key=channel+':'+row.id;flights.add(key);
   try{await deliver(row,channel);}catch{if(!closed){const e=JSON.parse(row.json);e[channel+'RetryAt']=now()+60000;commitChannel(row.id,channel,e);}}finally{flights.delete(key);}
  }}finally{workers[channel]--;}
 }
 async function tick(){
  if(closed)return;collect();recover();db.prepare('DELETE FROM reminder_events WHERE created_at<?').run(now()-90*DAY);
  // Independent bounded workers: SMTP stalls never block push or collecting due reminders.
  await Promise.all([pump('push'),pump('push'),pump('push'),pump('email'),pump('email')]);
 }

 function notifications(user){return db.prepare('SELECT id,json,created_at,seen_at FROM reminder_events WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 200').all(user).map(row=>{const e=JSON.parse(row.json);return {id:row.id,text:e.text,kind:e.kind||'reminder',createdAt:row.created_at,scheduledAt:e.scheduledAt||null,readAt:row.seen_at||null,importance:e.kind==='error'?3:!e.kind?2:1,email:e.email,push:e.push,lateByMs:e.lateByMs||0};});}
 function markRead(user,ids){if(!Array.isArray(ids)||ids.length>200||ids.some(id=>typeof id!=='string'||id.length>100))throw fail('Invalid notification IDs');const update=db.prepare('UPDATE reminder_events SET seen_at=COALESCE(seen_at,?) WHERE user_id=? AND id=?');db.transaction(()=>{for(const id of ids)update.run(now(),user,id);})();return {ok:true};}
 if(autoStart){queueMicrotask(()=>tick().catch(()=>{}));timer=setInterval(()=>{void tick().catch(()=>{});},5000);timer.unref();}return {refresh(){if(closed)return;collect();void tick().catch(()=>{});},notifications,markRead,list,put,remove,target,events,merge,enqueueNotification,hideChat,subscribe,unsubscribe,tick,channels,publicKey:keys.publicKey,close(){closed=true;clearInterval(timer);mailer.close();}};
}
