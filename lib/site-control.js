import crypto from 'node:crypto';import fs from 'node:fs';import path from 'node:path';import {execFile} from 'node:child_process';import {isDeveloper} from './product.js';
const publicError=(error,status=400,code='CONTROL_INVALID')=>Object.assign(new Error(error),{status,code,publicMessage:true});
export function createSiteControl({db,now=Date.now,developerEmails=[]}){
 db.exec("CREATE TABLE IF NOT EXISTS site_control(id INTEGER PRIMARY KEY,json TEXT NOT NULL);CREATE TABLE IF NOT EXISTS blocked_accounts(email TEXT PRIMARY KEY,blocked_at INTEGER NOT NULL);CREATE TABLE IF NOT EXISTS site_scans(id TEXT PRIMARY KEY,json TEXT NOT NULL)");
 const state=()=>{const v=JSON.parse(db.prepare('SELECT json FROM site_control WHERE id=1').get()?.json||'{}');return {disabled:v.disabled===true,maintenance:v.maintenance===true};};
 const blocked=email=>!!db.prepare('SELECT 1 FROM blocked_accounts WHERE email=?').get(String(email||'').trim().toLowerCase());
 for(const row of db.prepare('SELECT id,json FROM site_scans').all()){const v=JSON.parse(row.json);if(v.running){v.running=false;v.ok=false;v.finishedAt=now();v.checks.push({name:'Interrupted by server restart',ok:false,time:now()});db.prepare('UPDATE site_scans SET json=? WHERE id=?').run(JSON.stringify(v),row.id);}}
 let active=null;
 async function scan(mode,root,diagnostics){if(active)throw publicError('Проверка уже выполняется.',409);const id=crypto.randomUUID(),result={id,mode,startedAt:now(),finishedAt:null,completed:0,total:0,passed:0,checks:[],running:true};
 const checks=[['Database',()=>db.prepare('SELECT 1 AS ok').get().ok===1],['Database integrity',()=>db.pragma('quick_check',{simple:true})==='ok'],['Version',()=>!!diagnostics().version],['Identity',()=>diagnostics().identityReady],['Safety baseline',()=>diagnostics().safetyReady],['Undo baseline',()=>diagnostics().undoReady],['AI configured (not live availability)',()=>diagnostics().aiConfigured]];
 if(mode==='full'){for(const file of ['public/index.html','public/app.css','public/app.js','public/notifications.js','public/settings-panel.js','public/welcome-logo.png','public/reminder-sw.js'])checks.push(['Asset: '+file,()=>fs.statSync(path.join(root,file)).size>0]);for(const file of ['server.js',...fs.readdirSync(path.join(root,'lib')).filter(f=>f.endsWith('.js')).map(f=>'lib/'+f)])checks.push(['Syntax: '+file,()=>new Promise(resolve=>execFile(process.execPath,['--check',path.join(root,file)],{timeout:4000,maxBuffer:4096},e=>resolve(!e)))]);}
 result.total=checks.length;active=result;
 const save=()=>{db.prepare('INSERT INTO site_scans VALUES(?,?) ON CONFLICT(id) DO UPDATE SET json=excluded.json').run(id,JSON.stringify(result));db.prepare('DELETE FROM site_scans WHERE id NOT IN (SELECT id FROM site_scans ORDER BY rowid DESC LIMIT 20)').run();};save();
 void(async()=>{
  const outcomes=new Array(checks.length);
  let cursor=0;
  async function worker(){
   while(cursor<checks.length){
    const index=cursor++;
    const [name,fn]=checks[index];
    let ok=false;
    try{ok=await fn()===true;}catch{}
    outcomes[index]={name,ok,time:now()};
    result.checks=outcomes.filter(Boolean);
    result.completed=result.checks.length;
    result.passed=result.checks.filter(check=>check.ok).length;
    save();
    await new Promise(resolve=>setImmediate(resolve));
   }
  }
  try{
   const workers=Math.min(4,checks.length);
   await Promise.all(Array.from({length:workers},()=>worker()));
  }finally{
   result.running=false;
   result.finishedAt=now();
   result.ok=result.completed===result.total&&result.passed===result.total;
   save();
   active=null;
  }
 })();return result;}
 return {state,blocked,assertUser(user){if(blocked(user.email))throw publicError('Доступ к аккаунту ограничен: чёрный список.',403,'ACCOUNT_BLOCKED');},update(input){if(typeof input.disabled!=='boolean'||typeof input.maintenance!=='boolean')throw publicError('Некорректное состояние.');db.prepare('INSERT INTO site_control VALUES(1,?) ON CONFLICT(id) DO UPDATE SET json=excluded.json').run(JSON.stringify({disabled:input.disabled,maintenance:input.maintenance}));return state();},block(email){email=String(email||'').trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)throw publicError('Укажите корректную почту.',400,'CONTROL_EMAIL_INVALID');if(isDeveloper({email,email_verified:1},developerEmails))throw publicError('Подтверждённого разработчика нельзя заблокировать через эту панель.',403,'DEVELOPER_PROTECTED');db.prepare('INSERT OR IGNORE INTO blocked_accounts VALUES(?,?)').run(email,now());},unblock:email=>db.prepare('DELETE FROM blocked_accounts WHERE email=?').run(String(email||'').trim().toLowerCase()),list:()=>db.prepare('SELECT email,blocked_at AS blockedAt FROM blocked_accounts ORDER BY blocked_at DESC').all(),scan,scans:()=>db.prepare('SELECT json FROM site_scans ORDER BY rowid DESC LIMIT 20').all().map(v=>JSON.parse(v.json)),report(id){const v=db.prepare('SELECT json FROM site_scans WHERE id=?').get(id);return v?JSON.parse(v.json):null;}};
}
export function scanMarkdown(v){return '# Pongy AI — '+(v.mode==='full'?'Full diagnostic scan':'Standard diagnostic scan')+'\n\n'+new Date(v.finishedAt||v.startedAt).toISOString()+'\n\n'+v.passed+'/'+v.total+' checks passed.\n\n'+v.checks.map(c=>(c.ok?'PASS':'FAIL')+' — '+c.name).join('\n')+'\n\nScope: local configuration, database, baseline behavior, assets and syntax. This is not a penetration test, a live-provider test or the complete CI test suite.\n';}
