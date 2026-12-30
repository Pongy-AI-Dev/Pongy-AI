import test from "node:test";
import fs from "node:fs";
import assert from "node:assert/strict";
import {normalizeMmluProRow,extractMultipleChoice,summarizeMmluPro} from "../benchmark/external-suite.mjs";
const externalSnapshot=JSON.parse(fs.readFileSync(new URL("../benchmark/external/leaderboards.json",import.meta.url),"utf8"));
test("MMLU-Pro rows map to an objective answer key without exposing it in the prompt",()=>{
 const task=normalizeMmluProRow({question_id:17,question:"Which value is prime?",options:["9","15","17","21"],answer_index:2,answer:"C"});
 assert.equal(task.id,"MMLU-PRO-17");assert.equal(task.expectedChoice,"C");assert.match(task.prompt,/\(C\) 17/);assert.equal(task.sourceDataset,"TIGER-Lab/MMLU-Pro");assert.equal(task.prompt.includes("expectedChoice"),false);
});
test("MMLU-Pro importer rejects rows without an answer key",()=>assert.throws(()=>normalizeMmluProRow({question:"Question",options:["A","B"]}),/Unsupported/));
test("choice extraction handles standard answer formats",()=>{assert.equal(extractMultipleChoice("The answer is (C)."),"C");assert.equal(extractMultipleChoice("Reasoning\nAnswer: B"),"B");assert.equal(extractMultipleChoice("Not sure."),null);});
test("objective accuracy ignores failed requests",()=>{const r=summarizeMmluPro([{target:"p",model:"standard",status:"ok",correct:true},{target:"p",model:"standard",status:"ok",correct:false},{target:"p",model:"standard",status:"error"}])[0];assert.equal(r.attempts,3);assert.equal(r.successful,2);assert.equal(r.failed,1);assert.equal(r.accuracy,50);});

test("OpenRouter usage snapshot is dated, attributed and separate from quality scores",()=>{
 const row=externalSnapshot.benchmarks.find(item=>item.id==="openrouter-usage-weekly");
 assert.ok(row);assert.equal(row.kind,"usage");assert.equal(row.snapshotDate,"2026-12-28");assert.equal(row.sourceLicense,"CC BY 4.0");
 assert.match(row.attribution,/Source: OpenRouter .*2026-12-28.*CC BY 4\.0/);assert.match(row.scale,/не оценка качества/);assert.match(row.methodNote,/не точность/);
 assert.equal(row.results[0].model,"DeepSeek V4.1 Flash 1214");assert.equal(row.results[0].score,125);assert.equal(row.results[0].status,"+3%");
 assert.equal(row.results.length,7);assert.match(externalSnapshot.policy,/Usage\/adoption indicators/);
});
