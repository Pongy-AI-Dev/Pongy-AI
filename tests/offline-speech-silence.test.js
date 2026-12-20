import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync('public/offline-speech.js','utf8');

function fixture(){
 let now=1000,next=0,stopped=0;
 const timers=new Map();
 const sandbox={
  window:{addEventListener(){}},
  setTimeout(fn,ms){const id=++next;timers.set(id,{fn,ms,cancelled:false});return id;},
  clearTimeout(id){if(timers.has(id))timers.get(id).cancelled=true;},
  Date:{now:()=>now},
  console
 };
 vm.runInNewContext(source,sandbox);
 const Speech=sandbox.window.PongyOfflineSpeech;
 const speech=new Speech();
 speech.closed=false;speech.running=true;speech.sequence=7;
 speech.stop=()=>{stopped++;speech.running=false;};
 return {
  speech,timers,
  advance(ms){now+=ms;},
  fire(id){const timer=timers.get(id);if(timer&&!timer.cancelled)timer.fn();},
  getStopped(){return stopped;},
  ids(){return [...timers.keys()];}
 };
}

test('local Vosk stops 2.5 seconds after the last changing speech hypothesis',()=>{
 const f=fixture();
 f.speech.noteSpeech('hello');
 const first=f.ids().at(-1);
 f.advance(1000);
 f.speech.noteSpeech('hello there');
 const second=f.ids().at(-1);
 assert.notEqual(first,second);
 assert.equal(f.timers.get(first).cancelled,true);
 f.advance(2499);f.fire(second);
 assert.equal(f.getStopped(),0);
 f.advance(1);f.fire(second);
 assert.equal(f.getStopped(),1);
});

test('empty recognition results and unchanged partial text do not restart the silence clock',()=>{
 const f=fixture();
 f.speech.noteSpeech('recognized words');
 const first=f.ids().at(-1);
 f.advance(1000);
 f.speech.noteSpeech('');
 f.speech.noteSpeech('recognized words');
 assert.equal(f.ids().at(-1),first);
 assert.equal(f.timers.get(first).cancelled,false);
 f.advance(1500);f.fire(first);
 assert.equal(f.getStopped(),1);
});

test('background sound without recognized words does not count as speech activity',()=>{
 const f=fixture();
 f.speech.noteSpeech('');
 assert.equal(f.speech.speechSeen,false);
 assert.equal(f.ids().length,0);
 assert.equal(f.getStopped(),0);
});

test('a late silence callback cannot stop a closed or superseded recognition session',()=>{
 const f=fixture();
 f.speech.noteSpeech('hello');
 const timer=f.ids().at(-1);
 f.speech.closed=true;
 f.advance(2500);f.fire(timer);
 assert.equal(f.getStopped(),0);
});

test('starting a fresh recognition session resets the previous transcript anchor',()=>{
 const f=fixture();
 f.speech.noteSpeech('hello');
 const timers=f.ids().length;
 f.speech.running=false;f.speech.closed=true;
 f.speech.start=function(){this.lastSpeechText='';this.lastSpeechAt=0;this.speechSeen=false;};
 f.speech.start();
 assert.equal(f.speech.lastSpeechText,'');
 assert.equal(f.speech.speechSeen,false);
 assert.equal(timers,1);
});
