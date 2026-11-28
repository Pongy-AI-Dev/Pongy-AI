#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";
import {pathToFileURL} from "node:url";
import {performance} from "node:perf_hooks";
import {benchmarkTasks,categoryWeights,benchmarkVersion} from "./dataset.mjs";
const dimensionFields=["correctness","completeness","instructionFollowing","clarity","usefulness"];
const publicEndpoint=value=>{try{const url=new URL(value);url.username="";url.password="";url.search="";url.hash="";return url.origin+url.pathname;}catch{return null;}};
const taskById=new Map(benchmarkTasks.map(task=>[task.id,task]));

export function parseArgs(argv){
 const out={repeat:3,timeout:120000,delay:3200,out:"benchmark-results.jsonl",report:"benchmark-report.json"};
 for(let i=0;i<argv.length;i++){
  const a=argv[i];if(a==="--help"||a==="-h"){out.help=true;continue;}
  if(a==="--dry-run"){out.dryRun=true;continue;}
  if(a==="--confirm-full"){out.confirmFull=true;continue;}
  if(!a.startsWith("--"))throw new Error("Unknown argument: "+a);
  const k=a.slice(2).replace(/-([a-z])/g,(_,c)=>c.toUpperCase()),v=argv[++i];
  if(!v||v.startsWith("--"))throw new Error("Missing value for "+a);
  out[k]=["repeat","timeout","limit","delay"].includes(k)?Number(v):v;
 }
 const allowed=new Set(["targets","repeat","timeout","delay","limit","category","id","out","report"]);
 for(const key of Object.keys(out))if(!allowed.has(key)&&!["help","dryRun","confirmFull"].includes(key))throw new Error("Unknown option: --"+key.replace(/[A-Z]/g,c=>"-"+c.toLowerCase()));
 for(const key of ["repeat","timeout","delay","limit"]){if(out[key]!==undefined&&(!Number.isInteger(out[key])||(key==="delay"?out[key]<0:out[key]<1)))throw new Error("Invalid value for --"+key+": "+out[key]);}
 return out;
}
function scoreOf(row){
 const fields=row.review||{},keys=["correctness","completeness","instructionFollowing","clarity","usefulness"];
 if(row.status!=="ok"||!keys.every(k=>Number.isFinite(fields[k])&&fields[k]>=0&&fields[k]<=5&&Number.isInteger(fields[k]*2)))return null;
 return keys.reduce((sum,k)=>sum+fields[k],0)/keys.length*20;
}
export function needsConfirmation(taskCount,targetCount,repeats){return taskCount*targetCount*repeats>100;}
export function buildSchedule(tasks,targets,repeats){
 if(!Array.isArray(tasks)||!Array.isArray(targets)||!targets.length||!Number.isInteger(repeats)||repeats<1)throw new Error("Invalid benchmark schedule inputs.");
 if(tasks.length*targets.length*repeats>50000)throw new Error("Benchmark schedule exceeds the 50000-request safety limit.");
 const schedule=[];
 for(let taskIndex=0;taskIndex<tasks.length;taskIndex++)for(let repeat=1;repeat<=repeats;repeat++)for(let offset=0;offset<targets.length;offset++)schedule.push({task:tasks[taskIndex],target:targets[(taskIndex+repeat-1+offset)%targets.length],repeat});
 return schedule;
}
function summarizeSystem(rows,target){
 const versions=new Set(rows.map(row=>row.version).filter(Boolean));
 if(versions.size>1||versions.size===1&&!versions.has(benchmarkVersion))throw new Error("Cannot combine different benchmark versions for "+target+".");
 const metadata=new Set(rows.map(row=>JSON.stringify([row.label,row.provider,row.model,row.plan,row.comparisonMode,row.settings])));
 if(metadata.size>1)throw new Error("Cannot combine different model versions or run settings for "+target+".");
 const categories={};
 for(const [code,weight] of Object.entries(categoryWeights)){
  const group=rows.filter(x=>x.category===code),expected=benchmarkTasks.filter(t=>t.category===code),expectedIds=new Set(expected.map(t=>t.id)),byTask=new Map();
  for(const row of group){if(!expectedIds.has(row.taskId)||!Number.isInteger(Number(row.repeat))||Number(row.repeat)<1)continue;const score=scoreOf(row);if(score===null)continue;const repeats=byTask.get(row.taskId)||new Map();if(!repeats.has(String(row.repeat)))repeats.set(String(row.repeat),score);byTask.set(row.taskId,repeats);}
  const taskScores=[...byTask.values()].map(repeats=>[...repeats.values()].reduce((a,b)=>a+b,0)/repeats.size);
  const complete=expected.length>0&&expected.every(t=>(byTask.get(t.id)||new Map()).size>=3);
  categories[code]={score:taskScores.length?taskScores.reduce((a,b)=>a+b,0)/taskScores.length:null,weight,completed:group.filter(x=>x.status==="ok").length,total:group.length,scored:group.filter(x=>scoreOf(x)!==null).length,taskCoverage:expected.length?byTask.size/expected.length*100:0,expectedTasks:expected.length,fullyRepeated:complete};
 }
 const complete=Object.values(categories).every(c=>c.fullyRepeated);
 const categoryCoverage=Object.values(categories).reduce((sum,c)=>sum+c.weight*Math.min(1,c.taskCoverage/100),0);
 const successful=rows.filter(x=>x.status==="ok"),failedRows=rows.filter(x=>x.status==="error"),unsupportedRows=rows.filter(x=>x.status==="unsupported"),attemptedRows=[...successful,...failedRows],reliability={timeouts:0,rateLimits:0,httpErrors:0,emptyResponses:0,otherErrors:0,failed:failedRows.length,unsupportedTasks:unsupportedRows.length};
 for(const row of failedRows){const error=String(row.error||"");const status=Number(error.match(/HTTP\s+(\d{3})/i)?.[1]||0);if(/abort|timeout/i.test(error))reliability.timeouts++;else if(status===429||/rate.?limit/i.test(error))reliability.rateLimits++;else if(/empty response/i.test(error))reliability.emptyResponses++;else if(status>=400)reliability.httpErrors++;else reliability.otherErrors++;}
 const times=successful.map(x=>x.totalMs).filter(Number.isFinite).sort((a,b)=>a-b);
 const ttfts=successful.map(x=>x.ttftMs).filter(Number.isFinite).sort((a,b)=>a-b);
 const at=(xs,p)=>xs.length?xs[Math.min(xs.length-1,Math.ceil(xs.length*p)-1)]:null;
 const qualityScore=complete?Object.values(categories).reduce((sum,c)=>sum+c.score*c.weight,0)/100:null;
 const reviewedRows=[],seenDimensionAttempts=new Set();
 for(const row of rows){const task=taskById.get(row.taskId),repeat=Number(row.repeat),key=row.taskId+"|"+repeat;if(!task||task.category!==row.category||!Number.isInteger(repeat)||repeat<1||scoreOf(row)===null||seenDimensionAttempts.has(key))continue;seenDimensionAttempts.add(key);reviewedRows.push(row);}
 const dimensionScores=Object.fromEntries(dimensionFields.map(field=>[field,{score:reviewedRows.length?reviewedRows.reduce((sum,row)=>sum+row.review[field],0)/reviewedRows.length*20:null,reviewedAnswers:reviewedRows.length}]));
 const timestamps=rows.map(row=>Date.parse(row.startedAt)).filter(Number.isFinite).sort((a,b)=>a-b);
 return {target,label:rows[0]?.label||target,provider:rows[0]?.provider||null,model:rows[0]?.model||null,plan:rows[0]?.plan||null,comparisonMode:rows[0]?.comparisonMode||"product",settings:rows[0]?.settings||null,runStartedAt:timestamps.length?new Date(timestamps[0]).toISOString():null,runLastStartedAt:timestamps.length?new Date(timestamps[timestamps.length-1]).toISOString():null,qualityScore,categoryCoverage,allCategoriesScored:complete,dimensionScores,reliability,successRate:attemptedRows.length?successful.length/attemptedRows.length*100:null,medianLatencyMs:at(times,.5),p95LatencyMs:at(times,.95),medianTtftMs:at(ttfts,.5),p95TtftMs:at(ttfts,.95),categories,attempts:rows.length,successful:successful.length,failed:failedRows.length,unsupported:unsupportedRows.length};
}
export function summarize(rows){
 const targets=[...new Set(rows.map(x=>x.target||"unknown"))];
 const systems=Object.fromEntries(targets.map(target=>[target,summarizeSystem(rows.filter(x=>(x.target||"unknown")===target),target)]));
 const single=targets.length===1?systems[targets[0]]:null;
 return {benchmark:"Pongy Benchmark",version:benchmarkVersion,taskCount:benchmarkTasks.length,runnableTaskCount:benchmarkTasks.length,fixtureTaskCount:benchmarkTasks.filter(task=>task.fixtureRequired).length,excludedFixtureTasks:0,systemCount:targets.length,systems,...(single||{qualityScore:null,categoryCoverage:0,allCategoriesScored:false,successRate:rows.filter(x=>x.status==="ok"||x.status==="error").length?rows.filter(x=>x.status==="ok").length/rows.filter(x=>x.status==="ok"||x.status==="error").length*100:null,attempts:rows.length,successful:rows.filter(x=>x.status==="ok").length,failed:rows.filter(x=>x.status==="error").length,unsupported:rows.filter(x=>x.status==="unsupported").length})};
}
function fixturePath(task){
 if(!task.fixture)return null;
 const root=path.resolve("benchmark/fixtures"),absolute=path.resolve(root,task.fixture);
 if(!absolute.startsWith(root+path.sep))throw new Error("Fixture path escapes the fixture directory.");
 if(!fs.existsSync(absolute))throw new Error("Missing benchmark fixture: "+task.fixture);
 return absolute;
}
async function fixtureMetadata(task){
 const absolute=fixturePath(task);if(!absolute)return {};
 const bytes=fs.readFileSync(absolute),ext=path.extname(absolute).toLowerCase();
 let representation=bytes;
 if([".pdf",".docx",".xlsx"].includes(ext)){const sidecar=absolute.replace(/\.(pdf|docx|xlsx)$/i,".txt");if(fs.existsSync(sidecar))representation=fs.readFileSync(sidecar);else if(ext===".pdf")representation=Buffer.from(extractSimplePdfText(bytes),"utf8");}
 else if(ext===".svg")representation=await sharp(bytes).png().toBuffer();
 return {fixture:task.fixture,fixtureSha256:crypto.createHash("sha256").update(bytes).digest("hex"),fixtureRepresentationSha256:crypto.createHash("sha256").update(representation).digest("hex"),fixtureFormat:ext.slice(1),fixtureRepresentation:[".png",".jpg",".jpeg",".webp"].includes(ext)?"image":ext===".svg"?"png":"normalized-text"};
}
export function extractSimplePdfText(buffer){
 const source=buffer.toString("latin1"),matches=[...source.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)];
 const text=matches.map(match=>match[1].replace(/\\([\\()])/g,"$1").replace(/\\n/g,"\n").replace(/\\r/g,"\r")).join("\n");
 if(!text.trim())throw new Error("unsupported_fixture: PDF fixture has no extractable text layer.");
 return text;
}
async function loadFixture(task,target){
 const absolute=fixturePath(task);if(!absolute)return null;
 const ext=path.extname(absolute).toLowerCase();
 if([".png",".jpg",".jpeg",".webp",".svg"].includes(ext)){
  if(target.supportsImages!==true)throw new Error("unsupported_fixture: target is not configured for image input.");
  const source=fs.readFileSync(absolute),buffer=ext===".svg"?await sharp(source).png().toBuffer():source;
  const mime=ext===".svg"||ext===".png"?"image/png":ext===".webp"?"image/webp":"image/jpeg";
  return {kind:"image",mime,data:buffer.toString("base64"),name:path.basename(absolute)};
 }
 if(ext===".pdf"){const sidecar=absolute.replace(/\.pdf$/i,".txt");return {kind:"text",name:path.basename(absolute),text:fs.existsSync(sidecar)?fs.readFileSync(sidecar,"utf8"):extractSimplePdfText(fs.readFileSync(absolute))};}
 const sourcePath=[".docx",".xlsx"].includes(ext)?absolute.replace(/\.(docx|xlsx)$/i,".txt"):absolute;
 if(!fs.existsSync(sourcePath))throw new Error("unsupported_fixture: missing normalized text sidecar for "+path.basename(absolute));
 return {kind:"text",name:path.basename(absolute),text:fs.readFileSync(sourcePath,"utf8")};
}
async function messageContent(target,task,anthropic){
 const fixture=await loadFixture(task,target);
 if(!fixture)return task.prompt;
 if(fixture.kind==="text")return task.prompt+"\n\nSOURCE FILE: "+fixture.name+"\n--- BEGIN NORMALIZED SOURCE TEXT ---\n"+fixture.text+"\n--- END NORMALIZED SOURCE TEXT ---";
 if(anthropic)return [{type:"text",text:task.prompt},{type:"image",source:{type:"base64",media_type:fixture.mime,data:fixture.data}}];
 return [{type:"text",text:task.prompt},{type:"image_url",image_url:{url:"data:"+fixture.mime+";base64,"+fixture.data}}];
}
export function targetsFrom(file,requireKeys=true){
 const list=JSON.parse(fs.readFileSync(file,"utf8"));
 if(!Array.isArray(list)||!list.length)throw new Error("Targets file must contain a non-empty array.");
 const ids=new Set();
 return list.map(t=>{
  if(!t.id||typeof t.model!=="string"||!t.model||!t.baseUrl||!t.apiKeyEnv)throw new Error("Each target needs id, model, baseUrl and apiKeyEnv.");
  let parsedUrl;try{parsedUrl=new URL(t.baseUrl);}catch{throw new Error("Invalid baseUrl for "+t.id+".");}
  if(!["http:","https:"].includes(parsedUrl.protocol)||parsedUrl.username||parsedUrl.password)throw new Error("Unsafe baseUrl for "+t.id+".");
  if(requireKeys&&t.model==="SET_EXACT_MODEL_ID")throw new Error("Replace SET_EXACT_MODEL_ID with the exact provider model ID for "+t.id+".");
  if(ids.has(t.id))throw new Error("Duplicate target id: "+t.id);ids.add(t.id);
  if(t.protocol&&t.protocol!=="anthropic-messages")throw new Error("Unsupported protocol for "+t.id+": "+t.protocol);
  if(t.maxTokens!==undefined&&(!Number.isInteger(t.maxTokens)||t.maxTokens<1))throw new Error("Invalid maxTokens for "+t.id+".");
  if(t.maxTokensField&&!["max_tokens","max_completion_tokens"].includes(t.maxTokensField))throw new Error("Unsupported maxTokensField for "+t.id+": "+t.maxTokensField);
  if(t.delayMs!==undefined&&(!Number.isInteger(t.delayMs)||t.delayMs<0))throw new Error("Invalid delayMs for "+t.id+".");
  if(t.supportsImages!==undefined&&typeof t.supportsImages!=="boolean")throw new Error("supportsImages must be true or false for "+t.id+".");
  if(t.reasoningLevel!==undefined&&!["low","middle","high","extra"].includes(t.reasoningLevel))throw new Error("Invalid Pongy reasoningLevel for "+t.id+".");
  if(t.temperature!==undefined&&t.temperature!==null&&t.temperature!==false&&(!Number.isFinite(t.temperature)||t.temperature<0||t.temperature>2))throw new Error("Invalid temperature for "+t.id+".");
  const apiKey=process.env[t.apiKeyEnv]||null;if(requireKeys&&!apiKey)throw new Error("Missing environment variable "+t.apiKeyEnv+" for "+t.id);
  return {...t,apiKey};
 });
}
export async function request(target,task,timeout){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout),start=performance.now();
 let ttftMs=null,answer="",usage=null;
 try{
  const anthropic=target.protocol==="anthropic-messages";
  const endpoint=anthropic?target.baseUrl:target.baseUrl.replace(/\/$/,"")+"/chat/completions";
  const headers=anthropic?{"content-type":"application/json","x-api-key":target.apiKey,"anthropic-version":"2023-06-01"}:{"content-type":"application/json","authorization":"Bearer "+target.apiKey};
  const content=await messageContent(target,task,anthropic);
  const payload=anthropic?{model:target.model,max_tokens:target.maxTokens||2048,stream:true,temperature:Number.isFinite(target.temperature)?target.temperature:0,messages:[{role:"user",content}]}:{model:target.model,stream:true,temperature:Number.isFinite(target.temperature)?target.temperature:0,messages:[{role:"user",content}]};
  if(!anthropic&&Number.isInteger(target.maxTokens)&&target.maxTokens>0)payload[target.maxTokensField==="max_completion_tokens"?"max_completion_tokens":"max_tokens"]=target.maxTokens;
  if(!anthropic&&target.includeUsage===true)payload.stream_options={include_usage:true};
  if(!anthropic&&target.provider==="Pongy AI"&&target.reasoningLevel)payload.reasoningLevel=target.reasoningLevel;
  if(target.temperature===null||target.temperature===false)delete payload.temperature;
  const response=await fetch(endpoint,{method:"POST",signal:controller.signal,headers,body:JSON.stringify(payload)});
  if(!response.ok)throw new Error("HTTP "+response.status+": "+(await response.text()).slice(0,400));
  const reader=response.body.getReader(),decoder=new TextDecoder();let buffer="";
  const consume=chunk=>{
   for(const line of chunk.split(/\r?\n/)){
    if(!line.startsWith("data:"))continue;
    const raw=line.slice(5).trim();if(raw==="[DONE]")continue;
    let event;try{event=JSON.parse(raw);}catch{continue;}
    if(event.usage||event.message?.usage)usage=event.usage||event.message.usage;
    let delta=event.choices&&event.choices[0]&&event.choices[0].delta&&event.choices[0].delta.content;
    if(anthropic&&event.type==="content_block_delta"&&event.delta&&event.delta.type==="text_delta")delta=event.delta.text;
    if(typeof delta==="string"&&delta.length){if(ttftMs===null)ttftMs=performance.now()-start;answer+=delta;}
   }
  };
  while(true){
   const part=await reader.read();if(part.done)break;
   buffer+=decoder.decode(part.value,{stream:true});
   const chunks=buffer.split(/\r?\n\r?\n/);buffer=chunks.pop()||"";
   for(const chunk of chunks)consume(chunk);
  }
  buffer+=decoder.decode();
  if(buffer.trim())consume(buffer);
  if(!answer.trim())throw new Error("Empty response stream.");
  return {answer,ttftMs,totalMs:performance.now()-start,usage};
 }finally{clearTimeout(timer);}
}
async function run(options){
 const targets=targetsFrom(options.targets||"benchmark/targets.local.json",!options.dryRun);
 let tasks=benchmarkTasks;
 if(options.category)tasks=tasks.filter(t=>t.category===String(options.category).toUpperCase());
 if(options.id)tasks=tasks.filter(t=>t.id===options.id);
 if(options.limit)tasks=tasks.slice(0,options.limit);

 if(!tasks.length)throw new Error("No tasks selected.");
 const count=tasks.length*targets.length*options.repeat;
 if(count>50000)throw new Error("This run exceeds the 50000-request safety limit.");
 if(needsConfirmation(tasks.length,targets.length,options.repeat)&&!options.confirmFull&&!options.dryRun)throw new Error("This run schedules "+count+" requests; pass --confirm-full to continue.");
 if(options.dryRun){console.log(JSON.stringify({version:benchmarkVersion,tasks:tasks.length,targets:targets.map(t=>({id:t.id,label:t.label||t.id,model:t.model,supportsImages:t.supportsImages===true,unsupportedImageTasks:t.supportsImages===true?0:tasks.filter(task=>task.fixture&&/\.(svg|png|jpe?g|webp)$/i.test(task.fixture)).length})),repeats:options.repeat,requests:count,fixtureTasksIncluded:tasks.filter(t=>t.fixtureRequired).length,fixtureTasksExcluded:benchmarkTasks.filter(t=>t.fixtureRequired&&!tasks.includes(t)).length,imageTasks:tasks.filter(t=>t.fixture&&/\.(svg|png|jpe?g|webp)$/i.test(t.fixture)).length},null,2));return;}
 const schedule=buildSchedule(tasks,targets,options.repeat);
 const out=options.out||"benchmark-results.jsonl";fs.mkdirSync(path.dirname(path.resolve(out)),{recursive:true});
 const stream=fs.createWriteStream(out,{flags:"w"});let n=0;
 try{
  for(const {target,task,repeat} of schedule){
   n++;const fixtureInfo=await fixtureMetadata(task);const base={benchmark:"Pongy Benchmark",version:benchmarkVersion,target:target.id,label:target.label||target.id,provider:target.provider||target.label||target.id,model:target.model,plan:target.plan||null,comparisonMode:target.comparisonMode||"product",...fixtureInfo,settings:{endpoint:publicEndpoint(target.baseUrl),protocol:target.protocol||"openai-compatible",temperature:target.temperature===undefined?0:target.temperature,maxTokens:target.maxTokens??(target.protocol==="anthropic-messages"?2048:null),maxTokensField:target.protocol==="anthropic-messages"?"max_tokens":target.maxTokensField||(target.maxTokens?"max_tokens":null),timeoutMs:options.timeout,delayMs:Number(target.delayMs??options.delay),region:target.region||null,supportsImages:target.supportsImages===true,reasoningLevel:target.reasoningLevel||null},taskId:task.id,category:task.category,repeat,startedAt:new Date().toISOString()};
   let unsupported=false;
   try{
    const result=await request(target,task,options.timeout);
    const row={...base,status:"ok",answer:result.answer,ttftMs:result.ttftMs,totalMs:result.totalMs,usage:result.usage,score:null,review:{correctness:null,completeness:null,instructionFollowing:null,clarity:null,usefulness:null},reference:task.reference};
    stream.write(JSON.stringify(row)+"\n");console.log("["+n+"/"+count+"] "+target.id+" "+task.id+" OK "+Math.round(result.totalMs)+"ms");
   }catch(error){const message=String(error&&error.message||error);unsupported=message.startsWith("unsupported_fixture:");const row={...base,status:unsupported?"unsupported":"error",error:message.slice(0,500),score:null};stream.write(JSON.stringify(row)+"\n");console.error("["+n+"/"+count+"] "+target.id+" "+task.id+" ERROR "+row.error);}
   const delay=Number(target.delayMs??options.delay);if(!unsupported&&delay>0)await new Promise(r=>setTimeout(r,delay));
  }
 }finally{await new Promise(resolve=>stream.end(resolve));}
 const rows=fs.readFileSync(out,"utf8").split(/\r?\n/).filter(Boolean).map(x=>{try{return JSON.parse(x)}catch{return null}}).filter(Boolean);
 const report={...summarize(rows),generatedAt:new Date().toISOString(),note:"Quality score remains null until blinded human review is completed."};
 fs.writeFileSync(options.report||"benchmark-report.json",JSON.stringify(report,null,2));
 console.log("Report written: "+(options.report||"benchmark-report.json"));
}
const help="Pongy Benchmark Runner 1.0\n"+
"  node benchmark/runner.mjs --targets benchmark/targets.local.json --limit 10 --repeat 1 --dry-run\n"+
"Options: --targets FILE --limit N --category CODE --id TASK_ID --repeat N --timeout MS --delay MS --out FILE --report FILE --confirm-full --dry-run\n";
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 try{const args=parseArgs(process.argv.slice(2));if(args.help)console.log(help);else await run(args);}
 catch(e){console.error(e.message);process.exitCode=1;}
}
