const RESERVE_LUA = `
local dailyUsed = tonumber(redis.call('GET', KEYS[1]) or '0')
local requestUsed = tonumber(redis.call('GET', KEYS[2]) or '0')
local amount = tonumber(ARGV[1])
local requestLimit = tonumber(ARGV[2])
local dailyLimit = tonumber(ARGV[3])
local ttl = tonumber(ARGV[4])
if not amount or amount < 1 then return {0, dailyUsed, requestUsed, 1} end
if amount > requestLimit or requestUsed + amount > requestLimit then return {0, dailyUsed, requestUsed, 2} end
if dailyUsed + amount > dailyLimit then return {0, dailyUsed, requestUsed, 3} end
local dailyTotal = redis.call('INCRBY', KEYS[1], amount)
if dailyTotal == amount then redis.call('EXPIRE', KEYS[1], ttl) end
local requestTotal = redis.call('INCRBY', KEYS[2], amount)
if requestTotal == amount then redis.call('EXPIRE', KEYS[2], ttl) end
return {1, dailyTotal, requestTotal, 0}
`;
const MAX_DAILY_MICRO_USD=1_000_000,MAX_REQUEST_MICRO_USD=100_000,MAX_OUTPUT_TOKENS=4096;
// Conservative peak cache-miss pricing snapshot: $0.30/1M input and $1.20/1M output.
// Every UTF-8 input byte is budgeted as one input token.
export function estimateDeepseekCostMicros({messages=[],tools=[],maxOutputTokens=MAX_OUTPUT_TOKENS}={}){
 const serialized=JSON.stringify({messages,tools});if(typeof serialized!=='string')throw Error('DeepSeek request cannot be measured safely');
 const inputBytes=Buffer.byteLength(serialized,'utf8'),outputTokens=Math.max(1,Math.min(MAX_OUTPUT_TOKENS,Math.floor(Number(maxOutputTokens)||MAX_OUTPUT_TOKENS)));
 return Math.max(1,Math.ceil(inputBytes*0.30)+Math.ceil(outputTokens*1.20));
}
function boundedUsd(value,fallback,ceiling){const n=Number(value),safe=Number.isFinite(n)&&n>0?n:fallback;return Math.min(ceiling,Math.max(0.01,safe));}
export function createDeepseekSpendBudget(connection,{dailyBudgetUsd=1,maxRequestUsd=0.10,now=Date.now,keyPrefix='pongy:ai:budget:deepseek:v1'}={}){
 if(!connection||typeof connection.ensureConnected!=='function'||!connection.client||typeof connection.client.eval!=='function')throw new TypeError('A shared Redis connection with EVAL support is required');
 const dailyLimit=Math.min(MAX_DAILY_MICRO_USD,Math.round(boundedUsd(dailyBudgetUsd,1,1)*1_000_000));
 const requestLimit=Math.min(MAX_REQUEST_MICRO_USD,Math.round(boundedUsd(maxRequestUsd,0.10,0.10)*1_000_000));
 async function reserve({requestId,messages=[],tools=[],maxOutputTokens=MAX_OUTPUT_TOKENS}={}){
  if(typeof requestId!=='string'||!/^[A-Za-z0-9_-]{8,80}$/.test(requestId))throw new TypeError('A server-generated request ID is required');
  const nowMs=Number(now());if(!Number.isFinite(nowMs))throw new TypeError('Clock returned an invalid timestamp');
  const date=new Date(nowMs),day=date.toISOString().slice(0,10).replace(/-/g,''),nextMidnight=Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate()+1),ttlSeconds=Math.max(60,Math.ceil((nextMidnight-nowMs)/1000)+60);
  const amount=estimateDeepseekCostMicros({messages,tools,maxOutputTokens}),dailyKey=keyPrefix+':day:'+day,requestKey=keyPrefix+':request:'+day+':'+requestId;
  await connection.ensureConnected();
  const result=await connection.client.eval(RESERVE_LUA,{keys:[dailyKey,requestKey],arguments:[String(amount),String(requestLimit),String(dailyLimit),String(ttlSeconds)]});
  if(!Array.isArray(result)||result.length<4)throw Error('Shared DeepSeek spend ledger returned an invalid result');
  const status=Number(result[3]),allowed=Number(result[0])===1;
  return {allowed,reason:allowed?'reserved':status===2?'request_limit':status===3?'daily_limit':'invalid_reservation',reservedUsd:amount/1_000_000,dailyUsedUsd:Number(result[1])/1_000_000,requestUsedUsd:Number(result[2])/1_000_000,dailyBudgetUsd:dailyLimit/1_000_000,maxRequestUsd:requestLimit/1_000_000};
 }
 return Object.freeze({reserve});
}
