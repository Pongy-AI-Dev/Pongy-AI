import test from 'node:test';
import assert from 'node:assert/strict';
import {providerError} from '../lib/ai.js';

test('OpenRouter free daily quota is distinguished from a single-model 429',()=>{
 const result=providerError(429,JSON.stringify({error:{code:429,message:'Rate limit exceeded: free-models-per-day',metadata:{provider_name:'OpenRouter'}}}));
 assert.equal(result.code,'AI_FREE_DAILY_LIMIT');
 assert.match(result.error,/общий дневной лимит/i);
 assert.match(result.error,/не увеличит/i);
 assert.doesNotMatch(result.error,/OpenRouter/i);
});

test('OpenRouter shared free minute quota is distinguished from provider overload',()=>{
 const result=providerError(429,{error:{message:'Rate limit exceeded: free-models-per-min'}});
 assert.equal(result.code,'AI_SHARED_RATE_LIMIT');
 assert.match(result.error,/общий поток бесплатных запросов/i);
});

test('provider-specific 429 remains eligible for model fallback',()=>{
 const result=providerError(429,{error:{message:'Provider overloaded; please retry'}});
 assert.equal(result.code,'AI_RATE_LIMIT');
 assert.match(result.error,/другую доступную модель/i);
});

test('account-wide 429 does not trigger futile free-model switching',()=>{
 const result=providerError(429,'{"error":{"message":"Account rate limit exceeded"}}');
 assert.equal(result.code,'AI_SHARED_RATE_LIMIT');
});

test('non-rate-limit errors retain their existing safe classification',()=>{
 assert.equal(providerError(401,'bad key').code,'AI_CREDENTIALS_REJECTED');
 assert.equal(providerError(402,'no credits').code,'AI_QUOTA');
 assert.equal(providerError(503,'').code,'AI_UNAVAILABLE');
});
