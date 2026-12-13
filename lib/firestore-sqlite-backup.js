import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const SCOPE='https://www.googleapis.com/auth/datastore';
const ROOT='https://firestore.googleapis.com/v1/projects/';
const CHUNK_SIZE=480_000;
const SNAPSHOT_PREFIX='sqliteBackup-';
const fail=(message,code='FIRESTORE_BACKUP_FAILED',details={})=>Object.assign(new Error(message),{code,...details});
const RETRYABLE_STATUS=new Set([408,425,429,500,502,503,504]);
const retryDelay=(response,attempt)=>{
 const header=response.headers?.get?.('retry-after');
 if(header){const seconds=Number(header);if(Number.isFinite(seconds))return Math.min(5000,Math.max(0,seconds*1000));const date=Date.parse(header);if(Number.isFinite(date))return Math.min(5000,Math.max(0,date-Date.now()));}
 return 250*(2**attempt);
};

function encode(value){return Buffer.from(JSON.stringify(value)).toString('base64url');}
function fields(document){return Object.fromEntries(Object.entries(document?.fields||{}).map(([key,value])=>[key,value.stringValue??(value.integerValue!==undefined?Number(value.integerValue):value.booleanValue)]));}
function firestoreFields(value){return {fields:Object.fromEntries(Object.entries(value).map(([key,item])=>[key,typeof item==='number'?{integerValue:String(item)}:typeof item==='boolean'?{booleanValue:item}:{stringValue:String(item)}]))};}

export function sealSqliteSnapshot(bytes,key){
 const secret=crypto.createHash('sha256').update(String(key)).digest(),iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',secret,iv);
 const encrypted=Buffer.concat([cipher.update(bytes),cipher.final()]);
 return {iv:iv.toString('base64url'),tag:cipher.getAuthTag().toString('base64url'),ciphertext:encrypted};
}
export function openSqliteSnapshot(snapshot,key){
 const secret=crypto.createHash('sha256').update(String(key)).digest(),decipher=crypto.createDecipheriv('aes-256-gcm',secret,Buffer.from(snapshot.iv,'base64url'));
 decipher.setAuthTag(Buffer.from(snapshot.tag,'base64url'));
 return Buffer.concat([decipher.update(snapshot.ciphertext),decipher.final()]);
}

export class FirestoreSqliteBackup{
 constructor({projectId,serviceAccount,encryptionKey,fetchImpl=fetch,now=Date.now,keep=3,keepDaily=7}={}){
  if(!/^[a-z0-9-]{6,63}$/.test(String(projectId||'')))throw new TypeError('A valid Firebase project ID is required.');
  if(typeof encryptionKey!=='string'||encryptionKey.length<32)throw new TypeError('FIRESTORE_BACKUP_ENCRYPTION_KEY must contain at least 32 characters.');
  let account=serviceAccount;
  if(typeof account==='string'){try{account=JSON.parse(account);}catch{throw new TypeError('FIRESTORE_BACKUP_SERVICE_ACCOUNT_JSON must be valid JSON.');}}
  if(!account||typeof account.client_email!=='string'||typeof account.private_key!=='string'||typeof account.token_uri!=='string')throw new TypeError('A Google service-account JSON with client_email, private_key and token_uri is required.');
  const tokenUrl=new URL(account.token_uri);
  if(tokenUrl.protocol!=='https:'||tokenUrl.hostname!=='oauth2.googleapis.com'||tokenUrl.pathname!=='/token')throw new TypeError('The service-account token_uri must be https://oauth2.googleapis.com/token.');
  this.projectId=projectId;this.account=account;this.key=encryptionKey;this.fetch=fetchImpl;this.now=now;this.keep=Math.max(2,Math.min(10,Number(keep)||3));this.keepDaily=Math.max(1,Math.min(30,Number(keepDaily)||7));this.accessToken='';this.tokenExpiresAt=0;this.running=null;this.timer=null;
 }
 get base(){return ROOT+encodeURIComponent(this.projectId)+'/databases/(default)/documents';}
 async token(){
  if(this.accessToken&&this.tokenExpiresAt>Date.now()+60_000)return this.accessToken;
  const issued=Math.floor(Date.now()/1000),header=encode({alg:'RS256',typ:'JWT'}),claim=encode({iss:this.account.client_email,scope:SCOPE,aud:this.account.token_uri,iat:issued,exp:issued+3600});
  const unsigned=header+'.'+claim,signature=crypto.sign('RSA-SHA256',Buffer.from(unsigned),this.account.private_key).toString('base64url');
  let response,lastError;
  for(let attempt=0;attempt<3;attempt++){
   try{response=await this.fetch(this.account.token_uri,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:unsigned+'.'+signature}),signal:AbortSignal.timeout(15000)});}
   catch{lastError=fail('Google service-account authentication failed.','FIRESTORE_BACKUP_FAILED',{stage:'service_account_token'});if(attempt<2){await new Promise(resolve=>setTimeout(resolve,250*(2**attempt)));continue;}throw lastError;}
   if(response.ok)break;
   const status=response.status,retryable=RETRYABLE_STATUS.has(status);
   lastError=fail(retryable?'Google token service is temporarily unavailable.':'Google rejected the Firestore backup service account.',retryable?'FIRESTORE_BACKUP_FAILED':'FIRESTORE_BACKUP_AUTH_FAILED',{stage:'service_account_token',httpStatus:status});
   if(attempt<2&&retryable){await response.body?.cancel().catch(()=>{});await new Promise(resolve=>setTimeout(resolve,retryDelay(response,attempt)));continue;}
   throw lastError;
  }
  const data=await response.json().catch(()=>({}));
  if(!response.ok||typeof data.access_token!=='string')throw fail('Google rejected the Firestore backup service account.','FIRESTORE_BACKUP_AUTH_FAILED',{stage:'service_account_token',httpStatus:response.status});
  this.accessToken=data.access_token;this.tokenExpiresAt=Date.now()+Math.max(60,Number(data.expires_in)||3600)*1000;return this.accessToken;
 }
 async request(resource,{method='GET',body}={}){
  let lastError;
  for(let attempt=0;attempt<3;attempt++){
   const accessToken=await this.token();
   let response;
   try{response=await this.fetch(this.base+resource,{method,headers:{authorization:'Bearer '+accessToken,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});}
   catch{lastError=fail('Firestore backup storage is unreachable.','FIRESTORE_BACKUP_FAILED',{stage:'firestore_request'});if(attempt<2){await new Promise(resolve=>setTimeout(resolve,250*(2**attempt)));continue;}throw lastError;}
   if(response.status===404&&(method==='GET'||method==='DELETE'))return null;
   if(response.ok){if(method==='DELETE')return {};return response.json();}
   const status=response.status;
   lastError=fail('Firestore backup request failed (HTTP '+status+').',status===403?'FIRESTORE_BACKUP_PERMISSION_DENIED':'FIRESTORE_BACKUP_FAILED',{stage:'firestore_request',httpStatus:status});
   if(attempt<2&&RETRYABLE_STATUS.has(status)){await response.body?.cancel().catch(()=>{});await new Promise(resolve=>setTimeout(resolve,retryDelay(response,attempt)));continue;}
   throw lastError;
  }
  throw lastError||fail('Firestore backup request failed.');
 }

 async loadOrCreateHistoryEncryptionKey(candidate,{explicit=false}={}){
  if(typeof candidate!=='string'||candidate.length<32)throw fail('A valid candidate HISTORY_ENCRYPTION_KEY is required.','HISTORY_KEY_INVALID');
  const resource='/pongySystem/pongyHistoryEncryptionKey';
  const decode=doc=>{
   const value=fields(doc);
   if(value.format!=='pongy-history-key-v1'||typeof value.iv!=='string'||typeof value.tag!=='string'||typeof value.ciphertext!=='string')throw fail('Stored history encryption key is invalid.','HISTORY_KEY_CORRUPT');
   try{
    const decipher=crypto.createDecipheriv('aes-256-gcm',crypto.createHash('sha256').update(this.key).digest(),Buffer.from(value.iv,'base64url'));
    decipher.setAuthTag(Buffer.from(value.tag,'base64url'));
    const key=Buffer.concat([decipher.update(Buffer.from(value.ciphertext,'base64url')),decipher.final()]).toString('utf8');
    if(key.length<32)throw new Error('short key');
    return key;
   }catch{throw fail('Stored history encryption key cannot be decrypted. Check FIRESTORE_BACKUP_ENCRYPTION_KEY.','HISTORY_KEY_UNRECOVERABLE');}
  };
  const existing=await this.request(resource);
  if(existing){
   const key=decode(existing);
   if(explicit&&key!==candidate)throw fail('HISTORY_ENCRYPTION_KEY does not match the key already stored in Firestore. Refusing to change encrypted history.','HISTORY_KEY_MISMATCH');
   return {key,source:'firestore',created:false};
  }
  const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',crypto.createHash('sha256').update(this.key).digest(),iv);
  const encrypted=Buffer.concat([cipher.update(candidate,'utf8'),cipher.final()]);
  const body=firestoreFields({format:'pongy-history-key-v1',iv:iv.toString('base64url'),tag:cipher.getAuthTag().toString('base64url'),ciphertext:encrypted.toString('base64url'),createdAt:this.now()});
  let response;
  try{
   response=await this.fetch(this.base+'/pongySystem?documentId=pongyHistoryEncryptionKey',{method:'POST',headers:{authorization:'Bearer '+await this.token(),'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
  }catch{throw fail('Firestore history-key storage is unreachable.');}
  if(response.ok)return {key:candidate,source:'firestore',created:true};
  if(response.status===409||response.status===400){
   const winner=await this.request(resource);
   if(winner){const key=decode(winner);if(explicit&&key!==candidate)throw fail('HISTORY_ENCRYPTION_KEY does not match the key already stored in Firestore.','HISTORY_KEY_MISMATCH');return {key,source:'firestore',created:false};}
  }
  throw fail('Could not securely initialize the persistent history encryption key.','HISTORY_KEY_STORE_FAILED');
 }

 async upload(bytes,{snapshotId,retention='rolling'}={}){
  if(!Buffer.isBuffer(bytes)||bytes.length===0)throw new TypeError('A non-empty SQLite snapshot is required.');
  if(bytes.length>100*1024*1024)throw fail('SQLite snapshot exceeds the 100 MiB safety limit.','FIRESTORE_BACKUP_TOO_LARGE');
  if(!['rolling','daily'].includes(retention))throw new TypeError('Snapshot retention must be rolling or daily.');
  const id=snapshotId||SNAPSHOT_PREFIX+this.now()+'-'+crypto.randomUUID().replaceAll('-','').slice(0,12);
  if(!new RegExp('^'+SNAPSHOT_PREFIX+'[0-9]{10,}-[a-f0-9]{12}$').test(id))throw new TypeError('Invalid snapshot ID.');
  if(snapshotId&&await this.request('/pongySystem/'+id))throw fail('The requested Firestore snapshot ID already exists. Refusing to overwrite a recovery point.','FIRESTORE_BACKUP_ID_CONFLICT');
  const encrypted=sealSqliteSnapshot(bytes,this.key),encoded=encrypted.ciphertext.toString('base64'),chunks=[];
  for(let offset=0;offset<encoded.length;offset+=CHUNK_SIZE)chunks.push(encoded.slice(offset,offset+CHUNK_SIZE));
  const written=[];let verified=false;
  const manifestPath='/pongySystem/'+id;
  try{
   for(let index=0;index<chunks.length;index++){
    const name=String(index).padStart(5,'0'),resource=manifestPath+'/parts/'+name;
    await this.request(resource,{method:'PATCH',body:firestoreFields({index,payload:chunks[index]})});written.push(resource);
   }
   const manifest={format:'pongy-sqlite-backup-v1',id,createdAt:this.now(),retention,bytes:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),iv:encrypted.iv,tag:encrypted.tag,parts:chunks.length};
   try{await this.request(manifestPath,{method:'PATCH',body:firestoreFields(manifest)});}
   catch(error){const confirmed=await this.request(manifestPath).catch(()=>null);if(fields(confirmed).sha256!==manifest.sha256)throw error;}
   const persisted=await this.request(manifestPath);
   if(!persisted)throw fail('Uploaded Firestore snapshot manifest could not be read back.','FIRESTORE_BACKUP_VERIFY_FAILED',{stage:'snapshot_verify'});
   const stored=await this.readManifest(fields(persisted));
   if(!stored.bytes.equals(bytes))throw fail('Uploaded Firestore snapshot does not match the source database.','FIRESTORE_BACKUP_VERIFY_FAILED',{stage:'snapshot_verify'});
   verified=true;
   await this.prune().catch(error=>console.warn('[firestore-backup] retention cleanup failed:',error.code||'FAILED'));
   return {id,bytes:bytes.length,parts:chunks.length,sha256:manifest.sha256,retention,verified:true};
  }catch(error){
   if(!verified){
    await this.request(manifestPath,{method:'DELETE'}).catch(()=>{});
    await Promise.allSettled(written.map(resource=>this.request(resource,{method:'DELETE'})));
   }
   throw error;
  }
 }
 async manifests(){
  let token='',all=[];
  do{const result=await this.request('/pongySystem?pageSize=100'+(token?'&pageToken='+encodeURIComponent(token):''));if(!result)break;for(const document of result.documents||[]){const value=fields(document),createdAt=Number(value.createdAt);if(value.format==='pongy-sqlite-backup-v1'&&typeof value.id==='string'&&value.id.startsWith(SNAPSHOT_PREFIX)&&Number.isSafeInteger(createdAt)&&createdAt>0)all.push({...value,createdAt,retention:value.retention==='daily'?'daily':'rolling'});}token=result.nextPageToken||'';}while(token&&all.length<1000);
  return all.sort((a,b)=>Number(b.createdAt)-Number(a.createdAt));
 }
 async readManifest(manifest){
  if(manifest?.format!=='pongy-sqlite-backup-v1'||!/^sqliteBackup-[0-9]{10,}-[a-f0-9]{12}$/.test(String(manifest.id||''))||!Number.isSafeInteger(Number(manifest.createdAt))||Number(manifest.createdAt)<=0||!Number.isInteger(manifest.parts)||manifest.parts<1||manifest.parts>300||!Number.isInteger(manifest.bytes)||manifest.bytes<1||manifest.bytes>100*1024*1024||typeof manifest.iv!=='string'||typeof manifest.tag!=='string'||!/^[a-f0-9]{64}$/.test(String(manifest.sha256||'')))throw fail('Firestore backup manifest is invalid.','FIRESTORE_BACKUP_CORRUPT');
  const chunks=[];
  for(let index=0;index<manifest.parts;index++){
   const name=String(index).padStart(5,'0'),doc=await this.request('/pongySystem/'+manifest.id+'/parts/'+name);
   const payload=fields(doc).payload;
   if(typeof payload!=='string'||payload.length>CHUNK_SIZE||!/^[A-Za-z0-9+/]*={0,2}$/.test(payload))throw fail('A Firestore backup part is missing or invalid.','FIRESTORE_BACKUP_CORRUPT');
   chunks.push(payload);
  }
  const encrypted=Buffer.from(chunks.join(''),'base64');
  const bytes=openSqliteSnapshot({iv:manifest.iv,tag:manifest.tag,ciphertext:encrypted},this.key);
  if(bytes.length!==manifest.bytes||crypto.createHash('sha256').update(bytes).digest('hex')!==manifest.sha256)throw fail('SQLite backup integrity check failed.','FIRESTORE_BACKUP_CORRUPT');
  if(!bytes.subarray(0,16).equals(Buffer.from('SQLite format 3\0')))throw fail('The recovered file is not a valid SQLite database.','FIRESTORE_BACKUP_CORRUPT');
  return {id:manifest.id,createdAt:manifest.createdAt,retention:manifest.retention==='daily'?'daily':'rolling',bytes};
 }
 async downloadSnapshot(snapshotId){
  if(!/^sqliteBackup-[0-9]{10,}-[a-f0-9]{12}$/.test(String(snapshotId||'')))throw new TypeError('Invalid snapshot ID.');
  const document=await this.request('/pongySystem/'+snapshotId);
  if(!document)return null;
  const manifest=fields(document);
  if(manifest.id!==snapshotId)throw fail('Firestore backup manifest ID does not match the requested snapshot.','FIRESTORE_BACKUP_CORRUPT');
  return this.readManifest(manifest);
 }
 async downloadLatest(){
  const manifests=await this.manifests();if(!manifests.length)return null;
  let lastError=null;
  for(const manifest of manifests){
   try{return await this.readManifest(manifest);}
   catch(error){lastError=error;console.warn('[firestore-backup] snapshot rejected:',manifest.id,error.code||'CORRUPT');}
  }
  throw lastError||fail('No verified SQLite backup could be found.','FIRESTORE_BACKUP_CORRUPT');
 }
 async prune(){
  const manifests=await this.manifests();
  const old=[
   ...manifests.filter(item=>(item.retention||'rolling')==='rolling').slice(this.keep),
   ...manifests.filter(item=>item.retention==='daily').slice(this.keepDaily)
  ];
  for(const manifest of old){
   for(let index=0;index<Math.min(300,Number(manifest.parts)||0);index++)await this.request('/pongySystem/'+manifest.id+'/parts/'+String(index).padStart(5,'0'),{method:'DELETE'}).catch(()=>{});
   await this.request('/pongySystem/'+manifest.id,{method:'DELETE'}).catch(()=>{});
  }
 }
 async backupDatabase(db,{retention='rolling'}={}){
  if(this.running)return this.running;
  this.running=(async()=>{
   const directory=await fs.mkdtemp(path.join(os.tmpdir(),'pongy-sqlite-backup-')),file=path.join(directory,'snapshot.sqlite');
   try{await db.backup(file);const bytes=await fs.readFile(file);return await this.upload(bytes,{retention});}
   finally{await fs.rm(directory,{recursive:true,force:true});}
  })();
  try{return await this.running;}finally{this.running=null;}
 }
 async restoreIfMissing(databasePath,{snapshotId}={}){
  try{const stat=await fs.stat(databasePath);if(stat.isFile()&&stat.size>0)return {restored:false,reason:'database_exists'};if(stat.isFile()&&stat.size===0)throw fail('The existing SQLite database file is empty. Refusing to start with a blank database; preserve or remove the empty file before recovery.','FIRESTORE_BACKUP_EMPTY_DATABASE');}catch(error){if(error.code!=='ENOENT')throw error;}
  const snapshot=snapshotId?await this.downloadSnapshot(snapshotId):await this.downloadLatest();if(!snapshot)return {restored:false,reason:snapshotId?'snapshot_not_found':'no_backup'};
  await fs.mkdir(path.dirname(databasePath),{recursive:true,mode:0o700});
  const temporary=databasePath+'.restore-'+crypto.randomUUID()+'.tmp';
  try{const handle=await fs.open(temporary,'wx',0o600);try{await handle.writeFile(snapshot.bytes);await handle.sync();}finally{await handle.close();}
   try{await fs.link(temporary,databasePath);}catch(error){if(error.code==='EEXIST'||error.code==='ENOTEMPTY'){await fs.rm(temporary,{force:true});return {restored:false,reason:'database_created_concurrently'};}throw error;}
   await fs.rm(temporary,{force:true});
   return {restored:true,id:snapshot.id,bytes:snapshot.bytes.length,retention:snapshot.retention};
  }finally{await fs.rm(temporary,{force:true});}
 }
 start(db,{intervalMs=300000,verifyIntervalMs=86400000,dailyIntervalMs=86400000,onError=error=>console.warn('[firestore-backup]',JSON.stringify({code:error.code||'FAILED',...(Number.isInteger(error.httpStatus)?{httpStatus:error.httpStatus}:{}),...(typeof error.stage==='string'?{stage:error.stage}:{})})),onSuccess=result=>console.info('[firestore-backup]',JSON.stringify({event:result.verified?'snapshot_verified':'snapshot_created',id:result.id,retention:result.retention||'rolling',bytes:result.bytes,parts:result.parts,sha256:result.sha256}))}={}){
  if(this.timer) return;
  let lastVerifiedAt=0,scheduledRun=null;
  const run=()=>{
   if(scheduledRun)return scheduledRun;
   scheduledRun=(async()=>{
    const result=await this.backupDatabase(db,{retention:'rolling'});
    const now=this.now();let verified=result.verified===true;
    if(!lastVerifiedAt||now-lastVerifiedAt>=verifyIntervalMs){
     const snapshot=await this.downloadSnapshot(result.id);
     if(!snapshot||snapshot.id!==result.id)throw fail('Uploaded Firestore snapshot could not be verified.','FIRESTORE_BACKUP_VERIFY_FAILED',{stage:'snapshot_verify'});
     lastVerifiedAt=now;verified=true;
    }
    onSuccess({...result,verified});
    const manifests=await this.manifests(),newestDaily=manifests.find(item=>item.retention==='daily');
    if(!newestDaily||now-Number(newestDaily.createdAt)>=dailyIntervalMs){
     const daily=await this.backupDatabase(db,{retention:'daily'});
     const snapshot=await this.downloadSnapshot(daily.id);
     if(!snapshot||snapshot.id!==daily.id||snapshot.bytes.length!==daily.bytes)throw fail('Daily Firestore snapshot could not be verified.','FIRESTORE_BACKUP_VERIFY_FAILED',{stage:'daily_snapshot_verify'});
     onSuccess({...daily,verified:true});
    }
   })().catch(onError).finally(()=>{scheduledRun=null;});
   return scheduledRun;
  };
  this.timer=setInterval(()=>{void run();},intervalMs);this.timer.unref?.();
  void run();
 }
 stop(){if(this.timer)clearInterval(this.timer);this.timer=null;}
}
