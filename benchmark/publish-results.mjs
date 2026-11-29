#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";

const boundedScore=value=>Number.isFinite(value)?Math.max(0,Math.min(100,value)):null;
const safeLatency=value=>Number.isFinite(value)&&value>=0?value:null;
const safeCount=value=>Number.isInteger(value)&&value>=0?value:0;
function buildMetrics(result){const reliability=result.reliability||{};return {successRate:boundedScore(result.successRate),reliability:{timeouts:safeCount(reliability.timeouts),rateLimits:safeCount(reliability.rateLimits),httpErrors:safeCount(reliability.httpErrors),emptyResponses:safeCount(reliability.emptyResponses),otherErrors:safeCount(reliability.otherErrors),failed:safeCount(reliability.failed),unsupportedTasks:safeCount(reliability.unsupportedTasks)},medianLatencyMs:safeLatency(result.medianLatencyMs),p95LatencyMs:safeLatency(result.p95LatencyMs),medianTtftMs:safeLatency(result.medianTtftMs),p95TtftMs:safeLatency(result.p95TtftMs)};}
function buildDimensionScores(result,dimensions){
 return Object.fromEntries(dimensions.map(d=>{const stat=result.dimensionScores?.[d.id]||{};return [d.id,{score:Number.isFinite(stat.score)?Math.max(0,Math.min(100,stat.score)):null,reviewedAnswers:safeCount(stat.reviewedAnswers)}];}));
}
function buildCategoryCoverage(result,categories){
 return Object.fromEntries(categories.map(category=>{
  const stats=result.categories?.[category.id]||{};
  const expectedTasks=Number.isFinite(stats.expectedTasks)?stats.expectedTasks:category.tasks||null;
  const coveragePct=Number.isFinite(stats.taskCoverage)?Math.max(0,Math.min(100,stats.taskCoverage)):null;
  return [category.id,{coveragePct,reviewedTasks:Number.isFinite(coveragePct)&&Number.isFinite(expectedTasks)?Math.round(expectedTasks*coveragePct/100):0,expectedTasks,fullyRepeated:Boolean(stats.fullyRepeated)}];
 }));
}
export function buildPublicResults(current,report){
 if(!current||!Array.isArray(current.models)||!Array.isArray(current.categories))throw new Error("Invalid public results template.");
 if(!report||!report.systems||typeof report.systems!=="object")throw new Error("Reviewed report must contain per-system results.");
 const models=current.models.map(model=>{
  const result=report.systems[model.id];
  if(!result)return model;
  if(result.comparisonMode&&result.comparisonMode!==(model.comparisonMode||"product"))throw new Error("Participant mode mismatch for "+model.id+"; use a distinct ID for each comparison mode.");
  const categoryScores={};
  for(const category of current.categories){
   const score=result.categories?.[category.id]?.score;
   categoryScores[category.id]=boundedScore(score);
  }
  const complete=Boolean(result.allCategoriesScored)&&Number.isFinite(result.qualityScore)&&current.categories.every(c=>Number.isFinite(categoryScores[c.id]));
  return {
   ...model,
   modelVersion:result.model||null,
   plan:result.plan||null,
   comparisonMode:result.comparisonMode||"product",
   settings:result.settings||null,
   runStartedAt:result.runStartedAt||null,
   runLastStartedAt:result.runLastStartedAt||null,
   score:complete?boundedScore(result.qualityScore):null,
   quality:complete?boundedScore(result.qualityScore):null,
   categoryScores,
   dimensionScores:buildDimensionScores(result,current.dimensions||[]),
   categoryCoverage:buildCategoryCoverage(result,current.categories),
   metrics:buildMetrics(result),
   attempts:safeCount(result.attempts),
   status:complete?"tested-complete":"tested-partial"
  };
 });
 const known=new Set(current.models.map(m=>m.id));
 const extra=[];
 for(const [id,result] of Object.entries(report.systems)){
  if(known.has(id))continue;
  if(result.comparisonMode!=="model"||!result.model)throw new Error("Unknown participant in report: "+id);
  const categoryScores=Object.fromEntries(current.categories.map(c=>[c.id,boundedScore(result.categories?.[c.id]?.score)]));
  const complete=Boolean(result.allCategoriesScored)&&Number.isFinite(result.qualityScore)&&current.categories.every(c=>Number.isFinite(categoryScores[c.id]));
  extra.push({id,name:result.label||result.model,org:result.provider||"Не указано",kind:"Базовая модель",status:complete?"tested-complete":"tested-partial",detail:"Сравнение точной базовой модели по зафиксированной версии.",modelVersion:result.model,plan:result.plan||null,comparisonMode:"model",settings:result.settings||null,runStartedAt:result.runStartedAt||null,runLastStartedAt:result.runLastStartedAt||null,score:complete?boundedScore(result.qualityScore):null,quality:complete?boundedScore(result.qualityScore):null,categoryScores,dimensionScores:buildDimensionScores(result,current.dimensions||[]),categoryCoverage:buildCategoryCoverage(result,current.categories),metrics:buildMetrics(result),attempts:safeCount(result.attempts)});
 }
 models.push(...extra);
 const tested=models.filter(m=>m.status==="tested-complete"||m.status==="tested-partial");
 return {...current,taskCount:report.taskCount||current.taskCount||null,runnableTaskCount:report.runnableTaskCount||current.runnableTaskCount||null,fixtureTaskCount:report.fixtureTaskCount??current.fixtureTaskCount??null,excludedFixtureTasks:report.excludedFixtureTasks??current.excludedFixtureTasks??null,status:tested.length?"results-reviewed":"pilot",asOf:report.generatedAt||new Date().toISOString(),runs:tested.reduce((n,m)=>n+safeCount(m.attempts),0),overallScore:null,models};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const [reportFile="benchmark-report.reviewed.json",outputFile="benchmark/public-results.json",flag]=process.argv.slice(2);
 if(flag!=="--confirm-publish")throw new Error("Publishing requires explicit --confirm-publish.");
 const report=JSON.parse(fs.readFileSync(reportFile,"utf8"));
 const current=JSON.parse(fs.readFileSync(outputFile,"utf8"));
 const updated=buildPublicResults(current,report);
 fs.writeFileSync(outputFile,JSON.stringify(updated,null,2)+"\n");
 console.log("Public results updated: "+outputFile);
 console.log("Complete participant scores: "+updated.models.filter(m=>Number.isFinite(m.score)).length);
}
