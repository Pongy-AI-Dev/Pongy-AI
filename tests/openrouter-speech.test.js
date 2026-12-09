import test from 'node:test';
import assert from 'node:assert/strict';
import {createOpenRouterSpeech,openrouterSpeechConfigured} from '../lib/openrouter-speech.js';

const config={openrouterKey:'x'.repeat(48),frontendUrl:'https://pongy-ai.devs.surf'};
const audio=Buffer.alloc(512,7);
test('OpenRouter speech uses Fish Audio S3 first and S2.1 only as provider fallback',async()=>{
 const calls=[];const engine=createOpenRouterSpeech(config,async(url,options)=>{calls.push({url,body:JSON.parse(options.body),authorization:options.headers.Authorization});if(calls.length===1)return Response.json({error:{message:'provider overloaded'}},{status:503});return new Response(audio,{status:200,headers:{'content-type':'audio/mpeg'}});});
 const result=await engine.synthesize('Привет, Pongy');assert.equal(result.model,'fish-audio/s2.1-pro-free:free');assert.equal(result.contentType,'audio/mpeg');assert.equal(result.audio.length,audio.length);assert.equal(calls.length,2);assert.equal(calls[0].body.model,'fish-audio/s3-pro:free');assert.equal(calls[1].body.model,'fish-audio/s2.1-pro-free:free');assert.equal(calls[0].body.input,'Привет, Pongy');assert.equal(calls[0].authorization,'Bearer '+config.openrouterKey);
});

test('global free quota stops TTS fallback instead of wasting another request',async()=>{
 let calls=0;const engine=createOpenRouterSpeech(config,async()=>{calls++;return Response.json({error:{message:'Rate limit exceeded: free-models-per-day'}},{status:429});});
 await assert.rejects(engine.synthesize('Hello'),e=>e.code==='AI_FREE_DAILY_LIMIT');assert.equal(calls,1);
});

test('Fish Audio transcription sends the OpenRouter base64 contract and returns text',async()=>{
 let request;const engine=createOpenRouterSpeech(config,async(url,options)=>{request={url,body:JSON.parse(options.body),headers:options.headers};return Response.json({text:'Привет, Pongy',usage:{seconds:2.5,cost:0}});});
 const result=await engine.transcribe({audioBase64:Buffer.alloc(512,9).toString('base64'),format:'webm',language:'ru-RU'});
 assert.equal(request.url,'https://openrouter.ai/api/v1/audio/transcriptions');assert.equal(request.body.model,'fish-audio/transcribe-2-pro:free');assert.equal(request.body.input_audio.format,'webm');assert.equal(request.body.language,'ru');assert.equal(result.text,'Привет, Pongy');assert.equal(result.usage.seconds,2.5);
});

test('speech helper rejects malformed or oversized input before contacting OpenRouter',async()=>{
 let calls=0;const engine=createOpenRouterSpeech(config,async()=>{calls++;throw Error('must not call')});
 await assert.rejects(engine.synthesize(' '),e=>e.code==='SPEECH_INPUT');
 await assert.rejects(engine.transcribe({audioBase64:'not base64',format:'wav'}),e=>e.code==='SPEECH_INPUT');
 await assert.rejects(engine.transcribe({audioBase64:Buffer.alloc(300).toString('base64'),format:'exe'}),e=>e.code==='SPEECH_FORMAT');
 assert.equal(calls,0);assert.equal(openrouterSpeechConfigured(config),true);assert.equal(openrouterSpeechConfigured({openrouterKey:''}),false);
});
