
import test from 'node:test';
import {shouldUseMultiAgent} from '../lib/model-policy.js';
import {selectAgentRole} from '../lib/agent-orchestrator.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const app=fs.readFileSync(path.join(root,'public/app.js'),'utf8');
const html=fs.readFileSync(path.join(root,'public/index.html'),'utf8');
const ai=fs.readFileSync(path.join(root,'lib/ai.js'),'utf8');
const policy=fs.readFileSync(path.join(root,'lib/model-policy.js'),'utf8');
const orchestrator=fs.readFileSync(path.join(root,'lib/agent-orchestrator.js'),'utf8');
const activity=fs.readFileSync(path.join(root,'public/activity.js'),'utf8');
const history=fs.readFileSync(path.join(root,'public/local-history.js'),'utf8');
test('manual multi-agent control is removed and complex or coding tasks are routed automatically',()=>{
 assert.doesNotMatch(html,/id="multiAgentBtn"/);
 assert.doesNotMatch(app,/multiAgentBtn|state\.multiAgent/);
 assert.match(ai,/multiAgentRequested=shouldUseMultiAgent\(profile,lastUserText\)/);assert.match(ai,/selectedExtensions=\(Array\.isArray\(req\.selectedExtensions\)\?req\.selectedExtensions:\[\]\)/);assert.match(ai,/context:\{profile,mode:req\.body\?\.mode\|\|'chat',selectedExtensions,messages:agentContext\}/);
 assert.equal(shouldUseMultiAgent('complex','Россия, математика 5 класс номер 345'),false);
 assert.equal(shouldUseMultiAgent('complex','Подробно исследуй и сравни несколько архитектурных решений с проверкой рисков и ограничений.'),true);
 assert.equal(shouldUseMultiAgent('coding','Write a small function'),false);
 assert.equal(shouldUseMultiAgent('coding','Create a programming language with a lexer, parser, bytecode compiler and runtime.'),true);
 assert.equal(shouldUseMultiAgent('guest','Write a complex Python project'),false);assert.equal(shouldUseMultiAgent('general','Create a PowerPoint presentation'),true);assert.equal(shouldUseMultiAgent('general','Rewrite this paragraph'),true);assert.equal(shouldUseMultiAgent('general','Translate good morning into Russian'),false);assert.equal(shouldUseMultiAgent('general','Переведи good morning на русский.'),false);assert.equal(shouldUseMultiAgent('general','Describe something'),false);assert.equal(shouldUseMultiAgent('general','Describe what is visible in this screenshot'),true);assert.equal(shouldUseMultiAgent('general','Проанализируй прикреплённое изображение'),true);assert.equal(shouldUseMultiAgent('general','Что видно на картинке?'),true);assert.equal(shouldUseMultiAgent('general','Посмотри эту фотографию'),true);assert.equal(shouldUseMultiAgent('general','Что изображено на этом скрине?'),true);assert.equal(shouldUseMultiAgent('general','Расскажи короткую историю'),false);assert.equal(selectAgentRole({profile:'general',messages:[{role:'user',content:'Create slides about Mars'}]}),'presentation');
 assert.match(policy,/return 'coding'/);
 assert.match(policy,/'complex':'general'/); assert.match(app,/retryCodes=\['','AI_UNAVAILABLE','AI_OUTPUT_LIMIT','AI_TIMEOUT'/);
 assert.match(app,/retryMsg\(c\.messages\.length-1\);return;/);
 assert.match(policy,/majorCodeProject/);

});
test('automatic planner and reviewer handoff is bounded and has a normal-route fallback',()=>{
 assert.match(ai,/AbortSignal\.timeout\(Math\.min\(this\.config\.aiAttemptMs,15000\)\)/);
 assert.match(orchestrator,/timeoutMs=20000/);
 assert.match(ai,/agent_fallback/);
 assert.match(ai,/Pongy specialist handoff/);assert.match(orchestrator,/export function selectAgentRole/);
 assert.match(orchestrator,/slice\(1,3\)/);
 assert.doesNotMatch(orchestrator,/const planner = candidates\[1\]/);
});
test('completed drafts are independently reviewed before artifact packaging',()=>{
 const reviewer=ai.indexOf('reviewAndRepairAnswer({models,workerModel:model');
 const packaging=ai.indexOf('onAnswer(finalDraft');
 assert.ok(reviewer>=0,'completed-answer reviewer is wired into the AI response flow');
 assert.ok(packaging>reviewer,'review and repair happen before onAnswer packages artifacts');
 assert.ok(ai.includes("quality?.revised&&typeof quality.answer==='string'"));
 assert.match(ai,/write\('replace',\{text:finalDraft\}\)/);
 assert.match(orchestrator,/agent_review_result/);
});
test('activity timeline distinguishes final review, worker repair and unresolved verification',()=>{
 assert.match(activity,/entry\.type==='agent_repair_start'/);
 assert.match(activity,/entry\.type==='agent_repair_done'/);
 assert.match(activity,/entry\.type==='agent_review_result'/);
 assert.match(activity,/entry.reason==='no_alternate_route'/);
 assert.match(activity,/entry.reason==='routes_timed_out'/);
 assert.match(activity,/failure==='rate_limited'/);
 assert.match(activity,/Проверяю готовый ответ/);
 assert.match(activity,/Исправление по замечаниям рецензента/);
 assert.match(app,/agent_repair_start/);
 assert.match(history,/agent_review_result/);
 assert.match(history,/result_reviewer','worker/);assert.match(history,/scout','programmer','files','presentation','editor','viewer/);
});

test('thinking timeline uses Pongy work labels and never renders raw helper/model IDs',()=>{
 assert.match(activity,/Планирую ход работы/);
 assert.match(activity,/Подбираю техническое решение/);
 assert.match(activity,/Проверяю готовый ответ/);
 assert.doesNotMatch(activity,/Агент-планировщик|Агент-программист|Независимый агент-рецензент|Запрос модели/);
 assert.match(activity,/configSummary\(entry.agent,ru\)/);
});
