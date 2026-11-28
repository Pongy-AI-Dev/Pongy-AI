#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {targetsFrom,request,needsConfirmation} from "./runner.mjs";
const DATASET="TIGER-Lab/MMLU-Pro";
const CACHE="benchmark/external-cache/mmlu-pro.jsonl";
export function normalizeMmluProRow(row){
 const question=String(row?.question||"").trim(),options=Array.isArray(row?.options)?row.options.map(String):[],index=Number(row?.answer_index);
 if(!question||options.length<2||!Number.isInteger(index)||index<0||index>=options.length)throw new Error("Unsupported MMLU-Pro row shape.");
 const expectedChoice=String.fromCharCode(65+index);
 const choices=options.map((option,i)=>"("+String.fromCharCode(65+i)+") "+option).join("\n");
 return {id:"MMLU-PRO-"+String(row.question_id??"unknown"),category:"MMLU_PRO",prompt:"Answer the multiple-choice question. Select exactly one option and finish with 'Answer: X'.\n\nQuestion: "+question+"\n\nChoices:\n"+choices+"\n\nAnswer:",expectedChoice,sourceQuestionId:row.question_id??null,sourceDataset:DATASET};
}
export function extractMultipleChoice(answer){
 const text=String(answer||"").trim(),patterns=[/(?:final\s+)?answer\s*(?:is|:|=)?\s*[([]?([A-J])[)\].]?/ig,/(?:^|\n)\s*[([]?([A-J])[)\].]?\s*(?:$|\n)/g];
 for(const pattern of patterns){let match,last=null;while((match=pattern.exec(text)))last=match;if(last)return last[1].toUpperCase();}
 return null;
}
export async function importMmluPro({fetchImpl=fetch,limit=100,offset=0}={}){
 if(!Number.isInteger(limit)||limit<1||limit>12032||!Number.isInteger(offset)||offset<0)throw new Error("Invalid MMLU-Pro limit or offset.");
 const infoResponse=await fetchImpl("https://huggingface.co/api/datasets/"+DATASET);
 if(!infoResponse.ok)throw new Error("Could not retrieve MMLU-Pro dataset revision: HTTP "+infoResponse.status);
 const info=await infoResponse.json(),revision=String(info.sha||"");
 if(!/^[a-f0-9]{7,64}$/i.test(revision))throw new Error("MMLU-Pro dataset revision could not be pinned.");
 const tasks=[];
 for(let cursor=0;cursor<limit;cursor+=100){
  const url=new URL("https://datasets-server.huggingface.co/rows");
  for(const [key,value] of Object.entries({dataset:DATASET,config:"default",split:"test",offset:offset+cursor,length:Math.min(100,limit-cursor),revision}))url.searchParams.set(key,String(value));
  const response=await fetchImpl(url);if(!response.ok)throw new Error("MMLU-Pro rows request failed: HTTP "+response.status);
  const payload=await response.json();if(!Array.isArray(payload.rows)||!payload.rows.length)break;
  for(const item of payload.rows)tasks.push(normalizeMmluProRow(item.row||item));
  if(payload.rows.length<Math.min(100,limit-cursor))break;
 }
 const verifyResponse=await fetchImpl("https://huggingface.co/api/datasets/"+DATASET);if(!verifyResponse.ok)throw new Error("Could not verify the MMLU-Pro revision after import.");const verify=await verifyResponse.json();if(verify.sha!==revision)throw new Error("MMLU-Pro changed during import; retry to obtain a consistent pinned snapshot.");
 return {dataset:DATASET,revision,split:"test",license:"MIT",source:"https://huggingface.co/datasets/TIGER-Lab/MMLU-Pro",importedAt:new Date().toISOString(),offset,requested:limit,imported:tasks.length,tasks};
}
export function summarizeMmluPro(rows){
 const map=new Map();
 for(const row of rows){const g=map.get(row.target)||{target:row.target,model:row.model,attempts:0,successful:0,correct:0,failed:0};g.attempts++;if(row.status==="ok"){g.successful++;if(row.correct)g.correct++;}else g.failed++;map.set(row.target,g);}
 return [...map.values()].map(g=>({...g,accuracy:g.successful?g.correct/g.successful*100:null}));
}
export async function runMmluPro({tasksFile=CACHE,targetsFile="benchmark/targets.pongy.example.json",limit=100,repeat=1,timeout=120000,delay=3200,out="benchmark-external-results.jsonl",report="benchmark-external-report.json",dryRun=false,confirmFull=false,targetLoader=targetsFrom,requestImpl=request}={}){
 if(!fs.existsSync(tasksFile))throw new Error("MMLU-Pro cache missing; import the dataset first.");
 const tasks=fs.readFileSync(tasksFile,"utf8").split(/\r?\n/).filter(Boolean).map(JSON.parse).slice(0,limit);
 if(!tasks.length||tasks.some(t=>t.sourceDataset!==DATASET||!t.expectedChoice))throw new Error("MMLU-Pro cache failed provenance validation.");
 const targets=targetLoader(targetsFile,!dryRun),count=tasks.length*targets.length*repeat;
 if(count>50000)throw new Error("Run exceeds the 50000-request safety limit.");
 if(needsConfirmation(tasks.length,targets.length,repeat)&&!confirmFull&&!dryRun)throw new Error("Run schedules "+count+" requests; pass --confirm-full.");
 if(dryRun)return {dataset:"MMLU-Pro",tasks:tasks.length,targets:targets.map(t=>t.id),repeat,requests:count};
 const manifest=JSON.parse(fs.readFileSync(tasksFile.replace(/\.jsonl$/,".manifest.json"),"utf8")),stream=fs.createWriteStream(out,{flags:"w"}),rows=[];
 try{
  for(const task of tasks)for(let r=1;r<=repeat;r++)for(const target of targets){
   const base={benchmark:"Pongy Benchmark External",dataset:"MMLU-Pro",datasetRevision:manifest.revision,target:target.id,provider:target.provider||"Pongy AI",model:target.model,reasoningLevel:target.reasoningLevel||null,taskId:task.id,sourceQuestionId:task.sourceQuestionId,category:task.category,repeat:r,startedAt:new Date().toISOString()};
   try{const result=await requestImpl(target,task,timeout),choice=extractMultipleChoice(result.answer),row={...base,status:"ok",answer:result.answer,predictedChoice:choice,expectedChoice:task.expectedChoice,correct:choice===task.expectedChoice,ttftMs:result.ttftMs,totalMs:result.totalMs,usage:result.usage};rows.push(row);stream.write(JSON.stringify(row)+"\n");}
   catch(error){const row={...base,status:"error",error:String(error?.message||error).slice(0,500)};rows.push(row);stream.write(JSON.stringify(row)+"\n");}
   const wait=Number(target.delayMs??delay);if(wait>0)await new Promise(resolve=>setTimeout(resolve,wait));
  }
 }finally{await new Promise(resolve=>stream.end(resolve));}
 const summary={benchmark:"Pongy Benchmark External",dataset:"MMLU-Pro",datasetRevision:manifest.revision,generatedAt:new Date().toISOString(),tasks:tasks.length,repeats:repeat,systems:summarizeMmluPro(rows),note:"Exact-choice accuracy on the imported upstream test split. External provider leaderboard scores are never copied into Pongy results."};
 fs.writeFileSync(report,JSON.stringify(summary,null,2)+"\n");return summary;
}
function cli(argv){const out={};for(let i=0;i<argv.length;i++){const a=argv[i];if(["--import","--run","--dry-run","--confirm-full","--help"].includes(a)){out[a.slice(2).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]=true;continue;}if(!a.startsWith("--"))throw new Error("Unknown argument "+a);const k=a.slice(2).replace(/-([a-z])/g,(_,c)=>c.toUpperCase()),v=argv[++i];if(v===undefined||v.startsWith("--"))throw new Error("Missing value for "+a);out[k]=["limit","offset","repeat","timeout","delay"].includes(k)?Number(v):v;}return out;}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 try{
  const a=cli(process.argv.slice(2));
  if(a.help)console.log("node benchmark/external-suite.mjs --import --limit 100\nnode benchmark/external-suite.mjs --run --limit 100 --dry-run\nnode benchmark/external-suite.mjs --run --limit 100 --confirm-full");
  else if(a.import){const result=await importMmluPro(a);fs.mkdirSync(path.dirname(CACHE),{recursive:true});fs.writeFileSync(CACHE,result.tasks.map(t=>JSON.stringify(t)).join("\n")+"\n");fs.writeFileSync(CACHE.replace(/\.jsonl$/,".manifest.json"),JSON.stringify({...result,tasks:undefined},null,2)+"\n");console.log("Imported "+result.imported+" MMLU-Pro tasks at revision "+result.revision);}
  else if(a.run)console.log(JSON.stringify(await runMmluPro(a),null,2));
  else throw new Error("Specify --import or --run.");
 }catch(error){console.error(error.message);process.exitCode=1;}
}
