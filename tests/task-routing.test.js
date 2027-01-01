import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyTask, taskModelOrder, taskModelRank, modelMeetsTaskRequirements, allowGenericFreeFallback } from '../lib/task-routing.js';
import { geminiEnabled } from '../lib/text-provider.js';

test('task classifier separates coding, terminal, research and presentation tasks', () => {
  assert.equal(classifyTask([{ role:'user', content:'Refactor this TypeScript module and add unit tests' }]), 'coding');
  assert.equal(classifyTask([{ role:'user', content:'Run a terminal command and inspect its output' }]), 'terminal_agent');
  assert.equal(classifyTask([{ role:'user', content:'Research the official sources and compare the findings' }]), 'research');
  assert.equal(classifyTask([{ role:'user', content:'Find a photo of a cat and the Wiki page, then create a ZIP' }]), 'research');
  assert.equal(classifyTask([{ role:'user', content:'Describe this photo of a cat' }]), 'vision');
  assert.equal(classifyTask([{ role:'user', content:'\u041d\u0430\u0439\u0434\u0438 \u0444\u043e\u0442\u043e\u0433\u0440\u0430\u0444\u0438\u044e \u043a\u043e\u0442\u0430 \u0438 \u0441\u0442\u0440\u0430\u043d\u0438\u0446\u0443 Wiki, \u0441\u043e\u0437\u0434\u0430\u0439 ZIP' }]), 'research');
  assert.equal(classifyTask([{ role:'user', content:'\u041e\u043f\u0438\u0448\u0438 \u044d\u0442\u0443 \u0444\u043e\u0442\u043e\u0433\u0440\u0430\u0444\u0438\u044e \u043a\u043e\u0448\u043a\u0438' }]), 'vision');
  assert.equal(classifyTask([{ role:'user', content:'Create a PowerPoint presentation with six slides' }]), 'presentation');
});

test('task classifier uses attachment metadata for video, images and documents', () => {
  assert.equal(classifyTask([{ role:'user', content:[{ type:'text', text:'Summarize this' },{ type:'file', mime:'video/mp4', name:'clip.mp4' }] }]), 'video');
  assert.equal(classifyTask([{ role:'user', content:[{ type:'image_url', image_url:{ url:'https://example.test/image.png' } }] }]), 'vision');
  assert.equal(classifyTask([{ role:'user', content:[{ type:'file', mime:'application/pdf', name:'report.pdf' }] }]), 'files_documents');
});

test('task chains are explicit and deterministic', () => {
  assert.equal(taskModelOrder('general')[0], 'deepseek/deepseek-v4.1-flash-1214:free');
  assert.equal(taskModelOrder('coding')[0], 'deepseek/deepseek-v4.1-flash-1214:free');
  assert.equal(taskModelRank('recursive/flint-v1.1:free', 'coding') < taskModelRank('z-ai/glm-5.3:free', 'coding'), true);
  assert.notDeepEqual(taskModelOrder('vision'), taskModelOrder('research'));
});

test('capability checks exclude unsupported image models and explicitly unsupported tools', () => {
  assert.equal(modelMeetsTaskRequirements({ vision:false, tools:true, context:32000 }, { vision:true, tools:true }), false);
  assert.equal(modelMeetsTaskRequirements({ vision:true, tools:false, context:32000 }, { vision:true, tools:true }), false);
  assert.equal(modelMeetsTaskRequirements({ vision:true, tools:null, context:32000 }, { tools:true }), true);
  assert.equal(modelMeetsTaskRequirements({ vision:true, tools:false, context:32000 }, { tools:true }), false);
  assert.equal(modelMeetsTaskRequirements({ vision:true, tools:null, context:32000 }, { tools:true, requireTools:true }), false);
  assert.equal(modelMeetsTaskRequirements({ vision:true, video:false, tools:true, context:64000 }, { vision:true }), true, 'video contact sheets use vision-capable models');
  assert.equal(modelMeetsTaskRequirements({ vision:true, tools:true, context:64000 }, { vision:true, tools:true, minContext:32000 }), true);
});

test('Gemini stays disabled in every environment until the global compliance gate is approved', () => {
  assert.equal(geminiEnabled({ production:true, geminiEnabled:true, geminiKey:'fixture' }), false);
  assert.equal(geminiEnabled({ production:false, geminiEnabled:true, geminiKey:'fixture' }), false);
  assert.equal(geminiEnabled({ production:true, geminiComplianceApproved:true, geminiEnabled:true, geminiKey:'fixture' }), true);
  assert.equal(geminiEnabled({ production:false, geminiComplianceApproved:true, geminiEnabled:true, geminiKey:'fixture' }), true);
  assert.equal(geminiEnabled({ production:true, geminiComplianceApproved:true, geminiEnabled:false, geminiKey:'fixture' }), false);
});

test('generic text-only free fallback is excluded from image and video requests', () => {
  assert.equal(allowGenericFreeFallback(), true);
  assert.equal(allowGenericFreeFallback({ vision: true }), false);
  assert.equal(allowGenericFreeFallback({ video: true }), false);
});
