import {userCompletion} from './user-api-request.js';
// Fixed official endpoints only. No key or prompt is placed in an URL.
export const DEEPSEEK_PREFIX='deepseek-direct/';
export const GEMINI_PREFIX='gemini-direct/';
export const PLASMON_PREFIX='plasmon-direct/';
export const CLOUDFLARE_AI_PREFIX='cloudflare-ai/';
export const CLOUDFLARE_AI_MODELS=Object.freeze({
  glm:'@cf/zai-org/glm-4.7-flash',
  gemma:'@cf/google/gemma-4-26b-a4b-it'
});
export const CLOUDFLARE_AI_CAPABILITIES=Object.freeze({
  [CLOUDFLARE_AI_MODELS.glm]:Object.freeze({vision:false,video:false,tools:true,context:131072}),
  [CLOUDFLARE_AI_MODELS.gemma]:Object.freeze({vision:true,video:false,tools:true,context:262144})
});
// Google AI Studio lists Gemini 4 Hydrogen input/output/caching as free on Free Tier.
// Paid grounding/tools remain separately billable and must not be enabled implicitly.
export const GEMINI_FREE_MODELS=new Set(['gemini-4-hydrogen','gemini-3.8-flash','gemini-3.5-flash-lite']);
export function deepseekEnabled(config){return config.deepseekEnabled===true&&config.deepseekAllowPaid===true&&!!config.deepseekKey;}
export function geminiEnabled(config){return config.geminiEnabled===true&&!!config.geminiKey&&config.geminiComplianceApproved===true;}
export function geminiModelAllowed(config,model){return /^gemini-[a-z0-9._-]{1,70}$/.test(model||'')&&(config.geminiAllowPaid===true||GEMINI_FREE_MODELS.has(model));}
export function cloudflareTextEnabled(config){return config.cloudflareTextEnabled===true&&!!config.cloudflareToken&&/^[a-f0-9]{32}$/i.test(config.cloudflareAccountId||'')&&Number(config.cloudflareTextDailyNeuronBudget)>0&&typeof config.cloudflareBudget?.reserveNeurons==='function';}
export function cloudflareTextCandidates(config,{vision=false,video=false,tools=false,minContext=0}={}){
 // Pongy converts videos into timestamped image contact sheets before model routing.
 if(!cloudflareTextEnabled(config))return [];
 return [CLOUDFLARE_AI_MODELS.glm,CLOUDFLARE_AI_MODELS.gemma]
  .filter(id=>{const caps=CLOUDFLARE_AI_CAPABILITIES[id];return (!vision||caps.vision)&&(!tools||caps.tools)&&(!minContext||caps.context>=minContext);})
  .map(id=>CLOUDFLARE_AI_PREFIX+id);
}
export function aiConfigured(config){return !!config.openrouterKey||deepseekEnabled(config)||geminiEnabled(config)&&[config.geminiModel||'gemini-3.8-flash',config.geminiFastModel||'gemini-3.5-flash-lite'].some(m=>geminiModelAllowed(config,m))||cloudflareTextEnabled(config);}
export function deepseekVision(model){return ['deepseek-flash','deepseek-v4-flash','deepseek-v4-flash-vision-exp'].includes(model);}
export function textProvider(model){return model.startsWith(PLASMON_PREFIX)?'plasmon':model.startsWith(GEMINI_PREFIX)?'gemini':model.startsWith(DEEPSEEK_PREFIX)?'deepseek':model.startsWith(CLOUDFLARE_AI_PREFIX)?'cloudflare':'openrouter';}
export function directCandidates(config,{vision=false,video=false,tools=false,profile='general',minContext=0,tier='standard'}={}){
 const main=config.geminiModel||'gemini-4-hydrogen',fast=config.geminiFastModel||'gemini-3.8-flash';
 const google=geminiEnabled(config)?[main,fast].filter(m=>geminiModelAllowed(config,m)).map(m=>GEMINI_PREFIX+m):[];
 const deepseek=deepseekEnabled(config)&&(!vision||deepseekVision(config.deepseekModel||'deepseek-flash'))?[DEEPSEEK_PREFIX+(config.deepseekModel||'deepseek-flash')]:[];
 const ordered=tier==='low'?[...(google.length>1?google.slice(1,2):google.slice(0,1)),...deepseek]:tier==='flash'?[...google.slice(1),...google.slice(0,1),...deepseek]:['extra','reasoning','coding'].includes(tier)?[...deepseek,...google]:[...(profile==='coding'?deepseek:[]),...google,...(profile==='coding'?[]:deepseek)];return [...new Set([...ordered,...(config.openrouterKey?['openrouter/free']:[]),...cloudflareTextCandidates(config,{vision,video,tools,minContext})])];
}
export function outputBudget(config,profile){return profile==='coding'?(config.codingOutputTokens||config.maxOutputTokens):config.maxOutputTokens;}
export function completionRequest(config,model,messages,tools=[],{profile='general',maxTokens=0,voiceMode=false,reasoningLevel=null,reasoningAvailable=false}={}){
 if(config.userApi)return userCompletion(config,messages,tools,profile,{voiceMode,reasoningLevel});
 const provider=textProvider(model),direct=provider!=='openrouter',google=provider==='gemini',plasmon=provider==='plasmon',cloudflare=provider==='cloudflare';
 const name=google?model.slice(GEMINI_PREFIX.length):provider==='deepseek'?model.slice(DEEPSEEK_PREFIX.length):plasmon?model.slice(PLASMON_PREFIX.length):cloudflare?model.slice(CLOUDFLARE_AI_PREFIX.length):model;
 if(provider==='deepseek'&&!deepseekEnabled(config))throw Error('Direct DeepSeek requires explicit operator billing permission');
 if(plasmon&&(!config.plasmonApiKey||!config.plasmonBaseUrl||!config.plasmonModel))throw Error('Pongy 2.2 Plasmon is not configured for developer access');
 if(plasmon&&name!==config.plasmonModel)throw Error('Pongy 2.2 Plasmon model mapping is unavailable');
 if(google&&(!geminiEnabled(config)||!geminiModelAllowed(config,name)))throw Error('Gemini model is not enabled by the server policy');
 if(cloudflare&&(!cloudflareTextEnabled(config)||![CLOUDFLARE_AI_MODELS.glm,CLOUDFLARE_AI_MODELS.gemma].includes(name)))throw Error('Cloudflare Workers AI model is not enabled by the server policy');
 const budget=outputBudget(config,profile),bounded=maxTokens>0?Math.min(budget,Math.max(512,Math.round(maxTokens))):budget;
 const body={model:name,stream:true,messages,max_tokens:voiceMode?Math.min(1200,bounded):bounded,...(tools.length?{tools,tool_choice:'auto'}:{})};
 if(cloudflare){
  const rates=name===CLOUDFLARE_AI_MODELS.glm?{input:5500,output:36400}:{input:9091,output:27273};
  const inputTokens=messages.reduce((total,message)=>{
   if(typeof message?.content==='string')return total+Math.ceil(message.content.length/2);
   if(!Array.isArray(message?.content))return total;
   return total+message.content.reduce((sum,part)=>sum+(typeof part?.text==='string'?Math.ceil(part.text.length/2):0),0);
  },0);
  const imageInputTokens=messages.reduce((total,message)=>total+(Array.isArray(message?.content)?message.content.reduce((sum,part)=>{if(part?.type!=='image_url')return sum;const value=typeof part.image_url==='string'?part.image_url:part.image_url?.url;return sum+(typeof value==='string'&&value.startsWith('data:')?Math.min(32768,Math.ceil(value.length/150)):8192);},0):0),0);
  const estimate=Math.ceil((((inputTokens+imageInputTokens)*rates.input)+(Math.max(0,Number(body.max_tokens)||0)*rates.output))/1000000*1.25);
  if(!Number.isSafeInteger(estimate)||estimate<1||!config.cloudflareBudget.reserveNeurons('text',estimate)){
   const error=new Error('Cloudflare Workers AI daily Neurons budget is unavailable or exhausted');error.code='CLOUDFLARE_NEURON_BUDGET_EXHAUSTED';throw error;
  }
 }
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
 const key=google?config.geminiKey:provider==='deepseek'?config.deepseekKey:plasmon?config.plasmonApiKey:cloudflare?config.cloudflareToken:config.openrouterKey;
 const endpoint=google?'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions':provider==='deepseek'?'https://api.deepseek.com/chat/completions':plasmon?config.plasmonBaseUrl+'/chat/completions':cloudflare?'https://api.cloudflare.com/client/v4/accounts/'+config.cloudflareAccountId+'/ai/v1/chat/completions':'https://openrouter.ai/api/v1/chat/completions';
 return {url:endpoint,options:{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key,...(provider==='openrouter'?{'HTTP-Referer':config.frontendUrl,'X-Title':'Pongy AI'}:{})},body:JSON.stringify(body)}};
}
