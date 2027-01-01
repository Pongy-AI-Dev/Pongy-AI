// Deterministic task routing. The live provider catalogue remains the source of truth
// for model availability, price and advertised capabilities.
export const TASK_TYPES = Object.freeze([
  'general', 'coding', 'terminal_agent', 'reasoning_math', 'research',
  'vision', 'video', 'files_documents', 'editing_translation',
  'presentation', 'fast_subtask'
]);

export const TASK_MODEL_ORDERS = Object.freeze({
  general: [
    'deepseek/deepseek-v4.1-flash-1214:free',
    'meta/muse-ember-1.1:free',
    'nvidia/nemotron-3.5-super-vl:free',
    'z-ai/glm-5.3:free',
    'nvidia/nemotron-3-ultra-550b-a55b:free',
    'google/gemma-4-26b-a4b-it:free'
  ],
  coding: [
    'deepseek/deepseek-v4.1-flash-1214:free',
    'recursive/flint-v1.1:free',
    'nvidia/nemotron-3-ultra-550b-a55b:free',
    'z-ai/glm-5.3:free',
    'meta/muse-ember-1.1:free',
    'google/gemma-4-26b-a4b-it:free'
  ],
  terminal_agent: [
    'deepseek/deepseek-v4.1-flash-1214:free',
    'meta/muse-ember-1.1:free',
    'nvidia/nemotron-3-ultra-550b-a55b:free',
    'recursive/flint-v1.1:free',
    'z-ai/glm-5.3:free',
    'google/gemma-4-26b-a4b-it:free'
  ],
  reasoning_math: [
    'deepseek/deepseek-v4.1-flash-1214:free',
    'nvidia/nemotron-3-ultra-550b-a55b:free',
    'z-ai/glm-5.3:free',
    'google/gemma-4-26b-a4b-it:free',
    'meta/muse-ember-1.1:free'
  ],
  research: [
    'nvidia/nemotron-3-ultra-550b-a55b:free',
    'deepseek/deepseek-v4.1-flash-1214:free',
    'z-ai/glm-5.3:free',
    'google/gemma-4-26b-a4b-it:free',
    'meta/muse-ember-1.1:free'
  ],
  vision: [
    'deepseek/deepseek-v4.1-flash-1214:free',
    'nvidia/nemotron-3.5-super-vl:free',
    'google/gemma-4-26b-a4b-it:free',
    'meta/muse-ember-1.1:free'
  ],
  video: [
    'deepseek/deepseek-v4.1-flash-1214:free',
    'nvidia/nemotron-3.5-super-vl:free',
    'google/gemma-4-26b-a4b-it:free',
    'meta/muse-ember-1.1:free'
  ],
  files_documents: [
    'nvidia/nemotron-3.5-super-vl:free',
    'google/gemma-4-26b-a4b-it:free',
    'meta/muse-ember-1.1:free',
    'deepseek/deepseek-v4.1-flash-1214:free',
    'nvidia/nemotron-3-ultra-550b-a55b:free'
  ],
  editing_translation: [
    'deepseek/deepseek-v4.1-flash-1214:free',
    'google/gemma-4-26b-a4b-it:free',
    'meta/muse-ember-1.1:free',
    'z-ai/glm-5.3:free'
  ],
  presentation: [
    'deepseek/deepseek-v4.1-flash-1214:free',
    'nvidia/nemotron-3-ultra-550b-a55b:free',
    'z-ai/glm-5.3:free',
    'google/gemma-4-26b-a4b-it:free',
    'meta/muse-ember-1.1:free'
  ],
  fast_subtask: [
    'meta/muse-ember-1.1:free',
    'google/gemma-4-26b-a4b-it:free',
    'deepseek/deepseek-v4.1-flash-1214:free',
    'z-ai/glm-5.3:free'
  ]
});

function userTurn(messages) {
  return Array.isArray(messages) ? [...messages].reverse().find(message => message?.role === 'user') : null;
}
function partsOf(message) {
  return Array.isArray(message?.content) ? message.content.filter(part => part && typeof part === 'object') : [];
}
function textOf(message) {
  if (typeof message?.content === 'string') return message.content.slice(0, 16000);
  return partsOf(message).filter(part => part.type === 'text').map(part => String(part.text || '')).join(' ').slice(0, 16000);
}
function hasVideoPart(parts) {
  return parts.some(part => /^video\//i.test(String(part.mime || part.mimeType || part.type || '')) ||
    ['video', 'video_url', 'input_video'].includes(part.type) ||
    /\.(?:mp4|mov|m4v|webm|mkv|avi)$/i.test(String(part.name || part.filename || part.url || '')));
}
function hasImagePart(parts) {
  return parts.some(part => part.type === 'image_url' || part.type === 'image' ||
    /^image\//i.test(String(part.mime || part.mimeType || '')) ||
    /\.(?:png|jpe?g|webp|gif|bmp|heic)$/i.test(String(part.name || part.filename || '')));
}
function hasDocumentPart(parts) {
  return parts.some(part => /\.(?:pdf|docx?|pptx?|xlsx?|csv|tsv|rtf|odt|ods|txt|md)$/i.test(String(part.name || part.filename || '')) ||
    /^(?:application\/pdf|application\/(?:vnd\..*(?:word|sheet|presentation))|text\/(?:csv|plain|markdown))/i.test(String(part.mime || part.mimeType || '')));
}

export function classifyTask(messages, { mode = 'chat' } = {}) {
  const message = userTurn(messages);
  const text = textOf(message);
  const parts = partsOf(message);
  if (hasVideoPart(parts) || /\b(?:analy[sz]e|summari[sz]e|review|describe|inspect)\b.{0,80}\b(?:video|clip|recording|footage)\b|(?:проанализируй|кратко перескажи|опиши|изучи|разбери).{0,80}(?:видео|ролик|запись)/iu.test(text)) return 'video';
  const imageSearchIntent = /\b(?:find|search for|look up)\b.{0,80}\b(?:image|photo|picture|photograph)\b|(?:\u043d\u0430\u0439\u0434\u0438|\u043f\u043e\u0438\u0449\u0438|\u043f\u043e\u0434\u0431\u0435\u0440\u0438).{0,80}(?:\u0444\u043e\u0442\u043e|\u0444\u043e\u0442\u043e\u0433\u0440\u0430\u0444|\u0438\u0437\u043e\u0431\u0440\u0430\u0436|\u043a\u0430\u0440\u0442\u0438\u043d)/iu.test(text);
  const imageAnalysisIntent = /\b(?:analy[sz]e|describe|inspect|read|identify|recognize|interpret|look at|what(?:'s| is) (?:shown|in))\b.{0,80}\b(?:image|photo|picture|screenshot|diagram|chart|scan)\b|(?:\u043f\u0440\u043e\u0430\u043d\u0430\u043b\u0438\u0437\u0438\u0440\u0443\u0439|\u043e\u043f\u0438\u0448\u0438|\u0438\u0437\u0443\u0447\u0438|\u043f\u0440\u043e\u0447\u0438\u0442\u0430\u0439|\u0440\u0430\u0441\u043f\u043e\u0437\u043d\u0430\u0439|\u043e\u043f\u0440\u0435\u0434\u0435\u043b\u0438|\u0447\u0442\u043e \u0438\u0437\u043e\u0431\u0440\u0430\u0436\u0435\u043d\u043e|\u0447\u0442\u043e \u0432\u0438\u0434\u043d\u043e|\u0447\u0442\u043e \u043d\u0430\u043f\u0438\u0441\u0430\u043d\u043e).{0,80}(?:\u0438\u0437\u043e\u0431\u0440\u0430\u0436|\u0444\u043e\u0442\u043e|\u043a\u0430\u0440\u0442\u0438\u043d|\u0441\u043a\u0440\u0438\u043d\u0448\u043e\u0442|\u0434\u0438\u0430\u0433\u0440\u0430\u043c|\u0433\u0440\u0430\u0444\u0438\u043a|\u0441\u043a\u0430\u043d)/iu.test(text);
  if (hasImagePart(parts) || imageAnalysisIntent) return 'vision';
  if (/\b(?:slides?|presentation|powerpoint|pptx|keynote|pitch deck)\b|презентац|слайд|питч-дек/iu.test(text)) return 'presentation';
  if (hasDocumentPart(parts) || /\b(?:pdf|docx?|xlsx?|spreadsheet|workbook|csv|document|attachment|file analysis)\b|\bфайл\b|документ|таблиц|электронн.{0,10}таблиц|вложен/iu.test(text)) return 'files_documents';
  if (/\b(?:terminal|shell|command line|computer use|browser automation|tool calls?|multi[- ]step agent)\b|терминал|командн.{0,8}строк|управлен.{0,12}компьютер|автоматизац.{0,16}браузер|цепочк.{0,12}инструмент|агентн.{0,12}задач/iu.test(text)) return 'terminal_agent';
  if (mode === 'coding' || /\b(?:debug|implement|refactor|programming|codebase|source code|write code|software architecture|bug fix|unit test|javascript|typescript|python|sql)\b|код|программ|кодовую базу|рефактор|отлад|исправ.{0,16}ошибк|архитектур.{0,12}ПО|юнит.?тест/iu.test(text)) return 'coding';
  if (/\b(?:equation|integral|proof|geometry|calculate|mathematics|math problem|logic puzzle|formal reasoning)\b|уравнен|интеграл|докаж|геометр|математ|вычисл|логическ.{0,12}задач/iu.test(text)) return 'reasoning_math';
  if (imageSearchIntent || /\b(?:research|investigate|sources?|fact.?check|compare providers|market analysis|deep dive|look up|find.{0,50}(?:wiki|documentation|web page|official site))\b|\u0438\u0441\u0441\u043b\u0435\u0434\u0443\u0439|\u043d\u0430\u0439\u0434\u0438 \u0438\u0441\u0442\u043e\u0447\u043d\u0438\u043a\u0438|\u043d\u0430\u0439\u0434\u0438.{0,80}(?:wiki|\u0432\u0438\u043a\u0438\u043f\u0435\u0434|\u0441\u0442\u0440\u0430\u043d\u0438\u0446|\u0438\u0441\u0442\u043e\u0447\u043d\u0438\u043a|\u0441\u0430\u0439\u0442)|\u043f\u0440\u043e\u0432\u0435\u0440\u044c \u0444\u0430\u043a\u0442\u044b|\u0441\u0440\u0430\u0432\u043d\u0438 \u043f\u0440\u043e\u0432\u0430\u0439\u0434\u0435\u0440|\u0433\u043b\u0443\u0431\u043e\u043a.{0,10}\u0430\u043d\u0430\u043b\u0438\u0437|\u0438\u0437\u0443\u0447\u0438/iu.test(text)) return 'research';
  if (/\b(?:rewrite|proofread|polish|edit|rephrase|translate|locali[sz]e|tone)\b|перепиш|отредакт|вычитай|улучши текст|перефраз|переведи|локализ/iu.test(text)) return 'editing_translation';
  if (mode === 'fast' || mode === 'subtask') return 'fast_subtask';
  return 'general';
}

export function taskModelOrder(taskType = 'general') {
  return (TASK_MODEL_ORDERS[TASK_TYPES.includes(taskType) ? taskType : 'general'] || TASK_MODEL_ORDERS.general).slice();
}
export function taskModelRank(modelId, taskType = 'general') {
  const index = taskModelOrder(taskType).indexOf(String(modelId || ''));
  return index < 0 ? 10000 : index;
}
export const TASK_REQUIREMENTS = Object.freeze({
  terminal_agent: Object.freeze({ tools: true, requireTools: true }),
  vision: Object.freeze({ vision: true }),
  video: Object.freeze({ vision: true }),
  files_documents: Object.freeze({ minContext: 32768 }),
  research: Object.freeze({ minContext: 32768 }),
  presentation: Object.freeze({ minContext: 16384 })
});
export function modelMeetsTaskRequirements(model, { vision = false, video = false, tools = false, requireTools = false, minContext = 0 } = {}) {
  if (!model || typeof model !== 'object') return false;
  if (vision && model.vision !== true) return false;
  if (video && model.video !== true) return false;
  if (requireTools && model.tools !== true) return false;
  if (tools && model.tools === false) return false;
  if (minContext > 0 && model.context > 0 && model.context < minContext) return false;
  return true;
}

export function allowGenericFreeFallback({ vision = false, video = false } = {}) {
  return vision !== true && video !== true;
}
