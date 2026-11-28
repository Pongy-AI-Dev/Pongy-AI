#!/usr/bin/env node
import fs from "node:fs";
import crypto from "node:crypto";
import {benchmarkTasks} from "./dataset.mjs";

const input=process.argv[2]||"benchmark-results.jsonl";
const output=process.argv[3]||"blind-review.jsonl";
const keyFile=process.argv[4]||"benchmark-blind-key.json";
if(!fs.existsSync(input))throw new Error("Results file not found: "+input);
const sourceBytes=fs.readFileSync(input),sourceHash=crypto.createHash("sha256").update(sourceBytes).digest("hex");
const rows=sourceBytes.toString("utf8").split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));
const targets=[...new Set(rows.map(r=>r.target))].filter(Boolean).sort();
let key;
if(fs.existsSync(keyFile)){
 key=JSON.parse(fs.readFileSync(keyFile,"utf8"));
 if(key.sourceHash!==sourceHash)throw new Error("Existing blind key belongs to a different source run; use a new key file.");
 const existing=Object.values(key.mapping||{}).sort();
 if(existing.length!==targets.length||existing.some((id,i)=>id!==targets[i]))throw new Error("Existing blind key belongs to a different target set; use a new key file.");
}else{
 const shuffled=[...targets];
 for(let i=shuffled.length-1;i>0;i--){const j=crypto.randomInt(i+1);[shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];}
 key={createdAt:new Date().toISOString(),sourceHash,mapping:{},targetMetadata:{}};
 shuffled.forEach((id,i)=>{key.mapping["Model-"+String(i+1).padStart(2,"0")]=id;const sample=rows.find(row=>row.target===id)||{};key.targetMetadata[id]={label:sample.label||id,provider:sample.provider||null,model:sample.model||null,plan:sample.plan||null,comparisonMode:sample.comparisonMode||"product",settings:sample.settings||null};});
 }
key.targetMetadata=key.targetMetadata||{};
for(const id of targets){const sample=rows.find(row=>row.target===id)||{};key.targetMetadata[id]={...(key.targetMetadata[id]||{}),label:sample.label||id,provider:sample.provider||null,model:sample.model||null,plan:sample.plan||null,comparisonMode:sample.comparisonMode||"product",settings:sample.settings||null};}
const reverse=Object.fromEntries(Object.entries(key.mapping).map(([label,id])=>[id,label]));
const byId=new Map(benchmarkTasks.map(t=>[t.id,t]));
const review=rows.map(row=>{
 const task=byId.get(row.taskId);
 return {blindId:reverse[row.target]||"Unknown",taskId:row.taskId,category:row.category,repeat:row.repeat,status:row.status,prompt:task?.prompt||"",fixture:task?.fixture||null,fixtureSha256:row.fixtureSha256||null,fixtureRepresentationSha256:row.fixtureRepresentationSha256||null,fixtureFormat:row.fixtureFormat||null,fixtureRepresentation:row.fixtureRepresentation||null,answer:row.answer||"",review:{correctness:null,completeness:null,instructionFollowing:null,clarity:null,usefulness:null}};
});
for(let i=review.length-1;i>0;i--){const j=crypto.randomInt(i+1);[review[i],review[j]]=[review[j],review[i]];}
fs.writeFileSync(output,review.map(x=>JSON.stringify(x)).join("\n")+"\n");
fs.writeFileSync(keyFile,JSON.stringify(key,null,2),{mode:0o600});
fs.chmodSync(keyFile,0o600);
console.log("Blind review file: "+output);
console.log("Private mapping key: "+keyFile+" (do not publish or commit)");
