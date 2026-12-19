import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {extractFile} from '../lib/files.js';

const ftyp=brand=>Buffer.concat([Buffer.alloc(4),Buffer.from('ftyp'+brand),Buffer.alloc(8)]);
const ebml=Buffer.from([0x1a,0x45,0xdf,0xa3,0x87,0x42,0x82,0x84,0x77,0x65,0x62,0x6d]);
const avi=()=>{const b=Buffer.alloc(16);b.write('RIFF',0,'ascii');b.write('AVI ',8,'ascii');return b;};
const fixtures={
  mp4:ftyp('isom'),m4v:ftyp('M4V '),mov:ftyp('qt  '),'3gp':ftyp('3gp4'),
  webm:ebml,mkv:ebml,avi:avi(),ogv:Buffer.from('OggS\x00\x02fixture'),
  mpeg:Buffer.from([0,0,1,0xba,0,0,0,0])
};
const videoAnalyzer=async()=>({mime:'image/jpeg',base64:Buffer.from([0xff,0xd8,0xff,0xd9]).toString('base64'),duration:2,sampleCount:20,timestamps:Array.from({length:20},(_,i)=>i/10),generatedBy:'server-ffmpeg'});

test('common video containers including QuickTime MOV are safely recognized as video attachments',async()=>{
  for(const [ext,buffer] of Object.entries(fixtures)){
    const file=await extractFile({originalname:'clip.'+ext,buffer},{videoAnalyzer});
    assert.equal(file.video,true,ext+' was not marked as video');
    assert.equal(file.analysisKind,'video',ext+' did not use the video analysis path');
    assert.equal(file.mime,({mp4:'video/mp4',m4v:'video/x-m4v',mov:'video/quicktime','3gp':'video/3gpp',webm:'video/webm',mkv:'video/x-matroska',avi:'video/x-msvideo',ogv:'video/ogg',mpeg:'video/mpeg'})[ext]);
    assert.equal(file.analysisComplete,false);
    assert.equal(file.base64,buffer.toString('base64'),'the playable source video must remain byte-identical');
    assert.equal(file.videoFrames.sampleCount,20,'server-generated samples must be stored as analysis metadata');
    assert.match(file.analysisNote,/server/i);
  }
});

test('video extension alone cannot bypass the actual container signature check',async()=>{
  await assert.rejects(()=>extractFile({originalname:'fake.mov',buffer:Buffer.from('not a video')}),/Некорректный видеофайл/);
});

test('file upload UI recognizes MOV and common audio containers; video audio is captured through the browser media graph',()=>{
  const app=fs.readFileSync('public/app.js','utf8'),speech=fs.readFileSync('public/offline-speech.js','utf8');
  assert.match(app,/mp4\|m4v\|mov\|webm\|mkv\|avi\|3gp\|ogv\|mpeg\|mpg/);
  assert.match(app,/opus\|aiff\|aif\|amr\|wma\|caf\|mpga\|webm\|mka/);
  assert.match(speech,/createMediaElementSource/);
  assert.match(speech,/media\.play\(\)/);
  assert.match(speech,/sampleCount>context\.sampleRate\*120/);
});

test('image generation placeholder uses a denser smooth 18 by 18 particle field',()=>{
  const app=fs.readFileSync('public/app.js','utf8'),css=fs.readFileSync('public/app.css','utf8');
  assert(app.includes('for(var i=0;i<324;i++)'));
  assert(app.includes('--dot-dx2'));
  assert(css.includes('grid-template-columns:repeat(18,1fr)'));
  assert(css.includes('image-dot-flow 3.6s cubic-bezier'));
  assert(css.includes('@keyframes image-dot-flow'));
});

test('video byte limit matches the bounded encrypted account-store record size',async()=>{const analyzer=async()=>({mime:'image/jpeg',base64:'',duration:2,sampleCount:20,timestamps:[]});await assert.rejects(()=>extractFile({originalname:'large.mp4',buffer:Buffer.alloc(10*1024*1024+1)},{videoAnalyzer:analyzer}),error=>error.code==='VIDEO_TOO_LARGE'&&error.status===413);});
