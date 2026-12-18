/* Explicit opt-in cloud microphone recognition. Local Vosk remains the default. */
(function(root){
'use strict';
const base=((root.PONGY_CONFIG&&root.PONGY_CONFIG.apiUrl)||location.origin).replace(/\/+$/,'');
function formatOf(type){type=String(type||'').toLowerCase();if(type.includes('wav'))return 'wav';if(type.includes('mp4'))return 'm4a';if(type.includes('ogg'))return 'ogg';if(type.includes('mpeg')||type.includes('mp3'))return 'mp3';return 'webm';}
function encodeBase64(bytes){let binary='',step=0x8000;for(let i=0;i<bytes.length;i+=step)binary+=String.fromCharCode(...bytes.subarray(i,i+step));return btoa(binary);}

/* Short-window voice activity heuristic. Low, steady and broadband noise is
   rejected using adaptive noise floor, peak/RMS ratio and zero crossings. */
function measureVoice(samples,noiseFloor=0.003){
 if(!samples||!samples.length)return {speech:false,rms:0,peak:0,zeroCrossings:0};
 let energy=0,peak=0,crossings=0,previous=samples[0]||0;
 for(let i=0;i<samples.length;i++){
  const value=Number(samples[i])||0,absolute=Math.abs(value);
  energy+=value*value;if(absolute>peak)peak=absolute;
  if(i&&((value>=0)!==(previous>=0)))crossings++;
  previous=value;
 }
 const rms=Math.sqrt(energy/samples.length),zeroCrossings=crossings/samples.length,crest=peak/Math.max(rms,0.000001);
 const threshold=Math.max(0.018,noiseFloor*3.1),peakThreshold=Math.max(0.04,noiseFloor*5.5);
 const speech=rms>=threshold&&peak>=peakThreshold&&crest>=1.8&&zeroCrossings>=0.018&&zeroCrossings<=0.34;
 return {speech,rms,peak,zeroCrossings,crest};
}
class CloudSpeech{
 constructor(){
  this.cloud=true;this.lang='ru-RU';this.continuous=false;this.interimResults=false;this.maxAlternatives=1;
  this.running=false;this.closed=true;this._stream=null;this.recorder=null;this.chunks=[];this.controller=null;this.duration=null;
  this.vadContext=null;this.vadSource=null;this.vadAnalyser=null;this.vadGain=null;this.vadData=null;this.vadTimer=null;
  this.vadStartedAt=0;this.noiseFloor=0.003;this.speechSeen=false;this.lastSpeechAt=0;
 }
 start(){
  if(!this.closed)throw Error('Recognition already started');
  this.closed=false;this.chunks=[];this.speechSeen=false;this.lastSpeechAt=0;this.noiseFloor=0.003;
  if(!root.isSecureContext||!navigator.mediaDevices?.getUserMedia||!root.MediaRecorder){this.fail('unsupported');return;}
  navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}})
   .then(async stream=>{
    if(this.closed){stream.getTracks().forEach(track=>track.stop());return;}
    this._stream=stream;
    this.startVad(stream);
    let options={};
    for(const type of ['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'])if(root.MediaRecorder.isTypeSupported?.(type)){options.mimeType=type;break;}
    this.recorder=new root.MediaRecorder(stream,options);
    this.recorder.ondataavailable=event=>{if(!this.closed&&event.data?.size)this.chunks.push(event.data)};
    this.recorder.onerror=()=>this.fail('audio-capture');
    this.recorder.onstart=()=>{if(this.closed)return;this.running=true;this.onstart?.();};
    this.recorder.start(250);this.duration=setTimeout(()=>this.stop(),120000);
   }).catch(error=>this.fail(error?.name==='NotAllowedError'?'not-allowed':['NotFoundError','NotReadableError'].includes(error?.name)?'audio-capture':'unsupported'));
 }
 startVad(stream){
  const AudioContext=root.AudioContext||root.webkitAudioContext;if(!AudioContext)return;
  try{
   const context=new AudioContext(),source=context.createMediaStreamSource(stream),analyser=context.createAnalyser(),mute=context.createGain();
   analyser.fftSize=2048;analyser.smoothingTimeConstant=0;mute.gain.value=0;
   source.connect(analyser);analyser.connect(mute);mute.connect(context.destination);
   this.vadContext=context;this.vadSource=source;this.vadAnalyser=analyser;this.vadGain=mute;this.vadData=new Float32Array(analyser.fftSize);
   this.vadStartedAt=Date.now();context.resume().catch(()=>{});
   this.vadTimer=setInterval(()=>this.checkVad(),100);
  }catch{this.stopVad();}
 }
 checkVad(){
  if(this.closed||!this.running||!this.vadAnalyser||!this.vadData)return;
  const analyser=this.vadAnalyser;analyser.getFloatTimeDomainData(this.vadData);
  const metrics=measureVoice(this.vadData,this.noiseFloor),now=Date.now(),calibrating=now-this.vadStartedAt<800;
  if(calibrating){this.noiseFloor=Math.min(0.15,this.noiseFloor*0.75+metrics.rms*0.25);return;}
  if(metrics.speech){this.speechSeen=true;this.lastSpeechAt=now;return;}
  this.noiseFloor=Math.max(0.0005,Math.min(0.15,this.noiseFloor*0.9+metrics.rms*0.1));
  if(this.speechSeen&&now-this.lastSpeechAt>=2500)this.stop();
 }
 stopVad(){
  clearInterval(this.vadTimer);this.vadTimer=null;
  [this.vadSource,this.vadAnalyser,this.vadGain].forEach(node=>{try{node?.disconnect()}catch{}});
  this.vadSource=null;this.vadAnalyser=null;this.vadGain=null;this.vadData=null;
  const context=this.vadContext;this.vadContext=null;if(context&&context.state!=='closed')context.close().catch(()=>{});
 }
 stop(){
  if(this.closed)return;
  if(!this.recorder||this.recorder.state==='inactive'){this.abort();return;}
  this.running=false;clearTimeout(this.duration);this.stopVad();
  this.recorder.onstop=()=>{this.transcribe().catch(error=>{if(!this.closed)this.fail(error.code==='AI_RATE_LIMIT'||error.code==='AI_FREE_DAILY_LIMIT'||error.code==='AI_SHARED_RATE_LIMIT'?'cloud-rate-limit':'network')});};
  try{this.recorder.stop()}catch{this.fail('audio-capture')}
 }
 async transcribe(){
  this.stopVad();
  const recorder=this.recorder,type=recorder?.mimeType||'audio/webm',blob=new Blob(this.chunks,{type});
  this._stream?.getTracks().forEach(track=>track.stop());this._stream=null;
  if(blob.size<256||blob.size>8*1024*1024)throw Object.assign(Error('Audio size is outside supported limits'),{code:'SPEECH_INPUT'});
  const bytes=new Uint8Array(await blob.arrayBuffer());if(this.closed)return;
  const controller=this.controller=new AbortController(),payload={audioBase64:encodeBase64(bytes),format:formatOf(type),language:String(this.lang||'').slice(0,2).toLowerCase()};
  const response=await fetch(base+'/api/speech/transcribe',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:controller.signal});
  let data={};try{data=await response.json()}catch{}
  if(!response.ok)throw Object.assign(Error(data.error||'Transcription unavailable'),{code:data.code||'SPEECH_UPSTREAM'});
  const text=String(data.text||'').trim();if(!text)throw Object.assign(Error('No speech detected'),{code:'no-speech'});
  if(this.closed)return;this.closed=true;this.running=false;this.recorder=null;this.chunks=[];
  this._stream?.getTracks().forEach(track=>track.stop());this._stream=null;
  this.onresult?.({results:[Object.assign([{transcript:text}],{isFinal:true})]});this.onend?.();
 }
 fail(code){
  if(this.closed)return;this.closed=true;this.running=false;clearTimeout(this.duration);this.stopVad();this.controller?.abort();
  try{if(this.recorder&&this.recorder.state!=='inactive')this.recorder.stop()}catch{}
  this._stream?.getTracks().forEach(track=>track.stop());this._stream=null;this.onerror?.({error:code});this.onend?.();
 }
 abort(){
  if(this.closed)return;this.closed=true;this.running=false;clearTimeout(this.duration);this.stopVad();this.controller?.abort();
  try{if(this.recorder&&this.recorder.state!=='inactive')this.recorder.stop()}catch{}
  this._stream?.getTracks().forEach(track=>track.stop());this._stream=null;this.recorder=null;this.chunks=[];this.onend?.();
 }
}
CloudSpeech.measureVoice=measureVoice;
root.PongyCloudSpeech=CloudSpeech;
})(window);
