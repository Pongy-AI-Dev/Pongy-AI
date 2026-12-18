import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync('public/cloud-speech.js','utf8');
const sandbox={window:{PONGY_CONFIG:{apiUrl:'https://pongy.example'}},location:{origin:'https://pongy.example'},navigator:{},setTimeout,clearTimeout,setInterval,clearInterval,btoa};
vm.runInNewContext(source,sandbox);
const Speech=sandbox.window.PongyCloudSpeech;
const measure=Speech.measureVoice;

function sine(frequency,amplitude=.08,sampleRate=48000,length=2048){return Float32Array.from({length},(_,i)=>Math.sin(2*Math.PI*frequency*i/sampleRate)*amplitude);}
function silence(length=2048){return new Float32Array(length);}
function noise(amplitude=.006,length=2048){let seed=1234567;return Float32Array.from({length},()=>{seed=(seed*1664525+1013904223)>>>0;return ((seed/4294967296)*2-1)*amplitude;});}
function speechLike(length=2048){let seed=421;return Float32Array.from({length},(_,i)=>{seed=(seed*1103515245+12345)>>>0;const white=(seed/4294967296)*2-1;return .11*(.62*Math.sin(2*Math.PI*180*i/48000)+.24*Math.sin(2*Math.PI*720*i/48000)+.14*white);});}

test('VAD recognizes a speech-like voiced signal after the background calibration',()=>{
 const result=measure(speechLike(),.002);
 assert.equal(result.speech,true);
 assert.ok(result.rms>.018);
});

test('VAD ignores digital silence and low, steady room hum',()=>{
 assert.equal(measure(silence(),.002).speech,false);
 assert.equal(measure(sine(60,.025),.002).speech,false);
});

test('VAD rejects quiet broadband background noise below the calibrated threshold',()=>{
 assert.equal(measure(noise(.006),.008).speech,false);
});

test('VAD threshold adapts to a higher background noise floor',()=>{
 assert.equal(measure(noise(.018),.02).speech,false);
});

test('VAD result is stable and exposes diagnostics needed by the adaptive silence timer',()=>{
 const a=measure(speechLike(),.002),b=measure(speechLike(),.002);
 assert.deepEqual({...a},{...b});
 assert.ok(a.peak>=a.rms);
 assert.ok(a.zeroCrossings>0);
});

function timerFixture(){
 let now=1000,stopped=0;
 const FakeDate=class extends Date{static now(){return now;}};
 const env={window:{PONGY_CONFIG:{apiUrl:'https://pongy.example'}},location:{origin:'https://pongy.example'},navigator:{},Date:FakeDate,setTimeout,clearTimeout,setInterval:()=>1,clearInterval:()=>{},btoa};
 vm.runInNewContext(source,env);
 const speech=new env.window.PongyCloudSpeech();
 let current=speechLike();
 speech.closed=false;speech.running=true;speech.vadStartedAt=0;speech.noiseFloor=.002;speech.vadAnalyser={getFloatTimeDomainData(target){target.set(current)} };speech.vadData=new Float32Array(current.length);
 speech.stop=()=>{stopped++;speech.running=false;};
 return {speech,setNow(value){now=value;},setSignal(value){current=value;},stopped:()=>stopped};
}

test('cloud recording ends after 2.5 seconds of silence after recognized speech activity',()=>{
 const f=timerFixture();
 f.speech.checkVad();
 assert.equal(f.speech.speechSeen,true);
 f.setSignal(silence());
 f.setNow(3499);f.speech.checkVad();assert.equal(f.stopped(),0);
 f.setNow(3500);f.speech.checkVad();assert.equal(f.stopped(),1);
});

test('cloud recording does not stop or mark speech for steady background noise alone',()=>{
 const f=timerFixture();
 f.setSignal(sine(60,.025));f.setNow(1100);f.speech.checkVad();
 f.setNow(5000);f.speech.checkVad();
 assert.equal(f.speech.speechSeen,false);
 assert.equal(f.stopped(),0);
});
