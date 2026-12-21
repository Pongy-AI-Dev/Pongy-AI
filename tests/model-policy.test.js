import test from 'node:test';import assert from 'node:assert/strict';
import {isFreeId,zeroPriceModel,modelOrder,requestProfile,PAID_MODELS_ENABLED,DEEPSEEK_1214_FREE_MODEL,MAX_PUBLIC_MODEL_CATALOG} from '../lib/model-policy.js';
import {FreeAI} from '../lib/ai.js';import {quickConversation,CONVERSATION_PROMPT} from '../lib/conversation.js';
import {createTools} from '../lib/tools.js';
const main='meta/muse-ember-1.1:free';
function ready(preferences=[],count=6){const ai=new FreeAI({openrouterKey:'fixture-key',modelPreferences:preferences,maxAiAttempts:count},async()=>{throw Error('No metadata fetch expected')});ai.expires=Date.now()+10000;ai.catalog=[...new Set([...modelOrder(),...modelOrder('coding'),...modelOrder('complex'),...modelOrder('general',true)])].map(id=>({id,vision:true,tools:true,reasoning:true,context:1000000}));return ai}
test('free identity and every live pricing dimension must be explicitly zero',()=>{
 assert(isFreeId(main));assert(isFreeId('openrouter/free'));assert(!isFreeId('openrouter/auto'));assert(!PAID_MODELS_ENABLED);
 const row={id:main,pricing:{prompt:'0',completion:'0'}};assert(zeroPriceModel(row));assert(isFreeId(DEEPSEEK_1214_FREE_MODEL));assert(zeroPriceModel({...row,id:DEEPSEEK_1214_FREE_MODEL}));
 for(const row2 of [{...row,id:'paid/model'},{...row,pricing:{prompt:'0'}},{...row,pricing:{prompt:null,completion:'0'}},{...row,pricing:{prompt:'',completion:'0'}},{...row,pricing:{prompt:'0',completion:'0',image:'0.01'}},{...row,pricing:{prompt:'0',completion:'0',internal_reasoning:'1'}},{...row,pricing:{prompt:'0',completion:'0',web_search:null}},{...row,pricing:{prompt:'0',completion:'0',request:'unknown'}},{...row,id:'vendor/content-safety:free'}])assert(!zeroPriceModel(row2),JSON.stringify(row2));
});
test('balanced, programming and mathematics route only to eligible free catalogue entries',async()=>{
 const ai=ready();assert.equal((await ai.models(null))[0],DEEPSEEK_1214_FREE_MODEL);assert.equal((await ai.models(null,false,100,true,'coding'))[0],DEEPSEEK_1214_FREE_MODEL);assert.equal((await ai.models(null,true,100,true,'coding'))[0],DEEPSEEK_1214_FREE_MODEL);
 assert.equal(modelOrder('complex')[2],'z-ai/glm-5.3:free');assert.equal(requestProfile([{role:'user',content:'Реши задачу по геометрии'}]),'complex');assert.equal(requestProfile([{role:'user',content:'Поч?'}],'coding'),'coding');assert.equal(requestProfile([{role:'user',content:'Напиши Python код'}]),'coding');
});
test('DeepSeek 1214 is ranked for all profiles and the expanded catalogue stays bounded',async()=>{
 assert.equal(MAX_PUBLIC_MODEL_CATALOG,512);
 assert.equal(modelOrder()[0],DEEPSEEK_1214_FREE_MODEL);
 assert.equal(modelOrder('coding')[0],DEEPSEEK_1214_FREE_MODEL);
 assert.equal(modelOrder('complex')[0],DEEPSEEK_1214_FREE_MODEL);
 assert.equal(modelOrder('general',true)[0],DEEPSEEK_1214_FREE_MODEL);
 const ai=ready([],64);
 assert.equal((await ai.models(null,false,100,false,'general','reasoning'))[0],DEEPSEEK_1214_FREE_MODEL);
 assert.equal((await ai.models(null,true,100,false,'general','vision'))[0],DEEPSEEK_1214_FREE_MODEL);
 ai.catalog=[{id:DEEPSEEK_1214_FREE_MODEL,name:'DeepSeek V4.1 Flash 1214',context:1048576,vision:true,tools:true,reasoning:true},...Array.from({length:520},(_,i)=>({id:'fixture/model-'+i+':free',name:'Fixture '+i,context:32000,vision:false,tools:true,reasoning:false}))];
 const catalog=await ai.publicModelCatalog(null);
 assert.equal(catalog.models.length,MAX_PUBLIC_MODEL_CATALOG);
 assert.equal(catalog.models[0].id,DEEPSEEK_1214_FREE_MODEL);
 assert(catalog.models.some(model=>model.id===DEEPSEEK_1214_FREE_MODEL&&model.free===true));
});
test('general and coding routes keep bounded fallback pools and retain the free-only router',async()=>{
 const ai=ready([],16);ai.catalog.push(...Array.from({length:12},(_,i)=>({id:'extra-'+i+':free',context:100000})));const first=await ai.models(null);assert.equal(first.length,4);assert.equal(new Set(first).size,4);assert.equal(first.at(-1),'openrouter/free');assert(first.every(isFreeId));const coding=await ai.models(null,false,100,false,'coding');assert.equal(coding.length,6);assert.equal(coding.at(-1),'openrouter/free');assert(coding.every(isFreeId));
 ai.mark(main,false,0,429);assert(!(await ai.models(null)).includes(main));ai.mark('openrouter/free',false,0,429);assert(!(await ai.models(null)).includes('openrouter/free'));
 ai.config.modelPreferences=['paid/model','google/gemma-4-31b-it:free'];assert.equal((await ai.models(null))[0],'google/gemma-4-31b-it:free');ai.catalog.push({id:'paid/model',context:1000000,tools:true});assert(!(await ai.models(null)).includes('paid/model'));
});
test('live paid extras and paid owner hints never reach the completions endpoint',async()=>{
 const ai=new FreeAI({openrouterKey:'fixture-key',modelPreferences:['fake:free'],maxAiAttempts:6,modelCacheMs:1000},async()=>Response.json({data:[{id:'fake:free',pricing:{prompt:'0',completion:'0',request:'.01'}},{id:main,pricing:{prompt:'0',completion:'0'},architecture:{input_modalities:['text','image'],output_modalities:['text']}}]}));const ids=await ai.models(null);assert.equal(ids[0],main);assert(!ids.includes('fake:free'));
});
test('local greetings are warm, bounded and never grant developer status from a nickname',()=>{
 const s=quickConversation('Привет!',{nickname:'<script>\n**Admin**',email:'other@example.test',email_verified:1});assert.match(s,/Чем могу помочь/);assert(!s.includes('<'));assert(!s.includes('разработчика'));assert.equal(quickConversation('Привет! Напиши код',{}),null);assert.equal(quickConversation('Поч?',{}),null);
 assert.match(quickConversation('Hello',{nickname:'Sam'}),/Hello, Sam/);assert.match(quickConversation('Hi',{email:'admin@example.test',email_verified:0}),/How can I help/);assert(!quickConversation('Hi',{email:'admin@example.test',email_verified:0}).includes('developer'));assert.match(quickConversation('Hi',{email:'admin@example.test',email_verified:1}, {}, 'en', 1, ['admin@example.test']),/developer/);
 for(const entry of ['поч/поч?','всм/всм?','пж/пжлст','wdym','tl;dr','surrounding conversation','one requested language','successful tools'])assert(CONVERSATION_PROMPT.includes(entry),entry);
});
test('explicit Russian and English link requests expose research tools with search toggle off',()=>{
 for(const content of ['Дай ссылку на официальный сайт Python','Пришли ссылки на источники','Can you give me a link to the documentation?']){const t=createTools({req:{user:{id:1},body:{messages:[{role:'user',content}]}},config:{},saveFile:()=>{}});assert(t.tools.some(t=>t.function.name==='web_search'),content)}
 const t=createTools({req:{user:{id:1},body:{messages:[{role:'user',content:'Explain a sorting algorithm'}]}},config:{},saveFile:()=>{}});assert(!t.tools.some(t=>t.function.name==='web_search'));
});

test('output token limits are reported, never finalized or attached as a complete code file',async()=>{
 const {EventEmitter}=await import('node:events');let persisted=0;
 const ai=new FreeAI({openrouterKey:'fixture',aiTotalMs:1000,aiAttemptMs:300,maxConcurrent:1,maxOutputTokens:128,maxAiAttempts:1,modelPreferences:[]},async()=>new Response('data: '+JSON.stringify({choices:[{delta:{content:'```python\npartial'}}]})+'\n\ndata: '+JSON.stringify({choices:[{delta:{},finish_reason:'length'}]})+'\n\n'));
 ai.expires=Date.now()+10000;ai.catalog=[{id:'fixture:free',context:10000}];const res=new EventEmitter();res.output='';res.set=()=>res;res.flushHeaders=()=>res.headersSent=true;res.write=t=>{res.output+=t;return true};res.end=t=>{res.output+=t||'';res.writableEnded=true};await ai.respond({user:{id:1},body:{}},res,[{role:'user',content:'Write code'}],{onAnswer:()=>{persisted++}});assert.match(res.output,/AI_OUTPUT_LIMIT/);assert(!res.output.includes('[DONE]'));assert.equal(persisted,0);assert.equal(ai.busy.size,0);
});

test('five failed free candidates reach the sixth free fallback without paid dispatch',async()=>{
 const {EventEmitter}=await import('node:events');const attempted=[];const ai=ready([],6);Object.assign(ai.config,{openrouterKey:'fixture',aiTotalMs:1500,aiAttemptMs:100,maxConcurrent:1,maxOutputTokens:128});
 ai.fetch=async(_url,opts)=>{const body=JSON.parse(opts.body);attempted.push(body.model);assert.equal(body.provider.max_price.prompt,0);assert.equal(body.provider.max_price.completion,0);return body.model==='openrouter/free'?new Response('data: {"choices":[{"delta":{"content":"Free fallback answer"},"finish_reason":"stop"}]}\n\n'):new Response('',{status:502})};
 const res=new EventEmitter();res.output='';res.set=()=>res;res.flushHeaders=()=>res.headersSent=true;res.write=t=>{res.output+=t;return true};res.end=t=>{res.output+=t||'';res.writableEnded=true};await ai.respond({user:{id:1},body:{}},res,[{role:'user',content:'Write a small Python function that sorts a list of integers.'}]);assert.equal(attempted.length,6);assert(attempted.every(isFreeId));assert.equal(attempted.at(-1),'openrouter/free');assert.match(res.output,/Free fallback answer/);assert.match(res.output,/DONE/);assert.equal(ai.busy.size,0);
});

test('an empty provider response falls back to the next model before any tool side effect',async()=>{
 const {EventEmitter}=await import('node:events');let requests=0;const ai=ready([],2);
 Object.assign(ai.config,{aiTotalMs:2500,aiAttemptMs:300,maxConcurrent:1,maxOutputTokens:128});
 ai.fetch=async()=>{requests++;if(requests===1)return new Response('',{status:502});return new Response('data: '+JSON.stringify({choices:[{delta:{content:'Complete answer from backup'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');};
 const res=new EventEmitter();res.output='';res.set=()=>res;res.flushHeaders=()=>res.headersSent=true;res.write=t=>{res.output+=t;return true};res.end=t=>{res.output+=t||'';res.writableEnded=true};
 await ai.respond({user:{id:1},body:{}},res,[{role:'user',content:'Explain a useful concept'}]);
 assert.equal(requests,2);assert.doesNotMatch(res.output,/event: reset/);assert.match(res.output,/Complete answer from backup/);assert.match(res.output,/data: \[DONE\]/);assert.equal(ai.busy.size,0);
});
test('daily shared quota is exposed separately from per-model availability and blocks repeated helper calls',async()=>{
 const ai=new FreeAI({openrouterKey:'fixture-key'},async()=>new Response(JSON.stringify({error:{message:'Free models per day limit exceeded'}}),{status:429,headers:{'retry-after':'3600'}}));
 await assert.rejects(ai.agentCompletion('fixture:free',[{role:'user',content:'Make a plan'}],AbortSignal.timeout(1000),'general'),error=>error.code==='AI_FREE_DAILY_LIMIT');
 const state=ai.sharedPoolStatus();assert.equal(state.state,'limited');assert.equal(state.reason,'AI_FREE_DAILY_LIMIT');assert(state.retryAfterSeconds>=3500);
 assert.equal(ai.providerReady('openrouter'),false);
});
test('a provider model 429 cools down that model without globally blocking sibling models',async()=>{
 const model='gemini-direct/gemini-3.8-flash';
 const ai=new FreeAI({geminiEnabled:true,geminiKey:'fixture-key',geminiAllowPaid:false},async()=>new Response(JSON.stringify({error:{message:'model overloaded'}}),{status:429}));
 await assert.rejects(ai.agentCompletion(model,[{role:'user',content:'Make a plan'}],AbortSignal.timeout(1000),'general'),error=>error.code==='AI_RATE_LIMIT');
 assert((ai.stats.get(model)?.until||0)>ai.now());assert.equal(ai.providerReady('gemini'),true);
});

test('explicit planning, presentation and coding requests receive their specialist tools without hidden prerequisites',()=>{
 const make=(content,mode)=>createTools({req:{user:{id:1},body:{locale:'ru',mode,messages:[{role:'user',content}]}},config:{},saveFile:()=>{}});
 const plan=make('Составь план подготовки к экзамену');assert(plan.tools.some(t=>t.function.name==='project_plan'));
 const slides=make('Сделай презентацию о космосе');assert(slides.tools.some(t=>t.function.name==='create_document'));assert(slides.tools.some(t=>t.function.name==='create_files'));
 const code=make('Продолжай разработку', 'coding');assert(code.tools.some(t=>t.function.name==='create_files'));assert(code.tools.some(t=>t.function.name==='check_code'));
});
