import {createHash,randomUUID} from 'node:crypto';
import {REASONING_FACTORS,normalizeReasoningMode,resolveAutoReasoning} from './reasoning-policy.js';
export const FREE_WEEKLY_LIMIT=80,PAID_WEEKLY_LIMIT=500,CHAT_LIMIT=1000;
export function weekStart(time=Date.now()){
 const d=new Date(time);d.setUTCHours(0,0,0,0);d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));return d.toISOString().slice(0,10);
}
export function nextWeekStart(time=Date.now()){
 return new Date(Date.parse(weekStart(time)+'T00:00:00Z')+7*86400000).toISOString();
}
export function fingerprint(text,attachments=[]){return createHash('sha256').update(JSON.stringify([String(text).normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase(),attachments.slice().sort()])).digest('hex')}
export function requestCost({text='',messages=[],attachments=0,thinking='auto',model='standard',agent,profile='general',hasTools=false,smart=true,memory=false}={}){
 const value=String(text),length=value.length;let cost=length<=160?.25:length<=800?.5:length<=4000?1:length<=16000?2:4;
 if(value.includes(String.fromCharCode(96).repeat(3))||/(?:debug|refactor|implement|algorithm|исправ.{0,20}код|разработ|алгоритм)/iu.test(value))cost=Math.max(cost,1.5);
 const context=messages.reduce((n,m)=>n+(typeof m.content==='string'?m.content.length:JSON.stringify(m.content||'').replace(/data:image\/[^;]+;base64,[A-Za-z0-9+/=]+/g,'[image]').length),0);
 cost+=Math.min(2,Math.floor(context/16000)*.5)+Math.min(2,Math.max(0,Number(attachments)||0)*.5);
 const normalized=smart===false?'off':normalizeReasoningMode(thinking,'medium');
 const level=normalized==='auto'?resolveAutoReasoning({text:value,profile,attachments,hasTools}):normalized;
 const thinkingFactor=REASONING_FACTORS[level]??REASONING_FACTORS.medium;
 const modelFactor=agent==='extra'||model==='extra'?1.5:agent==='plasmon'||model==='plasmon'?.1:agent?1:({low:1,standard:1,extra:1.5}[model]||1);
 return Math.min(80,Math.max(.01,Math.round((cost+(memory===true?0.5:0))*thinkingFactor*modelFactor*100)/100));
}
export function completionCost(base,{outputChars=0,tools=0}={}){return Math.min(8,Math.max(0,Number(base)||0)+Math.min(2,Math.floor(Math.max(0,outputChars)/4000)*.25)+Math.min(2,Math.max(0,tools)*.25));}
export function createChatPolicy(db){
 const active=new Set();
 db.exec('CREATE TABLE IF NOT EXISTS message_daily(account TEXT NOT NULL,day TEXT NOT NULL,n REAL NOT NULL,PRIMARY KEY(account,day)); CREATE TABLE IF NOT EXISTS message_weekly(account TEXT NOT NULL,week TEXT NOT NULL,n REAL NOT NULL,PRIMARY KEY(account,week)); CREATE TABLE IF NOT EXISTS message_policy(account TEXT NOT NULL,chat TEXT NOT NULL,fingerprint TEXT NOT NULL,repeats INTEGER NOT NULL,n INTEGER NOT NULL,PRIMARY KEY(account,chat)); CREATE TABLE IF NOT EXISTS message_reservations(token TEXT PRIMARY KEY,account TEXT NOT NULL,chat TEXT NOT NULL,day TEXT NOT NULL,cost REAL NOT NULL,state TEXT NOT NULL,created_at INTEGER NOT NULL,quota_limit REAL NOT NULL DEFAULT 80);');
 // Migrate the old per-day ledger once. The weekly bucket starts on Monday UTC.
 const legacy=new Map();
 for(const row of db.prepare('SELECT account,day,n FROM message_daily').all()){
  const week=weekStart(Date.parse(String(row.day)+'T00:00:00Z')),key=row.account+'\u0000'+week;
  const item=legacy.get(key)||{account:row.account,week,n:0};item.n+=Number(row.n)||0;legacy.set(key,item);
 }
 const migrate=db.prepare('INSERT OR IGNORE INTO message_weekly(account,week,n) VALUES(?,?,?)');
 for(const item of legacy.values())migrate.run(item.account,item.week,item.n);
 if(!db.prepare('PRAGMA table_info(message_reservations)').all().some(c=>c.name==='quota_limit'))db.exec('ALTER TABLE message_reservations ADD COLUMN quota_limit REAL NOT NULL DEFAULT 80');
 if(!db.prepare('PRAGMA table_info(message_policy)').all().some(c=>c.name==='pending'))db.exec("ALTER TABLE message_policy ADD COLUMN pending TEXT NOT NULL DEFAULT ''; ALTER TABLE message_policy ADD COLUMN pending_at INTEGER NOT NULL DEFAULT 0; UPDATE message_policy SET repeats=0;");
 if(!db.prepare('PRAGMA table_info(message_policy)').all().some(c=>c.name==='answer'))db.exec("ALTER TABLE message_policy ADD COLUMN answer TEXT NOT NULL DEFAULT ''");
 function refund(row){
  if(!row||row.state!=='pending')return;
  const week=weekStart(Date.parse(String(row.day)+'T00:00:00Z'));
  db.prepare('UPDATE message_weekly SET n=MAX(0,n-?) WHERE account=? AND week=?').run(row.cost,row.account,week);
  db.prepare("UPDATE message_reservations SET state='refunded' WHERE token=? AND state='pending'").run(row.token);
 }
 db.transaction(()=>{for(const row of db.prepare("SELECT * FROM message_reservations WHERE state='pending'").all())refund(row);db.prepare("UPDATE message_policy SET pending='',pending_at=0,repeats=MAX(0,repeats-1) WHERE pending<>''").run();})();
 const reserve=db.transaction((account,chat,text,attachments,count,time,ownApi,options)=>{
  const week=weekStart(time),limit=options?.paid===true?PAID_WEEKLY_LIMIT:FREE_WEEKLY_LIMIT;
  let prior=db.prepare('SELECT * FROM message_policy WHERE account=? AND chat=?').get(account,chat);
  if(prior?.pending&&!active.has(prior.pending)&&prior.pending_at<=time-120000){refund(db.prepare('SELECT * FROM message_reservations WHERE token=?').get(prior.pending));db.prepare("UPDATE message_policy SET pending='',pending_at=0,repeats=MAX(0,repeats-1) WHERE account=? AND chat=?").run(account,chat);prior=db.prepare('SELECT * FROM message_policy WHERE account=? AND chat=?').get(account,chat);}
  const used=db.prepare('SELECT n FROM message_weekly WHERE account=? AND week=?').get(account,week)?.n||0,hash=fingerprint(text,attachments),repeat=prior?.fingerprint===hash&&!prior.pending?prior.repeats+1:1,n=Math.max(prior?.n||0,count||0);
  if(n+2>CHAT_LIMIT)return {code:'CHAT_LIMIT',status:409};
  if(prior?.pending)return {code:'AI_BUSY',status:409};
  if(repeat>=5)return {code:'DUPLICATE_MESSAGE',status:409};
  if(!ownApi&&used>=limit)return {code:'WEEKLY_LIMIT',status:429};
  const requested=Number.isFinite(options?.cost)?Math.max(.25,Math.min(8,Math.ceil(options.cost*4)/4)):1,cost=ownApi?0:Math.min(requested,limit-used),token=randomUUID();
  if(cost)db.prepare('INSERT INTO message_weekly VALUES(?,?,?) ON CONFLICT(account,week) DO UPDATE SET n=n+excluded.n').run(account,week,cost);
  db.prepare("INSERT INTO message_reservations(token,account,chat,day,cost,state,created_at,quota_limit) VALUES(?,?,?,?,?,'pending',?,?)").run(token,account,chat,week,cost,time,limit);
  db.prepare('INSERT INTO message_policy(account,chat,fingerprint,repeats,n,pending,pending_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(account,chat) DO UPDATE SET fingerprint=excluded.fingerprint,repeats=excluded.repeats,n=excluded.n,pending=excluded.pending,pending_at=excluded.pending_at').run(account,chat,hash,repeat,n+2,token,time);
  const cutoff=weekStart(time-21*86400000);db.prepare('DELETE FROM message_weekly WHERE week<?').run(cutoff);db.prepare("DELETE FROM message_reservations WHERE day<? AND state<>'pending'").run(cutoff);
  return {repeat,remaining:ownApi?null:limit-used-cost,limit,week,token,cost,previousAnswer:prior?.fingerprint===hash?prior.answer||'':''};
 });
 const settle=db.transaction((account,chat,token,success,answer,metrics)=>{
  const row=db.prepare('SELECT * FROM message_reservations WHERE token=? AND account=? AND chat=?').get(token,account,chat);if(!row||row.state!=='pending')return false;
  if(!success)refund(row);else{
   if(row.cost&&metrics){const used=db.prepare('SELECT n FROM message_weekly WHERE account=? AND week=?').get(account,row.day)?.n||0,extra=Math.min(Math.max(0,(Number(row.quota_limit)||FREE_WEEKLY_LIMIT)-used),Math.max(0,completionCost(row.cost,metrics)-row.cost));if(extra)db.prepare('UPDATE message_weekly SET n=n+? WHERE account=? AND week=?').run(extra,account,row.day);}
   db.prepare("UPDATE message_reservations SET state='completed' WHERE token=?").run(token);
  }
  db.prepare("UPDATE message_policy SET repeats=CASE WHEN ? THEN repeats ELSE MAX(0,repeats-1) END,answer=CASE WHEN ? THEN ? ELSE answer END,pending='',pending_at=0 WHERE account=? AND chat=? AND pending=?").run(success?1:0,success?1:0,String(answer).slice(0,1000000),account,chat,token);return true;
 });
 return {reserve:(account,chat,text,attachments=[],count=0,time=Date.now(),ownApi=false,options)=>{const result=reserve(account,chat,text,attachments,count,time,ownApi,options);if(result.token)active.add(result.token);return result;},settle:(account,chat,token,success,answer='',metrics)=>{const changed=settle(account,chat,token,success,answer,metrics);if(changed)active.delete(token);return changed;}};
}
export function wantsChatReading(text,chats=[],currentId){if(/прочти|прочитай|изучи|\bread\b|\breview\b/i.test(text)&&chats.some(c=>c.id!==currentId&&String(c.title||'').trim().length>=2&&String(text).normalize('NFKC').toLowerCase()!==String(c.title).normalize('NFKC').toLowerCase()&&String(text).normalize('NFKC').toLowerCase().includes(String(c.title).normalize('NFKC').toLowerCase())))return true;return /(?:проч(?:ти|итай|итать)|изучи|читай|материал.{0,20}чат|продолж.{0,30}(?:прошл|предыдущ|чат)|read|review|continue.{0,25}(?:previous|last|chat))/i.test(text)&&/чат|chat|conversation/i.test(text)}
export function selectChat(text,chats,currentId){const current=chats.find(c=>c.id===currentId);if(current&&/(?:текущ|активн|этот|этом|наше[мй]|нашего|current|active|this)\s*(?:чат|chat|conversation)/i.test(String(text)))return current;const rows=chats.filter(c=>c.id!==currentId),key=s=>String(s).normalize('NFKC').toLocaleLowerCase().replace(/\s+/g,' ').trim(),q=key(text),matches=rows.filter(c=>key(c.title).length>=2&&q.includes(key(c.title)));
 if(matches.length===1)return matches[0];if(matches.length>1)return null;
 if(/прошл|предыдущ|последн|previous|last/i.test(text))return rows.sort((a,b)=>Number(b.updated_at||b.updatedAt||0)-Number(a.updated_at||a.updatedAt||0))[0]||null;return null;
}
export function chatReference(chat,budget=120000){const messages=[];let length=0;for(const m of chat.messages||[]){if(m.delivery==='not_sent')continue;const text=String(m.text||'');if(length+text.length>budget)break;messages.push({role:m.role,text});length+=text.length}return {title:chat.title,messages,totalMessages:(chat.messages||[]).filter(m=>m.delivery!=='not_sent').length,complete:messages.length===(chat.messages||[]).filter(m=>m.delivery!=='not_sent').length,attachmentsIncluded:false}}


const MEMORY_STOP_WORDS=new Set(['это','как','что','где','когда','почему','чтобы','тогда','тоже','ещё','еще','уже','надо','нужно','можно','меня','мне','мой','моя','мои','твой','твоя','твои','наш','наша','наши','для','при','про','или','если','после','перед','через','между','этот','эта','эти','the','and','for','with','from','that','this','there','here','when','where','what','why','how','then','than','also','just','please','could','would','should','have','has','had','your','you','our','their','they','them','into','onto','about','previous','earlier','last','привет','здравствуйте','здравствуй','добрый','доброго','спасибо','пожалуйста','hello','hi','hey','thanks','thank','goodbye']);
function memoryTokens(value){
 const tokens=String(value||'').normalize('NFKC').toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[];
 const stem=token=>/^[а-яё]+$/u.test(token)?token.replace(/(?:иями|ями|ами|ого|его|ому|ему|ыми|ими|ая|яя|ое|ее|ые|ие|ий|ый|ой|ая|яя|ов|ев|ам|ям|ах|ях|ом|ем|ия|ию|ию|ую|юю|а|я|ы|и|е|у|ю|ь)$/u,''):token;
 return [...new Set(tokens.filter(token=>!MEMORY_STOP_WORDS.has(token)).map(stem).filter(token=>token.length>=3))];
}
function tokenMatches(query,words){
 const found=[];
 for(const token of query){
  if(words.has(token)){found.push({token,weight:1});continue;}
  const variant=[...words].find(word=>word.length>=4&&token.length>=4&&(word.startsWith(token)||token.startsWith(word)));
  if(variant)found.push({token,weight:.55});
 }
 return found;
}
function relevantExcerpt(value,query,maxChars){
 const text=String(value||'').replace(/\u0000/g,'').trim();
 if(text.length<=maxChars)return text;
 const lower=text.toLocaleLowerCase();
 const positions=query.map(token=>lower.indexOf(token)).filter(index=>index>=0).sort((a,b)=>a-b);
 const focus=positions.length?positions[0]:0;
 const start=Math.max(0,Math.min(text.length-maxChars,focus-Math.floor(maxChars*.35)));
 return (start>0?'…':'')+text.slice(start,start+maxChars).trim()+(start+maxChars<text.length?'…':'');
}
/**
 * Select a small, relevant subset of the current account's saved chats.
 * Callers must pass only chats already authorized for the current account/project.
 * Attachments are deliberately excluded; they must be reopened through file tools.
 */
export function retrieveRelevantChats({prompt='',chats=[],currentChatId='',limit=3,maxChars=12000,maxPerChat=4400}={}){
 const query=memoryTokens(prompt);
 if(!query.length||!Array.isArray(chats)||!chats.length)return [];
 const queryPhrase=String(prompt||'').normalize('NFKC').toLocaleLowerCase().replace(/\s+/g,' ').trim();
 const candidates=[];
 for(const chat of chats){
  if(!chat||!chat.id||chat.id===currentChatId)continue;
  const messages=(Array.isArray(chat.messages)?chat.messages:[]).filter(message=>message&&['user','assistant'].includes(message.role)&&message.delivery!=='not_sent'&&typeof message.text==='string'&&message.text.trim());
  if(!messages.length)continue;
  let score=0;
  const title=String(chat.title||''),titleMatches=tokenMatches(query,new Set(memoryTokens(title)));
  score+=titleMatches.reduce((sum,match)=>sum+match.weight*4,0);
  if(queryPhrase.length>=8&&title.toLocaleLowerCase().includes(queryPhrase))score+=5;
  const scored=messages.slice(-100).map((message,index)=>{
   const words=new Set(memoryTokens(message.text));
   const matches=tokenMatches(query,words);
   const weight=message.role==='user'?2.4:1;
   const value=matches.reduce((sum,match)=>sum+match.weight*weight,0);
   return {message,index:messages.length-Math.min(100,messages.length)+index,score:value,matches:matches.map(match=>match.token)};
  });
  score+=scored.reduce((sum,item)=>sum+Math.min(3,item.score*.35),0);
  score+=Math.min(4,Math.max(...scored.map(item=>item.score),0));
  const recent=Number(chat.updated_at||chat.updatedAt||0);
  if(recent>0)score+=Math.max(0,.35-(Date.now()-recent)/2592000000*.35);
  const matches=scored.filter(item=>item.score>0).sort((a,b)=>b.score-a.score).slice(0,4);
  if(score<2||(!titleMatches.length&&!matches.length))continue;
  const indexes=new Set();
  for(const item of matches){indexes.add(item.index);if(item.index>0)indexes.add(item.index-1);if(item.index+1<messages.length)indexes.add(item.index+1);}
  const selected=[...indexes].sort((a,b)=>a-b);
  let remaining=maxPerChat;
  const excerptMessages=[];
  for(const index of selected){
   const message=messages[index],match=scored.find(item=>item.index===index);
   const allowance=Math.max(180,Math.min(1500,remaining));
   if(remaining<=0)break;
   const text=relevantExcerpt(message.text,match?.matches?.length?match.matches:query,allowance);
   if(!text)continue;
   excerptMessages.push({role:message.role,text,createdAt:Number(message.createdAt||message.created_at||0)||undefined});
   remaining-=text.length;
  }
  if(!excerptMessages.length&&titleMatches.length)excerptMessages.push({role:'context',text:'Related saved chat title: '+relevantExcerpt(title,query,180)});
  const excerptLength=excerptMessages.reduce((sum,message)=>sum+message.text.length,0);
  candidates.push({id:String(chat.id),title:relevantExcerpt(title,query,140),messages:excerptMessages,score,excerptLength,attachmentsIncluded:false,totalMessages:messages.length});
 }
 candidates.sort((a,b)=>b.score-a.score||b.excerptLength-a.excerptLength);
 let budget=Math.max(2000,Number(maxChars)||12000);
 const result=[];
 for(const item of candidates.slice(0,Math.max(1,Math.min(5,Number(limit)||3)))){
  if(budget<=0)break;
  const messages=[];
  let used=0;
  for(const message of item.messages){
   if(used+message.text.length>budget)continue;
   messages.push(message);used+=message.text.length;
  }
  if(!messages.length)continue;
  result.push({id:item.id,title:item.title,messages,totalMessages:item.totalMessages,excerptTruncated:messages.length<item.totalMessages,attachmentsIncluded:false});
  budget-=used;
 }
 return result;
}
