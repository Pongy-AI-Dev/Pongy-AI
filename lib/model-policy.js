import { taskModelOrder } from './task-routing.js';
// Curated ordering is a task-fit hint; every choice must still pass the live zero-price catalogue check.
export const DEEPSEEK_1214_FREE_MODEL = 'deepseek/deepseek-v4.1-flash-1214:free';
export const MAX_PUBLIC_MODEL_CATALOG = 512;
const BALANCED=[
 DEEPSEEK_1214_FREE_MODEL,
 'meta/muse-ember-1.1:free',
 'nvidia/nemotron-3.5-super-vl:free',
 'z-ai/glm-5.3:free',
 'nvidia/nemotron-3-ultra-550b-a55b:free',
 'google/gemma-4-31b-it:free',
 'google/gemma-4-26b-a4b-it:free',
 'nvidia/nemotron-3.5-lightning:free',
 'recursive/flint-v1.1:free',
 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
 'liquid/lfm-3-1.7b:free'
];
const CODING=[
 DEEPSEEK_1214_FREE_MODEL,
 'z-ai/glm-5.3:free',
 'recursive/flint-v1.1:free',
 'nvidia/nemotron-3-ultra-550b-a55b:free',
 'meta/muse-ember-1.1:free',
 'nvidia/nemotron-3.5-super-vl:free',
 'google/gemma-4-31b-it:free',
 'google/gemma-4-26b-a4b-it:free',
 'nvidia/nemotron-3.5-lightning:free'
];
const MATH=[
 DEEPSEEK_1214_FREE_MODEL,
 'nvidia/nemotron-3-ultra-550b-a55b:free',
 'z-ai/glm-5.3:free',
 'meta/muse-ember-1.1:free',
 'google/gemma-4-31b-it:free',
 'nvidia/nemotron-3.5-super-vl:free',
 'google/gemma-4-26b-a4b-it:free',
 'recursive/flint-v1.1:free'
];
const VISION=[
 DEEPSEEK_1214_FREE_MODEL,
 'nvidia/nemotron-3.5-super-vl:free',
 'google/gemma-4-31b-it:free',
 'meta/muse-ember-1.1:free',
 'google/gemma-4-26b-a4b-it:free',
 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free'
];
export const PAID_MODELS_ENABLED=false; // Plus checkout/entitlements are not active.
export function isFreeId(id){return typeof id==='string'&&(id.endsWith(':free')||id==='openrouter/free')}
export function zeroPriceModel(model){
 if(!isFreeId(model?.id)||/content-safety|moderation|guard(?:rail)?/i.test(model.id))return false;
 const prices=model.pricing;
 if(!prices||!['prompt','completion'].every(k=>prices[k]!==null&&prices[k]!==''&&Number(prices[k])===0))return false;
 // Fail closed on nonzero/unknown extra charges, including request, images and reasoning.
 return Object.values(prices).every(v=>(typeof v==='number'||typeof v==='string'&&v.trim()!=='')&&Number.isFinite(Number(v))&&Number(v)===0);
}
export function modelOrder(profile='general',vision=false,taskType='general'){
 const base=(vision?VISION:profile==='coding'?CODING:profile==='complex'?MATH:BALANCED);
 const inferred=vision?'vision':taskType!=='general'?taskType:profile==='coding'?'coding':profile==='complex'?'reasoning_math':'general';
 const task=taskModelOrder(inferred);
 return [...new Set([...task,...base])];
}
export function shouldUseMultiAgent(profile='general',text=''){
 if(profile==='guest')return false;
 const task=String(text||'').trim();
 const specialist=/\b(?:presentation|slides?|powerpoint|pptx|keynote|spreadsheet|workbook|xlsx|csv|pdf|docx|rewrite|proofread|polish|rephrase|research|sources?|look up|investigate|browse|compare)\b|\b(?:describe|inspect|view|analyze|analyse)\b.{0,70}\b(?:image|photo|picture|screenshot|video)\b|презентац|слайд|файл|документ|таблиц|перепиш|отредакт|исправь текст|улучши текст|исследуй|найди источники|сравни|изучи|проанализируй|(?:опиши|посмотри|рассмотри|изучи|проанализируй|объясни|определи|прочитай|расскажи|покажи|видишь|видно|изображено|что это).{0,90}(?:фото|фотограф|изображ|картин|скриншот|скрин|видео|кадр)|(?:фото|фотограф|изображ|картин|скриншот|скрин|видео|кадр).{0,50}(?:что видно|что написано|что изображено)/iu.test(task);
 if(specialist)return true;
 const majorCodeProject=/\b(?:programming language|compiler|interpreter|database engine|operating system|framework|runtime|game engine|distributed system|multi[- ]service|full[- ]stack application)\b|язык программирования|компилятор|интерпретатор|движок базы данных|операционн(?:ая|ую) систему|фреймворк|рантайм|игровой движок/iu.test(task);
 if(profile==='coding')return task.length>=420||majorCodeProject;
 if(profile!=='complex')return false;
 return task.length>=500||/\b(?:compare|research|analy[sz]e|evaluate|audit|architecture|comprehensive|detailed|proof|integral|geometry)\b|сравни|проанализируй|исследуй|оцени|аудит|архитектур|докаж|интеграл|геометр|подробн.{0,30}(?:исследован|анализ|план)/i.test(task);
}
export function requestProfile(messages,mode){
 const last=messages.filter(m=>m.role==='user').at(-1);const text=typeof last?.content==='string'?last.content:(last?.content||[]).filter(p=>p.type==='text').map(p=>p.text).join(' ');
 if(mode==='coding'||/\x60\x60\x60|\b(?:debug|implement|refactor|sql|javascript|python|typescript|code|coding)\b|код|программ|скрипт|отлад|(?:создай|сделай|разработай|собери).{0,80}(?:приложени|проект|сайт)|(?:build|create|develop).{0,60}(?:app|project|website)/i.test(text))return 'coding';
 return /\b(?:equation|integral|proof|geometry|calculate|math|compare|research|analy[sz]e|evaluate|audit|architecture)\b|уравнен|интеграл|докаж|геометр|математ|вычисл|реши\s+задач|сравни|проанализируй|исследуй|спроектируй|подробн.{0,30}(?:исследован|анализ|план)|(?:comprehensive|detailed).{0,30}(?:analysis|research|plan)/i.test(text)?'complex':'general';
}
