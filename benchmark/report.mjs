#!/usr/bin/env node
import fs from "node:fs";
import {summarize} from "./runner.mjs";
const input=process.argv[2]||"benchmark-results.reviewed.jsonl";
const output=process.argv[3]||"benchmark-report.reviewed.json";
if(!fs.existsSync(input))throw new Error("Reviewed results file not found: "+input);
const rows=fs.readFileSync(input,"utf8").split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));
const report={...summarize(rows),generatedAt:new Date().toISOString(),scoring:"Human-reviewed 0–5 rubric; overall score requires all 10 categories."};
fs.writeFileSync(output,JSON.stringify(report,null,2));
console.log("Reviewed report written: "+output);
