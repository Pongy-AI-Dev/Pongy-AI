import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough,Writable} from 'node:stream';
import {analyzeVideo,VIDEO_LIMITS} from '../lib/video-analysis.js';

function fixture({duration=12.5,frame=Buffer.from([0xff,0xd8,0xff,0xd9]),ffmpegExit=0,ffprobeExit=0,throwSpawn=false}={}){
 const calls=[];
 const spawnImpl=(command,args,options)=>{
  calls.push({command,args,options});
  if(throwSpawn)throw new Error('missing executable');
  const child=new EventEmitter();
  child.stdout=new PassThrough();child.stderr=new PassThrough();
  child.kill=()=>queueMicrotask(()=>child.emit('close',1));
  child.stdin=new Writable({
   write(_chunk,_encoding,callback){callback();},
   final(callback){
    queueMicrotask(()=>{
     const isProbe=command==='ffprobe';
     child.stderr.end(isProbe?'':'fixture');
     child.stdout.end(isProbe?String(duration)+String.fromCharCode(10):frame);
     child.emit('close',isProbe?ffprobeExit:ffmpegExit);
     callback();
    });
   }
  });
  return child;
 };
 return {calls,spawnImpl};
}

const source=Buffer.from('valid container fixture bytes');

test('server video analysis probes duration then creates a bounded chronological FFmpeg contact sheet',async()=>{
 const f=fixture(),result=await analyzeVideo(source,{spawnImpl:f.spawnImpl,inputPath:'/private/upload/clip.mp4'});
 assert.equal(f.calls.length,2);
 assert.equal(f.calls[0].command,'ffprobe');
 assert.equal(f.calls[1].command,'ffmpeg');
 assert.ok(f.calls.every(call=>call.args.includes('/private/upload/clip.mp4')),'FFprobe and FFmpeg must read the seekable private upload file');
 assert.ok(f.calls[1].args.includes('pipe:1'));
 assert.ok(f.calls.every(call=>call.options.shell===undefined));
 assert.equal(f.calls[1].options.shell,undefined,'the media processor must not use a shell');
 const filter=f.calls[1].args[f.calls[1].args.indexOf('-vf')+1];
 assert.match(filter,/fps=/);assert.match(filter,/scale=224:126/);assert.match(filter,/tile=5x4/);
 assert.equal(result.mime,'image/jpeg');assert.equal(result.base64,Buffer.from([0xff,0xd8,0xff,0xd9]).toString('base64'));
 assert.equal(result.duration,12.5);assert.equal(result.sampleCount,20);assert.equal(result.timestamps.length,20);
 assert.equal(result.timestamps[0],0);assert.ok(result.timestamps.at(-1)<result.duration);
 assert.equal(result.generatedBy,'server-ffmpeg');
});

test('server analysis rejects clips longer than two minutes before launching FFmpeg',async()=>{
 const f=fixture({duration:120.01});
 await assert.rejects(analyzeVideo(source,{spawnImpl:f.spawnImpl}),error=>error.code==='VIDEO_TOO_LONG'&&error.status===413);
 assert.equal(f.calls.length,1);
});

test('server analysis bounds source size before spawning any decoder',async()=>{
 const f=fixture();
 await assert.rejects(analyzeVideo(Buffer.alloc(VIDEO_LIMITS.maxBytes+1),{spawnImpl:f.spawnImpl}),error=>error.code==='VIDEO_TOO_LARGE');
 assert.equal(f.calls.length,0);
});

test('invalid duration and invalid frame output fail closed',async()=>{
 const missing=fixture({duration:'N/A'});
 await assert.rejects(analyzeVideo(source,{spawnImpl:missing.spawnImpl}),error=>error.code==='VIDEO_METADATA_INVALID');
 const invalid=fixture({frame:Buffer.from('not a jpeg')});
 await assert.rejects(analyzeVideo(source,{spawnImpl:invalid.spawnImpl}),error=>error.code==='VIDEO_FRAME_EXTRACTION_FAILED');
});

test('FFmpeg failures and missing server binaries produce stable retryable-safe codes',async()=>{
 const failed=fixture({ffmpegExit:1});
 await assert.rejects(analyzeVideo(source,{spawnImpl:failed.spawnImpl}),error=>error.code==='VIDEO_DECODE_FAILED');
 const missing=fixture({throwSpawn:true});
 await assert.rejects(analyzeVideo(source,{spawnImpl:missing.spawnImpl}),error=>error.code==='VIDEO_PROCESSOR_UNAVAILABLE'&&error.status===503);
});

test('oversized FFmpeg output is terminated at the frame byte limit',async()=>{
 const f=fixture({frame:Buffer.alloc(VIDEO_LIMITS.maxFrameBytes+1,1)});
 await assert.rejects(analyzeVideo(source,{spawnImpl:f.spawnImpl}),error=>error.code==='VIDEO_FRAME_TOO_LARGE'&&error.status===413);
});
