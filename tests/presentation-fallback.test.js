import test from 'node:test';
import assert from 'node:assert/strict';
import {presentationFallbackDetails} from '../lib/presentation-fallback.js';
test('explicit presentation requests produce a localized, topic-specific editable outline',()=>{
 const ru=presentationFallbackDetails('Сделай презентацию на тему космоса','ru');
 assert.equal(ru.subject,'космоса');
 assert.match(ru.title,/Шаблон презентации/);
 assert.equal(ru.sections.length,6);
 assert.ok(ru.sections.every(section=>section.text.includes('провер')||section.text.includes('проверенн')));
 const en=presentationFallbackDetails('Create a PowerPoint presentation about Mars','en');
 assert.equal(en.subject,'Mars');
 assert.match(en.title,/Presentation template/);
 assert.equal(en.sections.length,6);
 assert.ok(en.sections.every(section=>/verified|verifiable|source/i.test(section.text)));
});
test('non-presentation questions are not eligible for PPTX fallback',()=>{
 for(const prompt of ['Расскажи о Марсе','Write a poem about space','Can you explain PowerPoint?',''])assert.equal(presentationFallbackDetails(prompt,'ru'),null);
});
test('fallback subject is bounded and file-system unsafe characters are removed',()=>{
 const value=presentationFallbackDetails('Создай презентацию про <Марс> / ? такой','ru');
 assert.ok(value.subject.length<=90);
 assert.doesNotMatch(value.subject,/[<>\\/:*?"|]/);
});
