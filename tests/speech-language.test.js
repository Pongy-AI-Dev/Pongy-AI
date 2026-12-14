import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const context={window:{},String,Set,Math};
vm.runInNewContext(fs.readFileSync(new URL('../public/speech-language.js',import.meta.url),'utf8'),context);
const locale=context.window.PongySpeechLocale;
test('speech language follows Cyrillic response rather than interface language',()=>{
 assert.equal(locale.detect('Здравствуйте! Давайте обсудим вашу задачу.','en'),'ru');
 assert.equal(locale.detect('Привіт! Як справи?','en'),'uk');
 assert.equal(locale.detect('Сәлем! Бұл маңызды сұрақ.','ru'),'kk');
});
test('speech language detects major scripts without relying on interface locale',()=>{
 assert.equal(locale.detect('こんにちは。今日はいい天気ですね。','ru'),'ja');
 assert.equal(locale.detect('你好，欢迎使用。','en'),'zh');
 assert.equal(locale.detect('안녕하세요. 반갑습니다.','ru'),'ko');
 assert.equal(locale.detect('مرحبا، كيف حالك اليوم؟','en'),'ar');
 assert.equal(locale.detect('שלום, מה שלומך היום?','en'),'he');
 assert.equal(locale.detect('สวัสดี วันนี้อากาศดี','en'),'th');
 assert.equal(locale.detect('नमस्ते, आप कैसे हैं?','en'),'hi');
 assert.equal(locale.detect('Γεια σας, τι κάνετε;','en'),'el');
});
test('Latin-language replies choose matching speech voices, not the UI default',()=>{
 assert.equal(locale.detect('Hola, ¿cómo estás? Esta es una respuesta para ti.','ru'),'es');
 assert.equal(locale.detect('Bonjour, je suis heureux de vous aider avec cette question.','en'),'fr');
 assert.equal(locale.detect('Guten Tag, ich helfe Ihnen gerne mit dieser Aufgabe.','ru'),'de');
 assert.equal(locale.detect('Ciao, posso aiutarti con questa domanda.','en'),'it');
 assert.equal(locale.detect('Olá, posso ajudar você com esta tarefa.','en'),'pt');
});
test('short ambiguous text falls back to the selected interface locale and locale tags are valid',()=>{
 assert.equal(locale.detect('OK','ru'),'ru');
 assert.equal(locale.detect('OK','de-DE'),'de');
 assert.equal(locale.detect('short phrase','en-GB'),'en');
 assert.equal(locale.tag('es'),'es-ES');
 assert.equal(locale.tag('ru'),'ru-RU');
 assert.equal(locale.tag('unknown'),'en-US');
});
test('voice preference storage is keyed by the detected language',()=>{
 const choice=fs.readFileSync(new URL('../public/voice-choice.js',import.meta.url),'utf8');
 assert.match(choice,/key=locale=> 'pongy_tts_voice:'\+code\(locale\|\|ctx\.lang\(\)\)/);
 assert.match(choice,/function saved\(locale\)/);
 assert.match(choice,/function choose\(voices,locale\).*saved\(locale\)/);
 const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 assert.match(app,/PongySpeechLocale\?\.detect\(text,settings\.lang\)/);
 assert.match(app,/PongySpeechLocale\?\.tag\(locale\)/);
});
