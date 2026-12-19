import {spawn} from 'node:child_process';

export const VIDEO_LIMITS=Object.freeze({maxBytes:10*1024*1024,maxDurationSeconds:120,frameCount:20,maxFrameBytes:400*1024});

function videoError(code,message,status=400){
 return Object.assign(new Error(message),{code,status,publicMessage:true});
}

function runBinary(command,args,input,{spawnImpl=spawn,timeoutMs=15000,maxOutputBytes=VIDEO_LIMITS.maxFrameBytes,inputPath=''}={}){
 return new Promise((resolve,reject)=>{
  let child,settled=false,outputBytes=0,stderr='';
  const chunks=[];
  const finish=(error,value)=>{
   if(settled)return;settled=true;clearTimeout(timer);
   if(error)reject(error);else resolve(value);
  };
  const timer=setTimeout(()=>{
   try{child?.kill('SIGKILL')}catch{}
   finish(videoError('VIDEO_PROCESSING_TIMEOUT','Обработка видео заняла слишком долго. Попробуйте более короткий ролик.',503));
  },timeoutMs);
  timer.unref?.();
  try{child=spawnImpl(command,args,{windowsHide:true,stdio:['pipe','pipe','pipe']});}
  catch{finish(videoError('VIDEO_PROCESSOR_UNAVAILABLE','Серверный обработчик видео сейчас недоступен.',503));return;}
  child.once('error',()=>{
   finish(videoError('VIDEO_PROCESSOR_UNAVAILABLE','На сервере не найден обработчик видео FFmpeg.',503));
  });
  child.stdout.on('data',chunk=>{
   outputBytes+=chunk.length;
   if(outputBytes>maxOutputBytes){
    try{child.kill('SIGKILL')}catch{}
    finish(videoError('VIDEO_FRAME_TOO_LARGE','Серверный кадр видео превысил безопасный размер.',413));
    return;
   }
   chunks.push(Buffer.from(chunk));
  });
  child.stderr.on('data',chunk=>{if(stderr.length<4096)stderr+=chunk.toString('utf8').slice(0,4096-stderr.length);});
  child.once('close',code=>{
   if(settled)return;
   if(code!==0){
    finish(videoError('VIDEO_DECODE_FAILED','Сервер не смог прочитать этот видеофайл. Попробуйте MP4 или MOV.',400));
    return;
   }
   finish(null,Buffer.concat(chunks,outputBytes));
  });
  child.stdin.once('error',()=>{});
  if(inputPath)child.stdin.end();else child.stdin.end(input);
 });
}

export async function analyzeVideo(buffer,{spawnImpl=spawn,timeoutMs=15000,inputPath=''}={}){
 if(!Buffer.isBuffer(buffer)||buffer.length<16||buffer.length>VIDEO_LIMITS.maxBytes){
  throw videoError('VIDEO_TOO_LARGE','Видео для анализа должно быть не больше 10 МБ.',413);
 }
 const probe=await runBinary('ffprobe',[
  '-v','error','-show_entries','format=duration',
  '-of','default=noprint_wrappers=1:nokey=1','-i',inputPath||'pipe:0'
 ],buffer,{spawnImpl,inputPath,timeoutMs:Math.min(timeoutMs,10000),maxOutputBytes:1024});
 const duration=Number(probe.toString('utf8').trim());
 if(!Number.isFinite(duration)||duration<=0)throw videoError('VIDEO_METADATA_INVALID','Не удалось определить длительность видео.');
 if(duration>VIDEO_LIMITS.maxDurationSeconds)throw videoError('VIDEO_TOO_LONG','Видео для анализа должно быть не длиннее 2 минут.',413);
 const rate=(VIDEO_LIMITS.frameCount/Math.max(duration,0.5)).toFixed(8);
 const sheet=await runBinary('ffmpeg',[
  '-hide_banner','-loglevel','error','-i',inputPath||'pipe:0','-map','0:v:0','-an',
  '-vf',`fps=${rate},scale=224:126:force_original_aspect_ratio=decrease,pad=224:126:(ow-iw)/2:(oh-ih)/2,tile=5x4:padding=6:margin=6:color=black`,
  '-frames:v','1','-q:v','11','-f','image2pipe','-vcodec','mjpeg','pipe:1'
 ],buffer,{spawnImpl,inputPath,timeoutMs,maxOutputBytes:VIDEO_LIMITS.maxFrameBytes});
 if(sheet.length<4||sheet[0]!==0xff||sheet[1]!==0xd8||sheet[2]!==0xff){
  throw videoError('VIDEO_FRAME_EXTRACTION_FAILED','Сервер не смог подготовить кадры для анализа.');
 }
 const timestamps=Array.from({length:VIDEO_LIMITS.frameCount},(_,index)=>
  Number((duration*index/VIDEO_LIMITS.frameCount).toFixed(2))
 );
 return Object.freeze({
  mime:'image/jpeg',
  base64:sheet.toString('base64'),
  duration:Number(duration.toFixed(3)),
  sampleCount:VIDEO_LIMITS.frameCount,
  timestamps,
  generatedBy:'server-ffmpeg'
 });
}
