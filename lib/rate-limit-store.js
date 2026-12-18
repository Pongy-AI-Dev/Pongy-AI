import {createHmac} from 'node:crypto';
import {createClient} from 'redis';

const INCR="local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]); end; return {n,redis.call('PTTL',KEYS[1])}";
const DECR="local n=redis.call('GET',KEYS[1]); if not n then return 0 end; n=redis.call('DECR',KEYS[1]); if n<=0 then redis.call('DEL',KEYS[1]); return 0 end; return n";
const READ="local n=redis.call('GET',KEYS[1]); if not n then return {0,-2} end; return {tonumber(n),redis.call('PTTL',KEYS[1])}";

function makeKey(secret,prefix,value){
 if(typeof secret!=='string'||secret.length<32)throw new Error('Rate-limit key secret must contain at least 32 characters');
 return 'pongy:rl:v1:'+String(prefix).replace(/[^a-zA-Z0-9:_-]/g,'_')+':'+createHmac('sha256',secret).update(String(value)).digest('hex');
}
function hitResult(value){
 if(!Array.isArray(value)||value.length<2)throw new Error('Invalid shared rate-limit result');
 const totalHits=Number(value[0]),ttl=Number(value[1]);
 if(!Number.isFinite(totalHits)||!Number.isFinite(ttl))throw new Error('Invalid shared rate-limit counters');
 return {totalHits,resetTime:new Date(Date.now()+Math.max(0,ttl))};
}
function openCircuit(state){
 state.failures=Math.min(8,(state.failures||0)+1);
 state.retryAfter=Date.now()+Math.min(30000,1000*2**Math.min(state.failures-1,5));
}

export class RedisRestRateLimitStore{
 constructor({url,token,fetchImpl=fetch,keySecret,prefix='default',timeoutMs=4000}={}){
  if(!url||!token)throw new Error('Redis REST URL and token are required');
  const u=new URL(url);
  if(u.protocol!=='https:')throw new Error('Redis REST endpoint must use HTTPS');
  if(typeof fetchImpl!=='function')throw new Error('fetch implementation required');
  this.url=u.toString();this.token=token;this.fetchImpl=fetchImpl;this.keySecret=keySecret;
  this.prefix=String(prefix);this.timeoutMs=timeoutMs;this.windowMs=60000;this.failures=0;this.retryAfter=0;
  makeKey(this.keySecret,this.prefix,'validation');
 }
 init(options){if(Number.isFinite(options?.windowMs)&&options.windowMs>0)this.windowMs=options.windowMs;}
 key(value){return makeKey(this.keySecret,this.prefix,value);}
 async command(args){
  if(Date.now()<this.retryAfter)throw new Error('Shared rate-limit store circuit is open');
  try{
   const r=await this.fetchImpl(this.url,{method:'POST',headers:{Authorization:'Bearer '+this.token,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(this.timeoutMs),redirect:'error'});
   if(!r?.ok)throw new Error('Redis REST request failed with status '+(r?.status||'unknown'));
   const p=await r.json();if(p?.error)throw new Error('Redis REST command failed');
   this.failures=0;this.retryAfter=0;return p?.result;
  }catch(error){openCircuit(this);throw error;}
 }
 async increment(value){return hitResult(await this.command(['EVAL',INCR,'1',this.key(value),String(this.windowMs)]));}
 async decrement(value){await this.command(['EVAL',DECR,'1',this.key(value)]);}
 async resetKey(value){await this.command(['DEL',this.key(value)]);}
 async get(value){const x=await this.command(['EVAL',READ,'1',this.key(value)]);const result=hitResult(x);return result.totalHits>0?result:undefined;}
}

export function createRenderRedisConnection(url,{timeoutMs=3000}={}){
 const u=new URL(String(url||''));
 if(!['redis:','rediss:'].includes(u.protocol)||!u.hostname||u.search||u.hash)throw new Error('REDIS_URL must be a valid redis:// or rediss:// connection URL');
 const client=createClient({
  url:u.toString(),
  disableOfflineQueue:true,
  socket:{
   connectTimeout:timeoutMs,
   keepAlive:5000,
   noDelay:true,
   reconnectStrategy:retries=>retries>=3?false:Math.min(250*2**retries,1000)
  }
 });
 client.on('error',()=>{});
 let connecting=null,failures=0,retryAfter=0;
 async function ensureConnected(){
  if(client.isReady)return;
  if(Date.now()<retryAfter)throw new Error('Shared Redis circuit is open');
  if(!client.isOpen){
   if(!connecting){
    connecting=client.connect().then(()=>{failures=0;retryAfter=0;}).catch(error=>{openCircuit({get failures(){return failures;},set failures(v){failures=v;},set retryAfter(v){retryAfter=v;}});throw error;}).finally(()=>{connecting=null;});
   }
   await connecting;
  }
  if(!client.isReady)throw new Error('Shared Redis connection is not ready');
 }
 async function close(){try{if(client.isOpen)await client.close();}catch{try{client.destroy();}catch{}}}
 return {client,ensureConnected,close};
}

export class RenderRedisRateLimitStore{
 constructor({connection,keySecret,prefix='default'}={}){
  if(!connection?.client||typeof connection.ensureConnected!=='function')throw new Error('Render Redis connection is required');
  this.connection=connection;this.keySecret=keySecret;this.prefix=String(prefix);this.windowMs=60000;this.failures=0;this.retryAfter=0;
  makeKey(this.keySecret,this.prefix,'validation');
 }
 init(options){if(Number.isFinite(options?.windowMs)&&options.windowMs>0)this.windowMs=options.windowMs;}
 key(value){return makeKey(this.keySecret,this.prefix,value);}
 async command(script,key,args=[]){
  if(Date.now()<this.retryAfter)throw new Error('Shared rate-limit store circuit is open');
  try{
   await this.connection.ensureConnected();
   const result=await this.connection.client.eval(script,{keys:[key],arguments:args.map(String)});
   this.failures=0;this.retryAfter=0;return result;
  }catch(error){openCircuit(this);throw error;}
 }
 async increment(value){return hitResult(await this.command(INCR,this.key(value),[this.windowMs]));}
 async decrement(value){await this.command(DECR,this.key(value));}
 async resetKey(value){if(Date.now()<this.retryAfter)throw new Error('Shared rate-limit store circuit is open');try{await this.connection.ensureConnected();await this.connection.client.del(this.key(value));this.failures=0;this.retryAfter=0;}catch(error){openCircuit(this);throw error;}}
 async get(value){const result=hitResult(await this.command(READ,this.key(value)));return result.totalHits>0?result:undefined;}
}
export const createRedisRateLimitStore=options=>new RedisRestRateLimitStore(options);


// A read-only probe used only by authenticated developer diagnostics. It never
// returns or logs connection URLs, usernames, passwords, bearer tokens or Redis keys.
export async function inspectSharedRateLimitBackend({connection, url='', token='', fetchImpl=fetch, timeoutMs=3000}={}) {
 const backend = connection ? 'render-key-value' : url && token ? 'upstash-rest' : 'local';
 if (!connection && !(url && token)) return {backend, configured:false, ready:false, latencyMs:null};
 const started = Date.now();
 try {
  let pong;
  if (connection) {
   let timer;
   try {
    const ping = (async()=>{await connection.ensureConnected();return connection.client.ping();})();
    pong = await Promise.race([ping,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Redis PING timed out')),timeoutMs);})]);
   } finally {clearTimeout(timer);}
  } else {
   const response = await fetchImpl(url, {
    method:'POST',
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify(['PING']),
    signal:AbortSignal.timeout(timeoutMs),
    redirect:'error'
   });
   if (!response?.ok) throw new Error('Redis probe request failed');
   const payload = await response.json();
   if (payload?.error) throw new Error('Redis probe command failed');
   pong = payload?.result;
  }
  if (pong !== 'PONG') throw new Error('Redis did not return PONG');
  return {backend, configured:true, ready:true, latencyMs:Math.max(0,Date.now()-started)};
 } catch {
  return {backend, configured:true, ready:false, latencyMs:Math.max(0,Date.now()-started)};
 }
}
