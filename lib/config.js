import fs from 'node:fs';
import path from 'node:path';
import {developerAccounts} from './product.js';
import crypto from 'node:crypto';
export function loadConfig(env=process.env,root=process.cwd()){
 const dataDir=path.resolve(root,env.DATA_DIR||'data');const publicDir=path.join(root,'public');const inPublic=p=>{const relative=path.relative(publicDir,p);return relative===''||(!relative.startsWith('..')&&!path.isAbsolute(relative));};if(inPublic(dataDir))throw new Error('DATA_DIR must be outside public/');if(env.DATABASE_PATH&&inPublic(path.resolve(root,env.DATABASE_PATH)))throw new Error('DATABASE_PATH must be outside public/');fs.mkdirSync(dataDir,{recursive:true,mode:0o700});
 // Keep auto-generated auth and cloud-history encryption keys beside an explicitly configured database.
 // Migrate existing keys, never replace them merely because DATA_DIR changed.
 const legacyFile=path.join(dataDir,'secrets.json'),databaseFile=env.DATABASE_PATH?path.resolve(root,env.DATABASE_PATH):null;
 const file=databaseFile?databaseFile+'.auth-secrets.json':legacyFile;fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
 if(file!==legacyFile&&!fs.existsSync(file)&&fs.existsSync(legacyFile)){const copy=file+'.migrate.'+crypto.randomBytes(6).toString('hex')+'.tmp';try{fs.copyFileSync(legacyFile,copy,fs.constants.COPYFILE_EXCL);fs.chmodSync(copy,0o600);try{fs.linkSync(copy,file);}catch(e){if(e.code!=='EEXIST')throw e;}}finally{try{fs.unlinkSync(copy);}catch(e){if(e.code!=='ENOENT')throw e;}}}
 let stored={};
 try{stored=JSON.parse(fs.readFileSync(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw new Error('Cannot read data/secrets.json');}
 const getSecret=(name)=>{
  if(env[name]){if(env[name].length<32)throw new Error(name+' must have at least 32 characters');return env[name];}
  if(typeof stored[name]!=='string'||stored[name].length<32)stored[name]=crypto.randomBytes(48).toString('base64url');
  return stored[name];
 };
 let jwtSecret=getSecret('JWT_SECRET'),sessionSecret=getSecret('SESSION_SECRET'),historyEncryptionKey=getSecret('HISTORY_ENCRYPTION_KEY');
 const tmp=file+'.'+process.pid+'.'+crypto.randomBytes(6).toString('hex')+'.tmp';
 fs.writeFileSync(tmp,JSON.stringify(stored),{mode:0o600});
 try{
  // Link a complete file atomically: simultaneous first starts must share one identity.
  if(!fs.existsSync(file)){try{fs.linkSync(tmp,file);}catch(e){if(e.code!=='EEXIST')throw e;}}
  const winner=JSON.parse(fs.readFileSync(file,'utf8'));
  for(const name of ['JWT_SECRET','SESSION_SECRET','HISTORY_ENCRYPTION_KEY'])if(!env[name]){
   if(typeof winner[name]!=='string'||winner[name].length<32){winner[name]=stored[name];fs.writeFileSync(tmp,JSON.stringify(winner),{mode:0o600});fs.renameSync(tmp,file);}
   if(name==='JWT_SECRET')jwtSecret=winner[name];else if(name==='SESSION_SECRET')sessionSecret=winner[name];else historyEncryptionKey=winner[name];
  }
  try{fs.chmodSync(file,0o600);}catch{}
 }finally{try{fs.unlinkSync(tmp);}catch(e){if(e.code!=='ENOENT')throw e;}}

 const cloudflareReady=!!String(env.CLOUDFLARE_API_TOKEN||'').trim()&&/^[a-f0-9]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID||'').trim());
 const neuronLimit=(name,fallback,max)=>{const raw=env[name];const parsed=raw===undefined||String(raw).trim()===''?fallback:Number(raw);return Math.min(max,Math.max(0,Number.isFinite(parsed)?Math.floor(parsed):fallback));};
 const imageProvider=['cloudflare','pollinations','openrouter'].includes(env.IMAGE_PROVIDER)?env.IMAGE_PROVIDER:cloudflareReady?'cloudflare':env.IMAGE_MODEL?'openrouter':'pollinations';
 const port=Number(env.PORT||3000);if(!Number.isInteger(port)||port<1||port>65535)throw new Error('Invalid PORT');
 const frontendUrl=new URL(env.FRONTEND_URL||'http://localhost:'+port).origin;
 const trustindexWidgetId=String(env.TRUSTINDEX_WIDGET_ID||'').trim();
 if(trustindexWidgetId&&!/^[A-Za-z0-9_-]{16,64}$/.test(trustindexWidgetId))throw new Error('TRUSTINDEX_WIDGET_ID must be a 16–64 character widget ID from Trustindex.');
 const publicApiOrigin=env.PUBLIC_API_ORIGIN?new URL(env.PUBLIC_API_ORIGIN).origin:'';
 const oauthOrigin=publicApiOrigin||frontendUrl;
 const rateLimitRedisUrl=String(env.UPSTASH_REDIS_REST_URL||'').trim(),rateLimitRedisToken=String(env.UPSTASH_REDIS_REST_TOKEN||'').trim();
 if(!!rateLimitRedisUrl!==!!rateLimitRedisToken)throw new Error('UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be configured together');
 if(rateLimitRedisUrl){let u;try{u=new URL(rateLimitRedisUrl);}catch{throw new Error('UPSTASH_REDIS_REST_URL must be a valid HTTPS URL');}if(u.protocol!=='https:')throw new Error('UPSTASH_REDIS_REST_URL must use HTTPS');}
 const redisUrl=String(env.REDIS_URL||'').trim();
 if(redisUrl&&(rateLimitRedisUrl||rateLimitRedisToken))throw new Error('Configure only one shared rate-limit backend: REDIS_URL or Upstash REST');
 if(redisUrl){let u;try{u=new URL(redisUrl);}catch{throw new Error('REDIS_URL must be a valid Redis connection URL');}if(!['redis:','rediss:'].includes(u.protocol)||!u.hostname||u.search||u.hash)throw new Error('REDIS_URL must use redis:// or rediss:// and contain no query or fragment');}
 const production=env.NODE_ENV==='production';
 const developerEmails=developerAccounts(env.PONGY_DEVELOPER_EMAILS);
 if(production&&!developerEmails.length)throw new Error('PONGY_DEVELOPER_EMAILS must be configured before production startup');
 const firebaseKey=env.FIREBASE_API_KEY||'',firebaseProject=env.FIREBASE_PROJECT_ID||'';
 if((firebaseKey||firebaseProject)&&(!firebaseKey||!/^[-a-z0-9]{6,63}$/.test(firebaseProject)))throw new Error('Set both FIREBASE_API_KEY and a valid FIREBASE_PROJECT_ID');
 if(env.FIREBASE_FIRESTORE_ENABLED==='true'&&!firebaseKey)throw new Error('Firestore requires Firebase authentication');
 const firestoreSqliteBackupEnabled=env.FIRESTORE_SQLITE_BACKUP_ENABLED==='true';
 const firestoreBackupServiceAccountJson=env.FIRESTORE_BACKUP_SERVICE_ACCOUNT_JSON||'';
 const firestoreBackupEncryptionKey=env.FIRESTORE_BACKUP_ENCRYPTION_KEY||'';
 const firestoreBackupIntervalMs=Math.min(3600000,Math.max(60000,Number(env.FIRESTORE_BACKUP_INTERVAL_MS)||300000));
 const persistentTaskStoreEnabled=env.PERSISTENT_TASK_STORE_ENABLED==='true';
 const persistentTaskFirestoreServiceAccountJson=String(env.PERSISTENT_TASK_FIRESTORE_SERVICE_ACCOUNT_JSON||'');
 const persistentTaskEncryptionKey=String(env.PERSISTENT_TASK_ENCRYPTION_KEY||'');
 const persistentTaskOwnerHashKey=String(env.PERSISTENT_TASK_OWNER_HASH_KEY||'');
 if(persistentTaskStoreEnabled){
  if(!firebaseProject)throw new Error('FIREBASE_PROJECT_ID is required for the persistent task store');
  if(!persistentTaskFirestoreServiceAccountJson)throw new Error('PERSISTENT_TASK_FIRESTORE_SERVICE_ACCOUNT_JSON is required for the persistent task store');
  if(persistentTaskEncryptionKey.length<32)throw new Error('PERSISTENT_TASK_ENCRYPTION_KEY must contain at least 32 characters');
  if(persistentTaskOwnerHashKey.length<32)throw new Error('PERSISTENT_TASK_OWNER_HASH_KEY must contain at least 32 characters');
  if(persistentTaskEncryptionKey===persistentTaskOwnerHashKey)throw new Error('Persistent task encryption and owner-hash keys must be different');
  try{
   const account=JSON.parse(persistentTaskFirestoreServiceAccountJson);
   if(!account.client_email||!account.private_key||account.token_uri!=='https://oauth2.googleapis.com/token'||account.project_id!==firebaseProject)throw new Error();
   const key=crypto.createPrivateKey(account.private_key);if(key.asymmetricKeyType!=='rsa')throw new Error();
  }catch{throw new Error('PERSISTENT_TASK_FIRESTORE_SERVICE_ACCOUNT_JSON must be a valid RSA service account for FIREBASE_PROJECT_ID');}
 }
 const persistentWorkflowEnabled=env.PERSISTENT_WORKFLOW_ENABLED==='true';
 const renderApiKey=persistentWorkflowEnabled?String(env.RENDER_API_KEY||'').trim():'';
 const persistentWorkflowSlug=persistentWorkflowEnabled?String(env.PONGY_PERSISTENT_WORKFLOW_SLUG||'').trim():'';
 const persistentWorkflowInternalToken=persistentWorkflowEnabled?String(env.PONGY_WORKFLOW_INTERNAL_TOKEN||'').trim():'';
 const persistentWorkflowAppUrl=persistentWorkflowEnabled?String(env.PONGY_WORKFLOW_APP_URL||'').trim():'';
 const persistentExecutorMode=String(env.PERSISTENT_EXECUTOR_MODE||'disabled').trim().toLowerCase();
 if(!['disabled','text'].includes(persistentExecutorMode))throw new Error('PERSISTENT_EXECUTOR_MODE must be disabled or text');
 if(persistentWorkflowEnabled){
  if(!persistentTaskStoreEnabled)throw new Error('PERSISTENT_TASK_STORE_ENABLED is required for Persistent Workflows');
  if(persistentExecutorMode!=='text')throw new Error('PERSISTENT_EXECUTOR_MODE=text is required; the default text-only executor remains disabled');
  if(!env.PONGY_22_PLASMON_API_KEY||!env.PONGY_22_PLASMON_BASE_URL)throw new Error('Pongy 2.2 Plasmon server credentials are required for Persistent Workflows');
  if(renderApiKey.length<16)throw new Error('RENDER_API_KEY is required for Persistent Workflows');
  if(persistentWorkflowInternalToken.length<32)throw new Error('PONGY_WORKFLOW_INTERNAL_TOKEN must contain at least 32 characters');
  let workflowOrigin;try{workflowOrigin=new URL(persistentWorkflowAppUrl);}catch{throw new Error('PONGY_WORKFLOW_APP_URL must be a valid HTTPS origin');}
  if(workflowOrigin.protocol!=='https:'||workflowOrigin.username||workflowOrigin.password||workflowOrigin.search||workflowOrigin.hash||workflowOrigin.pathname!=='/')throw new Error('PONGY_WORKFLOW_APP_URL must be a trusted HTTPS origin');
  const flowParts=persistentWorkflowSlug.split('/');
  if(flowParts.length!==2||!/^[a-z0-9][a-z0-9-]{0,62}$/.test(flowParts[0])||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,62}(?::[A-Za-z0-9._-]{1,80})?$/.test(flowParts[1]))throw new Error('PONGY_PERSISTENT_WORKFLOW_SLUG must be a valid workflow-slug/flow-name');
 }
 if(firestoreSqliteBackupEnabled){
  if(!firebaseProject)throw new Error('FIREBASE_PROJECT_ID is required for Firestore SQLite backups');
  if(!firestoreBackupServiceAccountJson)throw new Error('FIRESTORE_BACKUP_SERVICE_ACCOUNT_JSON is required for Firestore SQLite backups');
  if(firestoreBackupEncryptionKey.length<32)throw new Error('FIRESTORE_BACKUP_ENCRYPTION_KEY must contain at least 32 characters');
  if(!env.JWT_SECRET||!env.SESSION_SECRET)throw new Error('Stable JWT_SECRET and SESSION_SECRET environment variables are required for Firestore SQLite backups');
  if(env.HISTORY_ENCRYPTION_KEY&&env.HISTORY_ENCRYPTION_KEY.length<32)throw new Error('HISTORY_ENCRYPTION_KEY must contain at least 32 characters');
  try{const account=JSON.parse(firestoreBackupServiceAccountJson);if(!account.client_email||!account.private_key||account.token_uri!=='https://oauth2.googleapis.com/token')throw new Error();}catch{throw new Error('FIRESTORE_BACKUP_SERVICE_ACCOUNT_JSON must be a valid Google service-account JSON');}
 }
 if(production && !frontendUrl.startsWith('https://'))throw new Error('FRONTEND_URL must use HTTPS in production');
 // Operator mail settings may live in data/secrets.json when environment variables are absent,
 // so review and reminder delivery can be configured without touching the process environment.
 const storedMail=name=>{const value=stored[name];return typeof value==='string'&&value.trim()?value.trim():''};
 const mailEnv={resendKey:env.RESEND_API_KEY||storedMail('resendKey'),mailFrom:env.MAIL_FROM||storedMail('mailFrom'),mailProvider:env.MAIL_PROVIDER||storedMail('mailProvider')||'auto',smtpHost:env.SMTP_HOST||storedMail('smtpHost'),smtpPort:env.SMTP_PORT||storedMail('smtpPort'),smtpSecure:env.SMTP_SECURE||storedMail('smtpSecure'),smtpUser:env.SMTP_USER||storedMail('smtpUser'),smtpPass:env.SMTP_PASS||storedMail('smtpPass')};
 const gmailClientId=env.GMAIL_CLIENT_ID||'',gmailClientSecret=env.GMAIL_CLIENT_SECRET||'',gmailRefreshToken=env.GMAIL_REFRESH_TOKEN||'',gmailUser=env.GMAIL_USER||'pongy.support@gmail.com';
 return {productServiceAccount:env.PONGY_PRODUCT_SERVICE_ACCOUNT_JSON||'',piperPython:env.PIPER_PYTHON||'',piperModel:env.PIPER_MODEL||'',maintenanceMode:env.MAINTENANCE_MODE==='true',root,dataDir,reminderKeyPath:databaseFile?databaseFile+'.reminder-vapid.json':path.join(dataDir,'reminder-vapid.json'),port,production,jwtSecret,sessionSecret,historyEncryptionKey,frontendUrl,trustindexWidgetId,publicApiOrigin,firebaseKey,firebaseProject,firestoreEnabled:env.FIREBASE_FIRESTORE_ENABLED==='true',firestoreSqliteBackupEnabled,firestoreBackupServiceAccountJson,firestoreBackupEncryptionKey,firestoreBackupIntervalMs,persistentTaskStoreEnabled,persistentTaskFirestoreServiceAccountJson,persistentTaskEncryptionKey,persistentTaskOwnerHashKey,persistentWorkflowEnabled,renderApiKey,persistentWorkflowSlug,persistentWorkflowInternalToken,persistentWorkflowAppUrl,persistentExecutorMode,stableSecrets:!!(env.JWT_SECRET&&env.SESSION_SECRET),developerEmails,localDevAuth:env.PONGY_LOCAL_DEV_AUTH==='true',render:env.RENDER==='true',persistentDataPathConfigured:!!env.DATA_DIR&&path.isAbsolute(env.DATA_DIR),absoluteStoragePathConfigured:!!((env.DATA_DIR&&path.isAbsolute(env.DATA_DIR))||(env.DATABASE_PATH&&path.isAbsolute(env.DATABASE_PATH))),historyEncryptionKeyExplicit:!!env.HISTORY_ENCRYPTION_KEY,

  databasePath:env.DATABASE_PATH?path.resolve(root,env.DATABASE_PATH):fs.existsSync(path.join(root,'pongy.db'))?path.join(root,'pongy.db'):path.join(dataDir,'pongy.db'),
  billing:{enabled:env.BILLING_ENABLED==='true',yookassaShop:String(env.YOOKASSA_SHOP_ID||''),yookassaKey:String(env.YOOKASSA_SECRET_KEY||''),stripeKey:String(env.STRIPE_SECRET_KEY||''),usdRub:Number(env.USD_RUB_RATE)||null},
  allowedOrigins:new Set([frontendUrl,...String(env.CORS_ORIGINS||'').split(',').filter(Boolean).map(v=>new URL(v.trim()).origin)]),
  cookieSecure:production||frontendUrl.startsWith('https://'),cookieSameSite:env.COOKIE_SAMESITE==='none'?'none':env.COOKIE_SAMESITE==='lax'?'lax':publicApiOrigin&&new URL(publicApiOrigin).hostname!==new URL(frontendUrl).hostname&&frontendUrl.startsWith('https://')&&publicApiOrigin.startsWith('https://')?'none':'lax',
  trustProxy:env.TRUST_PROXY?Number(env.TRUST_PROXY):env.RENDER==='true'?1:false,
  rateLimitRedisUrl,rateLimitRedisToken,redisUrl,
  resourcesEnabled:env.APILAYER_ENABLED==='true',resourceMonthlyLimit:Math.min(100,Math.max(1,Number(env.APILAYER_MONTHLY_LIMIT)||100)),resourceKeys:Object.fromEntries(['mediastack','numverify','ipstack','aviationstack','positionstack','countrylayer','marketstack','mailboxlayer'].map(name=>[name,String(env['APILAYER_'+name.toUpperCase()+'_KEY']||env.APILAYER_API_KEY||'').trim()])),
  tavilySearchKey:env.TAVILY_API_KEY||'',braveSearchKey:env.BRAVE_SEARCH_API_KEY||'',
  imageProvider,imageApiMode:['images','chat'].includes(env.IMAGE_API_MODE)?env.IMAGE_API_MODE:'auto',imageGenerationEnabled:env.IMAGE_GENERATION_ENABLED!=='false'&&(imageProvider!=='openrouter'||String(env.IMAGE_MODEL||'').endsWith(':free')),paidModelsEnabled:false,imageModel:imageProvider==='cloudflare'?'@cf/black-forest-labs/flux-1-schnell':imageProvider==='openrouter'?(env.IMAGE_MODEL||''):'pollinations-classic',
  cloudflareToken:String(env.CLOUDFLARE_API_TOKEN||'').trim(),cloudflareAccountId:String(env.CLOUDFLARE_ACCOUNT_ID||'').trim(),cloudflareAiDailyNeuronBudget:neuronLimit('CLOUDFLARE_AI_DAILY_NEURON_BUDGET',8000,10000),cloudflareTextDailyNeuronBudget:neuronLimit('CLOUDFLARE_TEXT_DAILY_NEURON_BUDGET',4000,8000),cloudflareImageDailyNeuronBudget:neuronLimit('CLOUDFLARE_IMAGE_DAILY_NEURON_BUDGET',4000,8000),cloudflareTextEnabled:env.CLOUDFLARE_TEXT_ENABLED==='true'&&cloudflareReady,cloudflareImageSteps:Math.min(8,Math.max(1,Math.floor(Number(env.CLOUDFLARE_IMAGE_STEPS)||4))),cloudflareImageDailyLimit:Math.min(60,Math.max(1,Math.floor(Number(env.CLOUDFLARE_IMAGE_DAILY_LIMIT)||60))),
  geminiEnabled:env.GEMINI_ENABLED==='true',geminiComplianceApproved:production&&env.GEMINI_COMPLIANCE_APPROVED==='true',geminiAllowPaid:env.GEMINI_ALLOW_PAID==='true',geminiKey:String(env.GEMINI_API_KEY||'').trim(),geminiModel:env.GEMINI_MODEL||'gemini-4-hydrogen',geminiFastModel:env.GEMINI_FAST_MODEL||'gemini-3.8-flash',
  deepseekEnabled:env.DEEPSEEK_ENABLED==='true',deepseekAllowPaid:env.DEEPSEEK_ALLOW_PAID==='true',deepseekKey:String(env.DEEPSEEK_API_KEY||'').trim(),deepseekModel:/^[a-z0-9][a-z0-9._-]{0,79}$/.test(env.DEEPSEEK_MODEL||'')?env.DEEPSEEK_MODEL:'deepseek-flash',
  plasmonApiKey:String(env.PONGY_22_PLASMON_API_KEY||'').trim(),plasmonModel:/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,179}$/.test(env.PONGY_22_PLASMON_MODEL||'gpt-6.3-astra')?String(env.PONGY_22_PLASMON_MODEL||'gpt-6.3-astra').trim():'',plasmonBaseUrl:(()=>{const value=String(env.PONGY_22_PLASMON_BASE_URL||'https://tooken.club/v1').trim();let url;try{url=new URL(value)}catch{throw new Error('PONGY_22_PLASMON_BASE_URL must be a valid HTTPS URL')}if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw new Error('PONGY_22_PLASMON_BASE_URL must be HTTPS without credentials, query or fragment');return value.endsWith('/')?value.slice(0,-1):value;})(),plasmonAttemptMs:Math.min(30000,Math.max(3000,Number(env.PONGY_22_PLASMON_TIMEOUT_MS)||10000)),
  openrouterKey:env.OPENROUTER_API_KEY||env.OPENROUTER_KEY||'',resendKey:mailEnv.resendKey,mailFrom:mailEnv.mailFrom,mailProvider:mailEnv.mailProvider,feedbackEmail:env.FEEDBACK_EMAIL||'pongy.support@gmail.com',smtpHost:mailEnv.smtpHost,smtpPort:mailEnv.smtpPort,smtpSecure:mailEnv.smtpSecure,smtpUser:mailEnv.smtpUser,smtpPass:mailEnv.smtpPass,gmailClientId,gmailClientSecret,gmailRefreshToken,gmailUser,
  connectionGoogleId:env.CONNECTION_GOOGLE_CLIENT_ID||'',connectionGoogleSecret:env.CONNECTION_GOOGLE_CLIENT_SECRET||'',connectionGithubId:env.CONNECTION_GITHUB_CLIENT_ID||'',connectionGithubSecret:env.CONNECTION_GITHUB_CLIENT_SECRET||'',connectionSlackId:env.CONNECTION_SLACK_CLIENT_ID||'',connectionSlackSecret:env.CONNECTION_SLACK_CLIENT_SECRET||'',
  googleId:env.GOOGLE_CLIENT_ID||'',googleSecret:env.GOOGLE_CLIENT_SECRET||'',googleCallback:env.GOOGLE_CALLBACK_URL||oauthOrigin+'/auth/google/callback',
  githubId:env.GITHUB_CLIENT_ID||'',githubSecret:env.GITHUB_CLIENT_SECRET||'',githubCallback:env.GITHUB_CALLBACK_URL||oauthOrigin+'/auth/github/callback',
  modelPreferences:String(env.FREE_MODEL_PREFERENCES||'').split(',').map(s=>s.trim()).filter(Boolean),
  codingOutputTokens:Math.min(131072,Math.max(2048,Number(env.MAX_CODING_OUTPUT_TOKENS)||32768)),maxOutputTokens:Math.min(65536,Math.max(128,Number(env.MAX_OUTPUT_TOKENS)||16384)),maxAiAttempts:Math.min(8,Math.max(1,Number(env.MAX_AI_ATTEMPTS)||6)),
  aiProjectTotalMs:Math.min(900000,Math.max(60000,Number(env.AI_PROJECT_TOTAL_MS)||300000)),aiTotalMs:Math.min(600000,Math.max(30000,Number(env.AI_TOTAL_MS)||180000)),aiAttemptMs:Math.min(15000,Math.max(5000,Number(env.AI_ATTEMPT_MS)||15000)),aiFirstTokenMs:Math.min(15000,Math.max(3000,Number(env.AI_FIRST_TOKEN_MS)||8000)),aiComplexFirstTokenMs:Math.min(15000,Math.max(5000,Number(env.AI_COMPLEX_FIRST_TOKEN_MS)||Number(env.AI_FIRST_TOKEN_MS)||12000)),modelCacheMs:1800000,maxConcurrent:8};
}

export function storageStartupWarning(config){
 if(!config?.render)return null;
 if(config.absoluteStoragePathConfigured)return '[storage] An absolute data path is configured; verify that it is backed by a mounted persistent disk before relying on SQLite persistence.';
 if(config.firestoreSqliteBackupEnabled)return '[storage] Render local SQLite is ephemeral; verified Firestore snapshots are enabled, but changes since the last completed snapshot may be lost if the instance is replaced.';
 return '[storage] Render has no absolute DATA_DIR or DATABASE_PATH configured; SQLite data and generated secrets are stored inside the app filesystem and may be lost when the instance is replaced.';
}
