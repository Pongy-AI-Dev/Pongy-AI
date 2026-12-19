import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const server=fs.readFileSync('server.js','utf8');
const files=fs.readFileSync('lib/files.js','utf8');
const store=fs.readFileSync('lib/store.js','utf8');
const app=fs.readFileSync('public/app.js','utf8');

test('uploaded video records retain their original bytes and separate server-only vision frames',()=>{
 assert.match(files,/const data=image\|\|archive\|\|video\|\|originalFile\?buffer/);
 assert.match(files,/videoFrames,original:originalFile/);
 assert.match(files,/generatedBy:'server-ffmpeg'/);
 assert.match(files,/videoMediaReference\(file\)/);
 assert.match(files,/videoDuration:Number\(f\.videoFrames\?\.duration\)\|\|0/);
 assert.match(files,/videoSampleCount:Number\(f\.videoFrames\?\.sampleCount\)\|\|0/);
});

test('chat request adds the server-generated contact sheet to vision context while preserving the playable source attachment',()=>{
 assert.match(server,/videoMediaReference, from '\.\/lib\/files\.js'/);
 assert.equal((server.match(/else if\(f\.video\)/g)||[]).length,2,'both saved context and the current user message must support video');
 assert.equal((server.match(/f\.videoFrames\?\.base64==='string'/g)||[]).length,2);
 assert.match(server,/type:'image_url',image_url:\{url:'data:image\/jpeg;base64,'\+f\.videoFrames\.base64/);
 assert.match(server,/const stored=await getRecord\(req,'files',f\.id\)/);
});

test('CloudStore preserves bounded frame metadata beside the chunked original record',()=>{
 assert.match(store,/const metadata=kind==='chats'\?\{id,title,pinned,messages:\[\],updated_at:value\.updated_at\}:\{\.\.\.value,base64:''/);
 assert.match(store,/recordBytes<=16\*1024\*1024/);
});

test('browser uploads the original video and does not perform client-side frame extraction',()=>{
 const start=app.indexOf("$('fileInput').onchange=async function");
 const end=app.indexOf("\n\n$('smartBtn').onclick",start);
 assert.ok(start>=0&&end>start);
 const handler=app.slice(start,end);
 assert.match(handler,/ready\.push\(videos\[0\]\)/);
 assert.doesNotMatch(handler,/PongyVideo\.extract/);
 assert.match(handler,/video\?10:isImage\(f\)\|\|isAudio\(f\)\?25:2/);
});
