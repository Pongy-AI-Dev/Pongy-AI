import test from "node:test";
import assert from "node:assert/strict";
import {normalizeMmluProRow,extractMultipleChoice,summarizeMmluPro} from "../benchmark/external-suite.mjs";
test("MMLU-Pro rows map to an objective answer key without exposing it in the prompt",()=>{
 const task=normalizeMmluProRow({question_id:17,question:"Which value is prime?",options:["9","15","17","21"],answer_index:2,answer:"C"});
 assert.equal(task.id,"MMLU-PRO-17");assert.equal(task.expectedChoice,"C");assert.match(task.prompt,/\(C\) 17/);assert.equal(task.sourceDataset,"TIGER-Lab/MMLU-Pro");assert.equal(task.prompt.includes("expectedChoice"),false);
});
test("MMLU-Pro importer rejects rows without an answer key",()=>assert.throws(()=>normalizeMmluProRow({question:"Question",options:["A","B"]}),/Unsupported/));
test("choice extraction handles standard answer formats",()=>{assert.equal(extractMultipleChoice("The answer is (C)."),"C");assert.equal(extractMultipleChoice("Reasoning\nAnswer: B"),"B");assert.equal(extractMultipleChoice("Not sure."),null);});
test("objective accuracy ignores failed requests",()=>{const r=summarizeMmluPro([{target:"p",model:"standard",status:"ok",correct:true},{target:"p",model:"standard",status:"ok",correct:false},{target:"p",model:"standard",status:"error"}])[0];assert.equal(r.attempts,3);assert.equal(r.successful,2);assert.equal(r.failed,1);assert.equal(r.accuracy,50);});
