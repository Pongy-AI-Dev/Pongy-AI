#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {benchmarkTasks} from "./dataset.mjs";
import crypto from "node:crypto";
import {extractSimplePdfText} from "./runner.mjs";
const taskById=new Map(benchmarkTasks.map(task=>[task.id,task]));

const fields=["correctness","completeness","instructionFollowing","clarity","usefulness"];
const keyOf=row=>[row.blindId,row.taskId,row.repeat].join("|");
function indexRows(rows,label){
 const map=new Map();
 for(const row of rows){if(!row.blindId||!row.taskId||!Number.isInteger(Number(row.repeat))||Number(row.repeat)<1)throw new Error(label+" contains an invalid blind ID, task ID, or repeat number.");if(!["ok","error","unsupported"].includes(row.status))throw new Error(label+" contains an invalid status.");const key=keyOf(row);if(map.has(key))throw new Error(label+" contains duplicate review row: "+key);map.set(key,row);}
 return map;
}
function validateScore(value,label){
 if(!Number.isInteger(value)||value<0||value>5)throw new Error(label+" must be an integer from 0 to 5.");
}
export function mergeReviews(first,second,mapping,third=null,targetMetadata={}){
 const a=indexRows(first,"Reviewer 1"),b=indexRows(second,"Reviewer 2"),c=third?indexRows(third,"Reviewer 3"):null;
 if(a.size!==b.size||[...a.keys()].some(k=>!b.has(k)))throw new Error("Reviewer files do not contain the same task rows.");
 if(c&&(c.size!==a.size||[...a.keys()].some(k=>!c.has(k))))throw new Error("Third-reviewer file does not match the other review files.");
 const reverse=Object.fromEntries(Object.entries(mapping||{}).map(([blindId,target])=>[blindId,target]));
 return [...a.entries()].map(([key,left])=>{
  const right=b.get(key),task=taskById.get(left.taskId);
  if(!task||task.category!==left.category||task.prompt!==left.prompt|| (task.fixture||null)!==(left.fixture||null))throw new Error("Review row does not match the benchmark task bank for "+key);
  if(task.fixture){const fixtureRoot=path.resolve("benchmark/fixtures"),fixturePath=path.resolve(fixtureRoot,task.fixture);if(!fixturePath.startsWith(fixtureRoot+path.sep)||!fs.existsSync(fixturePath))throw new Error("Missing canonical fixture for "+key);const fixtureHash=crypto.createHash("sha256").update(fs.readFileSync(fixturePath)).digest("hex");if(fixtureHash!==left.fixtureSha256||fixtureHash!==right.fixtureSha256)throw new Error("Fixture checksum mismatch for "+key);const ext=path.extname(fixturePath).toLowerCase(),sidecar=[".pdf",".docx",".xlsx"].includes(ext)?fixturePath.replace(/\.(pdf|docx|xlsx)$/i,".txt"):fixturePath;const representationBytes=fs.existsSync(sidecar)?fs.readFileSync(sidecar):ext===".pdf"?Buffer.from(extractSimplePdfText(fs.readFileSync(fixturePath)),"utf8"):fs.readFileSync(fixturePath);const representationHash=crypto.createHash("sha256").update(representationBytes).digest("hex");if(ext!==".svg"&&(representationHash!==left.fixtureRepresentationSha256||representationHash!==right.fixtureRepresentationSha256))throw new Error("Fixture representation checksum mismatch for "+key);}
  if(left.status!==right.status||left.category!==right.category||left.answer!==right.answer||left.prompt!==right.prompt||left.fixture!==right.fixture||left.fixtureSha256!==right.fixtureSha256||left.fixtureRepresentationSha256!==right.fixtureRepresentationSha256||left.fixtureFormat!==right.fixtureFormat||left.fixtureRepresentation!==right.fixtureRepresentation||left.blindId!==right.blindId)throw new Error("Reviewer rows differ in status, category, or answer for "+key);
  if(c&&(c.get(key).status!==left.status||c.get(key).category!==left.category||c.get(key).answer!==left.answer||c.get(key).prompt!==left.prompt||c.get(key).blindId!==left.blindId))throw new Error("Third reviewer row mismatch for "+key);
  const target=reverse[left.blindId],meta=targetMetadata?.[target]||{};
  const row={...left,target,label:meta.label||target,provider:meta.provider||null,model:meta.model||null,plan:meta.plan||null,comparisonMode:meta.comparisonMode||"product",settings:meta.settings||null};
  if(!row.target)throw new Error("Blind key is missing mapping for "+left.blindId);
  if(left.status!=="ok"){row.review=Object.fromEntries(fields.map(f=>[f,null]));return row;}
  row.review={};
  let adjudicated=false;
  for(const field of fields){
   validateScore(left.review?.[field],"Reviewer 1 "+field);
   validateScore(right.review?.[field],"Reviewer 2 "+field);
   const x=left.review[field],y=right.review[field];
   if(Math.abs(x-y)>1){
    if(!c)throw new Error("Third reviewer required for "+key+" / "+field+" (difference > 1).");
    const z=c.get(key).review?.[field];validateScore(z,"Reviewer 3 "+field);row.review[field]=z;adjudicated=true;
   }else row.review[field]=(x+y)/2;
  }
  row.reviewers=adjudicated?3:2;
  return row;
 });
}
function readJsonl(file){return fs.readFileSync(file,"utf8").split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const [firstFile,secondFile,keyFile,outputFile="benchmark-results.reviewed.jsonl",thirdFile]=process.argv.slice(2);
 if(!firstFile||!secondFile||!keyFile)throw new Error("Usage: node benchmark/merge-reviews.mjs reviewer-1.jsonl reviewer-2.jsonl benchmark-blind-key.json [output.jsonl] [reviewer-3.jsonl]");
 const key=JSON.parse(fs.readFileSync(keyFile,"utf8"));
 const rows=mergeReviews(readJsonl(firstFile),readJsonl(secondFile),key.mapping,thirdFile?readJsonl(thirdFile):null,key.targetMetadata);
 fs.writeFileSync(outputFile,rows.map(row=>JSON.stringify(row)).join("\n")+"\n");
 console.log("Merged reviewed results: "+outputFile);
}
