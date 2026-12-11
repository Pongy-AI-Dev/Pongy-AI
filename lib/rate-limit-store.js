import {createHmac} from 'node:crypto';
const INCR="local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]); end; return {n,redis.call('PTTL',KEYS[1])}";
const DECR="local n=redis.call('GET',KEYS[1]); if not n then return 0 end; n=redis.call('DECR',KEYS[1]); if n<=0 then redis.call('DEL',KEYS[1]); return 0 end; return n";
const READ="local n=redis.call('GET',KEYS[1]); if not n then return {0,-2} end; return {tonumber(n),redis.call('PTTL',KEYS[1])}";
export class RedisRestRateLimitStore{
 constructor({url,token,fetchImpl=fetch,keySecret,prefix='default',timeoutMs=4000}={}){if(!url||!token||!keySecret)throw new Error('Redis REST URL, token and key secret are required');const u=new URL(url);if(u.protocol!=='https:')throw new Error('Redis REST endpoint must use HTTPS');if(typeof fetchImpl!=='function')throw new Error('fetch implementation required');this.url=u.toString();this.token=token;this.fetchImpl=fetchImpl;this.keySecret=keySecret;this.prefix=String(prefix).replace(/[^a-zA-Z0-9:_-]/g,'_');this.timeoutMs=timeoutMs;this.windowMs=60000;}
 init(options){if(Number.isFinite(options?.windowMs)&&options.windowMs>0)this.windowMs=options.windowMs;}
 key(v){return 'pongy:rl:v1:'+this.prefix+':'+createHmac('sha256',this.keySecret).update(String(v)).digest('hex');}
 async command(args){const r=await this.fetchImpl(this.url,{method:'POST',headers:{Authorization:'Bearer '+this.token,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(this.timeoutMs),redirect:'error'});if(!r?.ok)throw new Error('Redis REST request failed with status '+(r?.status||'unknown'));const p=await r.json();if(p?.error)throw new Error('Redis REST command failed');return p?.result;}
 async increment(v){const x=await this.command(['EVAL',INCR,'1',this.key(v),String(this.windowMs)]);if(!Array.isArray(x)||x.length<2)throw new Error('Invalid Redis increment result');const n=Number(x[0]),ttl=Number(x[1]);if(!Number.isFinite(n)||!Number.isFinite(ttl))throw new Error('Invalid Redis counters');return {totalHits:n,resetTime:new Date(Date.now()+Math.max(0,ttl))};}
 async decrement(v){await this.command(['EVAL',DECR,'1',this.key(v)]);}
 async resetKey(v){await this.command(['DEL',this.key(v)]);}
 async get(v){const x=await this.command(['EVAL',READ,'1',this.key(v)]);if(!Array.isArray(x)||Number(x[0])<=0)return undefined;return {totalHits:Number(x[0]),resetTime:new Date(Date.now()+Math.max(0,Number(x[1])))};}
}
export const createRedisRateLimitStore=options=>new RedisRestRateLimitStore(options);
