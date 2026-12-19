import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const app=fs.readFileSync('public/app.js','utf8');
const html=fs.readFileSync('public/index.html','utf8');

test('video uploads keep the original file instead of slicing it in the browser',()=>{
 const start=app.indexOf("$('fileInput').onchange=async function");
 const end=app.indexOf("\n\n$('smartBtn').onclick",start);
 assert.ok(start>=0&&end>start);
 const handler=app.slice(start,end);
 assert.match(handler,/ready\.push\(videos\[0\]\)/);
 assert.doesNotMatch(handler,/PongyVideo\.extract/);
 assert.doesNotMatch(handler,/sample\.frames/);
 assert.match(handler,/video\?10:isImage\(f\)\|\|isAudio\(f\)\?25:2/);
 assert.match(handler,/Оригинал видео сохранён и будет воспроизводиться в чате/);
});

test('the browser no longer loads the legacy Canvas frame slicing module',()=>{
 assert.doesNotMatch(html,/video-frames\.js/);
});

test('upload preview still renders the original video element with playback controls',()=>{
 assert.match(app,/document\.createElement\(file\.video\?'video':'img'\)/);
 assert.match(app,/if\(file\.video\)\{media\.controls=true;media\.playsInline=true\}/);
 assert.match(app,/openPreview\(name,'',file\.video\?'video'/);
});
