import {userCompletion} from './user-api-request.js';
// Fixed official endpoints only. No key or prompt is placed in an URL.
export const DEEPSEEK_PREFIX='deepseek-direct/';
export const GEMINI_PREFIX='gemini-direct/';
export const PLASMON_PREFIX='plasmon-direct/';
// Google AI Studio lists Gemini 4 Hydrogen input/output/caching as free on Free Tier.
// Paid grounding/tools remain separately billable and must not be enabled implicitly.
export const GEMINI_FREE_MODELS=new Set(['gemini-4-hydrogen','gemini-3.8-flash','gemini-3.5-flash-lite']);
export function deepseekEnabled(config){return config.deepseekEnabled===true&&config.deepseekAllowPaid===true&&!!config.deepseekKey;}
export function geminiEnabled(config){return config.geminiEnabled===true&&!!config.geminiKey&&(config.production!==true||config.geminiComplianceApproved===true);}
export function geminiModelAllowed(config,model){return /^gemini-[a-z0-9._-]{1,70}$/.test(model||'')&&(config.geminiAllowPaid===true||GEMINI_FREE_MODELS.has(model));}
export function aiConfigured(config){return !!config.openrouterKey||deepseekEnabled(config)||geminiEnabled(config)&&[config.geminiModel||'gemini-3.8-flash',config.geminiFastModel||'gemini-3.5-flash-lite'].some(m=>geminiModelAllowed(config,m));}
export function deepseekVision(model){return ['deepseek-flash','deepseek-v4-flash','deepseek-v4-flash-vision-exp'].includes(model);}
export function textProvider(model){return model.startsWith(PLASMON_PREFIX)?'plasmon':model.startsWith(GEMINI_PREFIX)?'gemini':model.startsWith(DEEPSEEK_PREFIX)?'deepseek':'openrouter';}
export function directCandidates(config,{vision=false,profile='general',minContext=0,tier='standard'}={}){
 const main=config.geminiModel||'gemini-4-hydrogen',fast=config.geminiFastModel||'gemini-3.8-flash';
 const google=geminiEnabled(config)?[main,fast].filter(m=>geminiModelAllowed(config,m)).map(m=>GEMINI_PREFIX+m):[];
 const deepseek=deepseekEnabled(config)&&(!vision||deepseekVision(config.deepseekModel||'deepseek-flash'))?[DEEPSEEK_PREFIX+(config.deepseekModel||'deepseek-flash')]:[];
 const ordered=tier==='low'?[...(google.length>1?google.slice(1,2):google.slice(0,1)),...deepseek]:tier==='flash'?[...google.slice(1),...google.slice(0,1),...deepseek]:['extra','reasoning','coding'].includes(tier)?[...deepseek,...google]:[...(profile==='coding'?deepseek:[]),...google,...(profile==='coding'?[]:deepseek)];return [...new Set([...ordered,...(config.openrouterKey?['openrouter/free']:[])])];
}
export function outputBudget(config,profile){return profile==='coding'?(config.codingOutputTokens||config.maxOutputTokens):config.maxOutputTokens;}
export function completionRequest(config,model,messages,tools=[],{profile='general',maxTokens=0,voiceMode=false,reasoningLevel=null,reasoningAvailable=false}={}){
 if(config.userApi)return userCompletion(config,messages,tools,profile,{voiceMode,reasoningLevel});
 const provider=textProvider(model),direct=provider!=='openrouter',google=provider==='gemini',plasmon=provider==='plasmon';
 const name=google?model.slice(GEMINI_PREFIX.length):provider==='deepseek'?model.slice(DEEPSEEK_PREFIX.length):plasmon?model.slice(PLASMON_PREFIX.length):model;
 if(provider==='deepseek'&&!deepseekEnabled(config))throw Error('Direct DeepSeek requires explicit operator billing permission');
 if(plasmon&&(!config.plasmonApiKey||!config.plasmonBaseUrl||!config.plasmonModel))throw Error('Pongy 2.2 Plasmon is not configured for developer access');
 if(plasmon&&name!==config.plasmonModel)throw Error('Pongy 2.2 Plasmon model mapping is unavailable');
 if(google&&(!geminiEnabled(config)||!geminiModelAllowed(config,name)))throw Error('Gemini model is not enabled by the server policy');
 const budget=outputBudget(config,profile),bounded=maxTokens>0?Math.min(budget,Math.max(512,Math.round(maxTokens))):budget;
 const body={model:name,stream:true,messages,max_tokens:voiceMode?Math.min(1200,bounded):bounded,...(tools.length?{tools,tool_choice:'auto'}:{})};
 // Gemini OpenAI compatibility accepts none/low/medium/high; "minimal" is not a valid value.
 const imageInput=messages.some(m=>Array.isArray(m.content)&&m.content.some(p=>p.type==='image_url')),normalizedEffort=({middle:'medium',extra:'max',persistent:'ultra'})[reasoningLevel]||reasoningLevel,googleEffort=({off:'none',low:'low',medium:'medium',high:'high',extra_high:'high',ultra:'high',max:'high'})[normalizedEffort]||(profile==='general'&&!imageInput?'none':'medium'),routerEffort=({low:'low',medium:'medium',high:'high',extra_high:'high',ultra:'high',max:'high',persistent:'high'})[normalizedEffort]||'medium';
 if(google)body.reasoning_effort=voiceMode?'none':googleEffort;
 else if(provider==='deepseek'){body.temperature=0.25;body.thinking={type:!voiceMode&&['high','extra_high','ultra','max','persistent'].includes(normalizedEffort)?'enabled':'disabled'};}
 else if(provider==='openrouter'){body.temperature=0.25;body.provider={max_price:{prompt:0,completion:0}};if(voiceMode||normalizedEffort==='off')body.reasoning={enabled:false,exclude:true};else if(reasoningAvailable)body.reasoning={effort:routerEffort};}
 else if(plasmon){
  // GPT-6.3 Astra requires reasoning to stay enabled; sampling parameters such as temperature are omitted.
  const plasmonEffort=({off:'low',none:'low',minimal:'low',low:'low',medium:'medium',high:'high',extra_high:'xhigh',max:'xhigh',ultra:'xhigh'})[normalizedEffort]||'medium';
  body.reasoning_effort=voiceMode?'low':plasmonEffort;
 }
 else body.temperature=0.25;
 const key=google?config.geminiKey:provider==='deepseek'?config.deepseekKey:plasmon?config.plasmonApiKey:config.openrouterKey;
 const endpoint=google?'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions':provider==='deepseek'?'https://api.deepseek.com/chat/completions':plasmon?config.plasmonBaseUrl+'/chat/completions':'https://openrouter.ai/api/v1/chat/completions';
 return {url:endpoint,options:{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key,...(provider==='openrouter'?{'HTTP-Referer':config.frontendUrl,'X-Title':'Pongy AI'}:{})},body:JSON.stringify(body)}};
}
