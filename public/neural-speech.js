(function(root){'use strict';
const base=((root.PONGY_CONFIG&&root.PONGY_CONFIG.apiUrl)||location.origin).replace(/\/+$/,'');
let available=false,providers={piper:false,openrouter:false},generation=0,active=null;
function volume(){try{const raw=root.localStorage.getItem('pongy_volume');if(raw===null||raw==='')return 1;const n=Number(raw);return Number.isFinite(n)?Math.max(0,Math.min(1,n/100)):1}catch{return 1}}
root.addEventListener('pongy-volume-change',()=>{if(active?.audio)active.audio.volume=volume()});
function selected(locale){try{return root.localStorage.getItem('pongy_tts_voice:'+locale)||''}catch{return ''}}
function stop(){generation++;if(active){active.controller.abort();active.audio?.pause();if(active.url)URL.revokeObjectURL(active.url);active=null;}}
function configure(value){providers=typeof value==='object'&&value?{piper:value.piper===true,openrouter:value.openrouter===true}:{piper:value===true,openrouter:false};available=providers.piper||providers.openrouter;root.PongySpeechChoice?.refresh();}
function enabled(locale){const choice=selected(locale);return locale==='ru'&&available&&((choice==='piper-denis'&&providers.piper)||(choice==='fish-audio-s3'&&providers.openrouter));}
async function speak(text,done){stop();const token=generation,controller=new AbortController(),choice=selected('ru'),provider=choice==='fish-audio-s3'?'fish-audio':'piper';active={controller};try{const r=await fetch(base+'/api/speech',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,provider}),signal:controller.signal});if(!r.ok)throw Error('SPEECH_ENGINE');const blob=await r.blob();if(token!==generation)return;const url=URL.createObjectURL(blob),audio=new Audio(url);audio.volume=volume();active={controller,audio,url};let ended=false;function finish(error){if(ended||token!==generation)return;ended=true;stop();done(error);}audio.onended=()=>finish();audio.onerror=()=>finish(Error('SPEECH_PLAYBACK'));await audio.play();}catch(e){if(token===generation){stop();done(e);}}}
root.PongyNeuralSpeech={configure,enabled,speak,stop,available:()=>available,providers:()=>({...providers})};
const auth=document.getElementById('authScreen');let lastShown=auth?.classList.contains('show');if(auth)new MutationObserver(()=>{const shown=auth.classList.contains('show');if(shown===lastShown)return;lastShown=shown;if(shown)stop();}).observe(auth,{attributes:true,attributeFilter:['class']});
})(window);
