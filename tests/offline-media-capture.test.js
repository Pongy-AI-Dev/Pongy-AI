import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function runtime(){
  const state={created:[],played:0,paused:0,revoked:[],samples:0};
  let audioContext;
  class Media extends EventTarget{
    constructor(kind){super();this.kind=kind;this.duration=1;this.preload='';this.muted=false;this.volume=1;this.currentTime=0;}
    set src(value){this._src=value;}
    get src(){return this._src||'';}
    load(){if(this.src)queueMicrotask(()=>this.dispatchEvent(new Event('loadedmetadata')));}
    play(){state.played++;setTimeout(()=>{const node=audioContext.processor;if(node?.onaudioprocess){state.samples++;node.onaudioprocess({inputBuffer:{length:1024,numberOfChannels:1,getChannelData:()=>new Float32Array(1024).fill(.15)}});}this.dispatchEvent(new Event('ended'));},5);return Promise.resolve();}
    pause(){state.paused++;}
    removeAttribute(name){if(name==='src')this._src='';}
  }
  class AudioContext{
    constructor(){this.sampleRate=16000;this.state='running';audioContext=this;}
    createMediaElementSource(){return {connect(){},disconnect(){}};}
    createScriptProcessor(){const node={onaudioprocess:null,connect(){},disconnect(){}};this.processor=node;return node;}
    createGain(){return {gain:{value:1},connect(){},disconnect(){}};}
    createBuffer(channels,length,sampleRate){const data=new Float32Array(length);return {duration:length/sampleRate,length,numberOfChannels:channels,sampleRate,getChannelData:()=>data};}
    resume(){return Promise.resolve();}
    close(){this.state='closed';return Promise.resolve();}
  }
  class Recognizer{
    constructor(rate){this.rate=rate;this.handlers={};}
    on(name,fn){this.handlers[name]=fn;}
    acceptWaveformFloat(){ }
    retrieveFinalResult(){this.handlers.result?.({final:true,result:{text:'spoken words from video'}});}
    remove(){}
  }
  class Model{
    constructor(){this.listeners={};this.worker={terminate(){},addEventListener(){}};this.KaldiRecognizer=Recognizer;}
    on(name,fn){this.listeners[name]=fn;if(name==='load')setTimeout(()=>fn({result:true}),0);}
  }
  const window={Vosk:{Model},AudioContext,addEventListener(){},PONGY_CONFIG:{}};
  const context={window,Vosk:window.Vosk,document:{createElement(kind){state.created.push(kind);return new Media(kind);}},URL:{createObjectURL:()=> 'blob:fixture',revokeObjectURL:value=>state.revoked.push(value)},location:{origin:'https://pongy.test'},setTimeout,clearTimeout,Promise,Float32Array,Number,String,Error,DOMException,Event,EventTarget};
  vm.runInNewContext(fs.readFileSync('public/offline-speech.js','utf8'),context);
  return {speech:window.PongyOfflineSpeech,state};
}

test('video audio track is played through a muted WebAudio output graph and transcribed locally',async()=>{
  const f=runtime(),file={name:'lecture.mov',type:'video/quicktime',size:1024};
  const transcript=await f.speech.transcribeFile(file,{lang:'ru'});
  assert.equal(transcript,'spoken words from video');
  assert.deepEqual(f.state.created,['video']);
  assert.equal(f.state.played,1);
  assert.equal(f.state.samples,1);
  assert.equal(f.state.paused,1);
  assert.deepEqual(f.state.revoked,['blob:fixture']);
});

test('audio MIME wins over a video-looking extension for audio-only WebM containers',async()=>{
  const f=runtime(),file={name:'voice.webm',type:'audio/webm',size:1024,arrayBuffer:async()=>new ArrayBuffer(8)};
  // decodeAudioData fails in this fixture, so the audio element fallback must be used.
  const transcript=await f.speech.transcribeFile(file,{lang:'en'});
  assert.equal(transcript,'spoken words from video');
  assert.deepEqual(f.state.created,['audio']);
});
