import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {benchmarkTasks,categoryWeights} from "../benchmark/dataset.mjs";
import {parseArgs,summarize,needsConfirmation,buildSchedule} from "../benchmark/runner.mjs";
import {mergeReviews} from "../benchmark/merge-reviews.mjs";
import {buildPublicResults} from "../benchmark/publish-results.mjs";
test("500 unique tasks",()=>{assert.equal(benchmarkTasks.length,500);assert.equal(new Set(benchmarkTasks.map(x=>x.id)).size,500);assert.equal(new Set(benchmarkTasks.map(x=>x.prompt)).size,500,"every task prompt must be distinct");});
test("product API example pins documented model IDs and explicit image support",()=>{const targets=JSON.parse(fs.readFileSync(new URL("../benchmark/targets.example.json",import.meta.url),"utf8"));const byId=Object.fromEntries(targets.map(t=>[t.id,t]));assert.equal(byId.chatgpt.model,"gpt-6.2-sol");assert.equal(byId.gemini.model,"gemini-4-hydrogen");assert.equal(byId.claude.model,"claude-sonnet-5-5");assert.equal(byId.deepseek.model,"deepseek-flash");assert.equal(byId.deepseek.baseUrl,"https://api.deepseek.com");for(const id of ["chatgpt","gemini","claude","deepseek"])assert.equal(byId[id].supportsImages,true);assert.equal(byId.pongy.supportsImages,false);assert.ok(targets.every(t=>t.model!=="SET_EXACT_MODEL_ID"));});
test("category distribution and weights",()=>{
 const counts=Object.fromEntries(Object.keys(categoryWeights).map(k=>[k,benchmarkTasks.filter(t=>t.category===k).length]));
 assert.deepEqual(counts,{LOG:60,MAT:60,COD:60,FACT:50,EDU:50,INST:50,DOC:50,IMG:40,LANG:40,ROB:40});
 assert.equal(Object.values(categoryWeights).reduce((a,b)=>a+b,0),100);
});
test("CLI arguments",()=>{const a=parseArgs(["--repeat","2","--limit","5","--dry-run"]);assert.equal(a.repeat,2);assert.equal(a.limit,5);assert.equal(a.dryRun,true);assert.throws(()=>parseArgs(["--repeet","2"]),/Unknown option/);assert.throws(()=>parseArgs(["--repeat","0"]),/Invalid value/);});
test("no overall score with incomplete category coverage",()=>{
 const r=summarize([{target:"alpha",category:"MAT",taskId:benchmarkTasks.find(t=>t.category==="MAT").id,repeat:1,status:"ok",totalMs:100,review:{correctness:5,completeness:5,instructionFollowing:5,clarity:5,usefulness:5}},{target:"alpha",category:"MAT",taskId:benchmarkTasks.find(t=>t.category==="MAT").id,repeat:1,status:"error",score:null}]);
 assert.equal(r.qualityScore,null);assert.equal(r.successRate,50);assert.equal(r.categories.MAT.completed,1);assert.equal(r.categories.MAT.score,100);
});

test("large request batches require explicit confirmation",()=>{assert.equal(needsConfirmation(10,5,3),true);assert.equal(needsConfirmation(10,1,3),false);});

import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import {fileURLToPath} from "node:url";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
test("public benchmark page and assets exist",()=>{
 for(const file of ["public/benchmark.html","public/benchmark.css","public/benchmark.js","benchmark/public-results.json","benchmark/METHODOLOGY.md","benchmark/targets.models.example.json"])assert.equal(fs.existsSync(path.join(root,file)),true,file);
 const html=fs.readFileSync(path.join(root,"public/benchmark.html"),"utf8");
 assert.match(html,/id="leaderboard"/);assert.match(html,/id="categories"/);assert.match(html,/id="scoring"/);
 assert.match(html,/id="categoryComparison"/);assert.match(html,/id="dimensionComparison"/);assert.match(html,/id="method"/);
 assert.match(html,/50 заданий по документам и 40 по изображениям/);
 assert.match(html,/общие синтетические файлы/);
 assert.match(html,/benchmark\.css/);assert.match(html,/benchmark\.js/);
});
test("public leaderboard contains candidate systems but no fabricated scores",()=>{
 const data=JSON.parse(fs.readFileSync(path.join(root,"benchmark/public-results.json"),"utf8"));
 assert.deepEqual(data.models.filter(x=>x.comparisonMode==="product").map(x=>x.id),["pongy","chatgpt","gemini","claude","deepseek"]);
 assert.ok(data.models.filter(x=>x.comparisonMode==="product").every(x=>x.kind==="Сервис · API"));
 assert.deepEqual(data.models.filter(x=>x.comparisonMode==="model").map(x=>x.id),["openai-gpt-6.2-sol","google-gemini-3.8-flash","google-gemini-3.1-pro","anthropic-claude-opus-5.5","anthropic-claude-sonnet-5.5","deepseek-v4-pro","deepseek-v4.1-flash","deepseek-v4.1-flash-1214-openrouter-free"]);
 assert.equal(data.overallScore,null);assert.equal(data.runs,0);
 assert.equal(data.taskCount,500);
 assert.equal(data.runnableTaskCount,500);
 assert.equal(data.excludedFixtureTasks,0);
 assert.equal(data.fixtureTaskCount,90);
 assert.equal(data.documentTaskCount,50);
 assert.equal(data.imageTaskCount,40);
 assert.equal(data.categories.length,10);
 assert.equal(data.categories.reduce((n,x)=>n+x.weight,0),100);
 assert.equal(data.dimensions.reduce((n,x)=>n+x.weight,0),100);
 assert.ok(data.models.every(x=>x.score===undefined||x.score===null));
 assert.ok(data.models.filter(x=>x.comparisonMode==="product").every(x=>x.modelVersion===null&&x.plan===null));assert.ok(data.models.filter(x=>x.comparisonMode==="model").every(x=>typeof x.modelVersion==="string"&&(x.plan==="API"||(x.id==="deepseek-v4.1-flash-1214-openrouter-free"&&x.plan==="Free route"))));
 assert.ok(data.models.every(x=>x.score===null));
 assert.ok(data.models.every(x=>Object.keys(x.categoryScores).length===10&&Object.values(x.categoryScores).every(v=>v===null)));
 assert.ok(data.models.every(x=>Object.keys(x.dimensionScores).length===5&&Object.values(x.dimensionScores).every(v=>v.score===null&&v.reviewedAnswers===0)));
 assert.ok(data.categories.every(x=>typeof x.description==="string"&&x.description.length>20));
 assert.equal(data.methodology,"/benchmark/methodology.md");
});
test("server exposes public benchmark data and methodology routes",()=>{
 const server=fs.readFileSync(path.join(root,"server.js"),"utf8");
 assert.match(server,/app\.get\('\/benchmark'/);
 assert.match(server,/app\.get\('\/benchmark\/public-results\.json'/);
 assert.match(server,/app\.get\('\/benchmark\/methodology\.md'/);
 assert.match(server,/app\.get\('\/benchmark\/external\/leaderboards\.json'/);
});

test("public scoring dimensions match the evaluator's equal-weight formula",()=>{
 const data=JSON.parse(fs.readFileSync(path.join(root,"benchmark/public-results.json"),"utf8"));
 assert.ok(data.dimensions.every(x=>x.weight===20));
});
test("public task bank route is registered",()=>{
 const server=fs.readFileSync(path.join(root,"server.js"),"utf8");
 assert.match(server,/benchmark\/tasks\.json/);
});
test("document and image fixture tasks are independent and backed by real files",()=>{
 const docs=benchmarkTasks.filter(t=>t.category==="DOC"),images=benchmarkTasks.filter(t=>t.category==="IMG");
 assert.equal(docs.length,50);assert.equal(images.length,40);
 assert.equal(new Set(docs.map(t=>t.prompt)).size,50);
 assert.equal(new Set(images.map(t=>t.prompt)).size,40);
 assert.ok([...docs,...images].every(t=>t.fixtureRequired&&typeof t.fixture==="string"));
 assert.ok([...docs,...images].every(t=>!/pongy/i.test(t.prompt)));
 for(const task of [...docs,...images])assert.equal(fs.existsSync(path.join(root,"benchmark/fixtures",task.fixture)),true,task.fixture);
 for(const file of ["docs/contract-summary.txt","docs/project-checklist.txt","docs/monthly-costs.txt"])assert.equal(fs.existsSync(path.join(root,"benchmark/fixtures",file)),true,file);
});
test("all raster fixtures decode as real PNG images",async()=>{
 for(const file of ["signup-bars.png","visits-line.png","category-bars.png","table-grid.png","receipt-lines.png"]){
  const image=await sharp(fs.readFileSync(path.join(root,"benchmark/fixtures/images",file))).metadata();
  assert.equal(image.format,"png",file);assert.ok(image.width>=96&&image.height>=72,file);
 }
});
test("PDF and Office fixtures have valid container signatures and canonical sidecars",()=>{
 const pdf=fs.readFileSync(path.join(root,"benchmark/fixtures/docs/contract-summary.pdf"));
 const docx=fs.readFileSync(path.join(root,"benchmark/fixtures/docs/project-checklist.docx"));
 const xlsx=fs.readFileSync(path.join(root,"benchmark/fixtures/docs/monthly-costs.xlsx"));
 assert.equal(pdf.subarray(0,8).toString("ascii"),"%PDF-1.4");
 for(const archive of [docx,xlsx])assert.equal(archive.subarray(0,4).toString("hex"),"504b0304");
 assert.match(fs.readFileSync(path.join(root,"benchmark/fixtures/docs/contract-summary.txt"),"utf8"),/Monthly fee: EUR 240/);
 assert.match(fs.readFileSync(path.join(root,"benchmark/fixtures/docs/project-checklist.txt"),"utf8"),/Morgan Lee/);
 assert.match(fs.readFileSync(path.join(root,"benchmark/fixtures/docs/monthly-costs.txt"),"utf8"),/Events/);
});
test("runner loads shared fixtures and uses provider-specific image payloads",()=>{
 const runner=fs.readFileSync(path.join(root,"benchmark/runner.mjs"),"utf8");
 assert.match(runner,/function loadFixture/);
 assert.match(runner,/supportsImages!==true/);
 assert.match(runner,/image_url:\{url:"data:"\+fixture\.mime\+";base64,"\+fixture\.data\}\}/);
 assert.match(runner,/media_type:fixture\.mime/);
 assert.doesNotMatch(runner,/tasks=tasks\.filter\(t=>!t\.fixtureRequired\)/);
});

test("summaries keep participant scores separate",()=>{
 const review=value=>({correctness:value,completeness:value,instructionFollowing:value,clarity:value,usefulness:value});
 const rows=[
  {target:"alpha",label:"Alpha",model:"alpha-v1",category:"MAT",taskId:"PB1-MAT-001",repeat:1,status:"ok",totalMs:100,review:review(5)},
  {target:"beta",label:"Beta",model:"beta-v1",category:"MAT",taskId:"PB1-MAT-001",repeat:1,status:"ok",totalMs:200,review:review(0)}
 ];
 const result=summarize(rows);
 assert.equal(result.systemCount,2);
 assert.equal(result.fixtureTaskCount,90);
 assert.equal(result.runnableTaskCount,500);
 assert.equal(result.systems.alpha.categories.MAT.score,100);
 assert.equal(result.systems.beta.categories.MAT.score,0);
 assert.equal(result.qualityScore,null);
 assert.equal(result.systems.alpha.allCategoriesScored,false);
});
test("blind review merge averages close scores and restores target only locally",()=>{
 const task=benchmarkTasks.find(t=>t.id==="PB1-MAT-001");
 const make=(correctness)=>({blindId:"Model-01",taskId:task.id,category:"MAT",repeat:1,status:"ok",prompt:task.prompt,review:{correctness,completeness:4,instructionFollowing:4,clarity:4,usefulness:4}});
 const merged=mergeReviews([make(4)],[make(5)],{"Model-01":"target-a"});
 assert.equal(merged[0].target,"target-a");
 assert.equal(merged[0].review.correctness,4.5);
 assert.equal(merged[0].reviewers,2);
});
test("blind review merge requires adjudication for large disagreement",()=>{
 const task=benchmarkTasks.find(t=>t.id==="PB1-MAT-001");
 const make=(correctness)=>({blindId:"Model-01",taskId:task.id,category:"MAT",repeat:1,status:"ok",prompt:task.prompt,review:{correctness,completeness:4,instructionFollowing:4,clarity:4,usefulness:4}});
 assert.throws(()=>mergeReviews([make(1)],[make(5)],{"Model-01":"target-a"}),/Third reviewer required/);
 const resolved=mergeReviews([make(1)],[make(5)],{"Model-01":"target-a"},[make(3)]);
 assert.equal(resolved[0].review.correctness,3);
 assert.equal(resolved[0].reviewers,3);
});

test("public publisher exposes partial categories but never invents overall scores",()=>{
 const current={status:"pilot",asOf:null,runs:0,overallScore:null,categories:[{id:"MAT"},{id:"LOG"}],models:[{id:"alpha",score:null,categoryScores:{MAT:null,LOG:null},modelVersion:null,plan:null},{id:"beta",score:null,categoryScores:{MAT:null,LOG:null}}]};
 const report={generatedAt:"2026-11-28T20:00:00.000Z",systems:{alpha:{model:"alpha-v1",plan:"Free",comparisonMode:"product",allCategoriesScored:false,qualityScore:null,successRate:98,medianLatencyMs:900,attempts:60,categories:{MAT:{score:82},LOG:{score:null}}}}};
 const out=buildPublicResults(current,report);
 assert.equal(out.models[0].modelVersion,"alpha-v1");
 assert.equal(out.models[0].plan,"Free");
 assert.equal(out.models[0].categoryScores.MAT,82);
 assert.equal(out.models[0].score,null);
 assert.equal(out.models[1].score,null);
 assert.equal(out.overallScore,null);
 assert.equal(out.runs,60);
});
test("public publisher rejects unknown participants",()=>{
 const current={models:[{id:"alpha"}],categories:[]};
 assert.throws(()=>buildPublicResults(current,{systems:{other:{}}}),/Unknown participant/);
});

test("public publisher adds exact model-level entries only from reviewed model runs",()=>{
 const current={models:[{id:"pongy",comparisonMode:"product"}],categories:[{id:"MAT"}],overallScore:null};
 const report={systems:{"openai-gpt-model":{label:"GPT exact model",provider:"OpenAI",model:"provider-pinned-model-id",plan:"API",comparisonMode:"model",allCategoriesScored:false,qualityScore:null,successRate:99,medianLatencyMs:800,attempts:30,categories:{MAT:{score:75}}}}};
 const out=buildPublicResults(current,report);
 const model=out.models.find(x=>x.id==="openai-gpt-model");
 assert.equal(model.comparisonMode,"model");
 assert.equal(model.modelVersion,"provider-pinned-model-id");
 assert.equal(model.org,"OpenAI");
 assert.equal(model.categoryScores.MAT,75);
 assert.equal(model.score,null);
});

test("blind review export hides timing, errors, provider identity and references",()=>{
 const blind=fs.readFileSync(path.join(root,"benchmark/blind-review.mjs"),"utf8");
 assert.doesNotMatch(blind,/totalMs:row\.totalMs/);
 assert.doesNotMatch(blind,/ttftMs:row\.ttftMs/);
 assert.doesNotMatch(blind,/error:row\.error/);
 assert.doesNotMatch(blind,/reference:row\.reference/);
 assert.doesNotMatch(blind,/target:row\.target/);
 assert.match(blind,/crypto\.randomInt/);
});
test("summary ignores unrecognized task IDs and duplicate repeat numbers",()=>{
 const result=summarize([
  {target:"alpha",category:"MAT",taskId:"NOT-A-BENCHMARK-TASK",repeat:1,status:"ok",review:{correctness:5,completeness:5,instructionFollowing:5,clarity:5,usefulness:5}},
  {target:"alpha",category:"MAT",taskId:"PB1-MAT-001",repeat:1,status:"ok",review:{correctness:5,completeness:5,instructionFollowing:5,clarity:5,usefulness:5}},
  {target:"alpha",category:"MAT",taskId:"PB1-MAT-001",repeat:1,status:"ok",review:{correctness:0,completeness:0,instructionFollowing:0,clarity:0,usefulness:0}}
 ]);
 assert.equal(result.systems.alpha.categories.MAT.taskCoverage,100/60);
 assert.equal(result.systems.alpha.categories.MAT.score,100);
});

test("public publisher includes real metrics for newly compared base models",()=>{
 const current={status:"pilot",asOf:null,runs:0,overallScore:null,categories:[{id:"MAT"}],dimensions:[{id:"correctness"},{id:"completeness"},{id:"instructionFollowing"},{id:"clarity"},{id:"usefulness"}],models:[]};
 const report={generatedAt:"2026-11-28T20:00:00.000Z",systems:{
  "gpt-exact-id":{label:"GPT exact model",provider:"OpenAI",model:"gpt-exact-id",comparisonMode:"model",allCategoriesScored:false,qualityScore:null,successRate:99,medianLatencyMs:800,p95LatencyMs:1400,medianTtftMs:300,p95TtftMs:500,attempts:60,dimensionScores:{correctness:{score:92,reviewedAnswers:12}},categories:{MAT:{score:88,taskCoverage:25,expectedTasks:40,fullyRepeated:false}}}
 }};
 const out=buildPublicResults(current,report);
 assert.equal(out.models.length,1);
 assert.equal(out.models[0].comparisonMode,"model");
 assert.equal(out.models[0].categoryScores.MAT,88);
 assert.equal(out.models[0].categoryCoverage.MAT.reviewedTasks,10);
 assert.equal(out.models[0].categoryCoverage.MAT.expectedTasks,40);
 assert.equal(out.models[0].categoryCoverage.MAT.fullyRepeated,false);
 assert.equal(out.models[0].dimensionScores.correctness.score,92);
 assert.equal(out.models[0].dimensionScores.correctness.reviewedAnswers,12);
 assert.equal(out.models[0].dimensionScores.completeness.score,null);
 assert.equal(out.models[0].metrics.p95LatencyMs,1400);
 assert.equal(out.models[0].attempts,60);
 assert.equal(out.models[0].score,null);
});

test("publisher rejects a product/model ID collision",()=>{
 const current={models:[{id:"chatgpt",comparisonMode:"product"}],categories:[]};
 const report={systems:{chatgpt:{comparisonMode:"model",model:"model-v1"}}};
 assert.throws(()=>buildPublicResults(current,report),/Participant mode mismatch/);
});
test("blind review export strips identifying performance metadata",()=>{
 const source=fs.readFileSync(path.join(root,"benchmark/blind-review.mjs"),"utf8");
 assert.doesNotMatch(source,/startedAt:row\.startedAt/);
 assert.doesNotMatch(source,/totalMs:row\.totalMs/);
 assert.doesNotMatch(source,/error:row\.error/);
 assert.match(source,/crypto\.randomInt/);
});
test("benchmark page exposes separate product and base-model modes",()=>{
 const html=fs.readFileSync(path.join(root,"public/benchmark.html"),"utf8");
 assert.match(html,/data-mode="product"/);
 assert.match(html,/data-mode="model"/);
 const js=fs.readFileSync(path.join(root,"public/benchmark.js"),"utf8");
 assert.match(js,/selectedMode/);
 assert.match(js,/visibleModels/);
});

test("base-model target template maps to public candidate IDs",()=>{
 const targets=JSON.parse(fs.readFileSync(path.join(root,"benchmark/targets.models.example.json"),"utf8"));
 const data=JSON.parse(fs.readFileSync(path.join(root,"benchmark/public-results.json"),"utf8"));
 assert.deepEqual(targets.map(x=>x.id),data.models.filter(x=>x.comparisonMode==="model").map(x=>x.id));
 assert.ok(targets.every(x=>x.comparisonMode==="model"&&typeof x.model==="string"&&x.model!=="SET_EXACT_MODEL_ID"));assert.deepEqual(targets.map(x=>x.model),data.models.filter(x=>x.comparisonMode==="model").map(x=>x.modelVersion));
});

test("fixture coverage is explicit and all task rows have a declared execution path",()=>{
 const fixtureTasks=benchmarkTasks.filter(task=>task.fixtureRequired);
 const textTasks=benchmarkTasks.filter(task=>!task.fixtureRequired);
 assert.equal(fixtureTasks.length,90);
 assert.equal(textTasks.length,410);
 assert.deepEqual([...new Set(fixtureTasks.map(task=>task.category))].sort(),["DOC","IMG"]);
});

test("overall score requires three distinct reviewed repeats for every task",()=>{
 const rows=benchmarkTasks.flatMap(task=>[1,2,3].map(repeat=>({target:"alpha",taskId:task.id,category:task.category,repeat,status:"ok",review:{correctness:5,completeness:5,instructionFollowing:5,clarity:5,usefulness:5}})));
 const result=summarize(rows);
 assert.equal(result.allCategoriesScored,true);
 assert.equal(result.qualityScore,100);
 assert.equal(result.categories.LOG.fullyRepeated,true);
 assert.equal(result.categories.DOC.fullyRepeated,true);
});

test("Overview places Benchmark under Tests instead of the sidebar",()=>{
 const html=fs.readFileSync(path.join(root,"public/index.html"),"utf8");
 const app=fs.readFileSync(path.join(root,"public/app.js"),"utf8");
 assert.doesNotMatch(html,/benchmarkNavLink/);
 assert.match(app,/overviewTestsTitle/);
  assert.match(app,/overviewReviewsTitle/);
 assert.match(app,/https:\/\/pongy-ai\.devs\.surf\/reviews/);
  assert.match(app,/overviewVibeTitle/);
 assert.match(app,/https:\/\/vibewm\.dev\/p\/pongy-ai-1fd2nu/);
 assert.match(app,/href="\/benchmark"/);
 assert.match(app,/overviewErrorsTitle/);
 assert.match(app,/href="\/healthz"/);
});
test("public task route strips reference answers",()=>{
 const server=fs.readFileSync(path.join(root,"server.js"),"utf8");
 assert.match(server,/benchmarkTasks\.map\(\(\{reference,\.\.\.task\}\)=>task\)/);
});

test("runner supports configurable output token fields",()=>{
 const runner=fs.readFileSync(path.join(root,"benchmark/runner.mjs"),"utf8");
 assert.match(runner,/target\.maxTokensField==="max_completion_tokens"\?"max_completion_tokens":"max_tokens"/);
 assert.match(runner,/max_tokens:target\.maxTokens\|\|2048/);
});

test("example target matrices use the same output budget",()=>{
 for(const file of ["targets.example.json","targets.models.example.json"]){
  const targets=JSON.parse(fs.readFileSync(path.join(root,"benchmark",file),"utf8"));
  assert.ok(targets.every(target=>target.maxTokens===2048));
  assert.ok(targets.every(target=>!target.maxTokensField||target.maxTokensField==="max_completion_tokens"));
 }
});

test("scoring rejects fractional or out-of-range rubric values",()=>{
 const task=benchmarkTasks.find(x=>x.category==="MAT");
 const base={target:"alpha",category:"MAT",taskId:task.id,repeat:1,status:"ok",review:{correctness:5,completeness:5,instructionFollowing:5,clarity:5,usefulness:5}};
 const averaged={...base,review:{...base.review,correctness:4.5}};
 const invalidFraction={...base,review:{...base.review,correctness:4.3}};
 const outOfRange={...base,review:{...base.review,correctness:6}};
 assert.equal(summarize([averaged]).systems.alpha.categories.MAT.score,98);
 assert.equal(summarize([invalidFraction]).systems.alpha.categories.MAT.score,null);
 assert.equal(summarize([outOfRange]).systems.alpha.categories.MAT.score,null);
});

test("per-system rubric dimensions are averaged separately from categories",()=>{
 const task=benchmarkTasks.find(x=>x.category==="MAT");
 const row={target:"alpha",category:"MAT",taskId:task.id,repeat:1,status:"ok",review:{correctness:5,completeness:4,instructionFollowing:3,clarity:2,usefulness:1}};
 const result=summarize([row]).systems.alpha;
 assert.deepEqual(result.dimensionScores,{
  correctness:{score:100,reviewedAnswers:1},
  completeness:{score:80,reviewedAnswers:1},
  instructionFollowing:{score:60,reviewedAnswers:1},
  clarity:{score:40,reviewedAnswers:1},
  usefulness:{score:20,reviewedAnswers:1}
 });
});

test("review merge rejects altered task prompts and category labels",()=>{
 const task=benchmarkTasks.find(x=>x.category==="MAT");
 const row={blindId:"Model-01",taskId:task.id,category:"MAT",repeat:1,status:"ok",prompt:task.prompt,answer:"answer",review:{correctness:4,completeness:4,instructionFollowing:4,clarity:4,usefulness:4}};
 const mapping={"Model-01":"alpha"};
 assert.throws(()=>mergeReviews([{...row,prompt:"changed prompt"}],[{...row,prompt:"changed prompt"}],mapping),/does not match the benchmark task bank/);
 assert.throws(()=>mergeReviews([{...row,category:"LOG"}],[{...row,category:"LOG"}],mapping),/does not match the benchmark task bank/);
});

test("target configuration rejects invalid token and temperature settings",()=>{
 const runner=fs.readFileSync(path.join(root,"benchmark/runner.mjs"),"utf8");
 assert.match(runner,/Invalid maxTokens/);
 assert.match(runner,/Unsupported maxTokensField/);
 assert.match(runner,/Invalid temperature/);
});

test("benchmark result regions announce updates to assistive technology",()=>{
 const html=fs.readFileSync(path.join(root,"public/benchmark.html"),"utf8");
 assert.match(html,/id="selectedCount" aria-live="polite"/);
 assert.match(html,/id="comparisonRows" aria-live="polite"/);
 assert.match(html,/<th>Ошибки<\/th>/);
 assert.match(html,/id="categoryComparison" class="category-comparison-list" aria-live="polite"/);
 assert.match(html,/id="dimensionComparison" class="dimension-comparison-list" aria-live="polite"/);
});

test("public publisher bounds untrusted score and metric values",()=>{
 const current={models:[{id:"alpha",comparisonMode:"product"}],categories:[{id:"MAT",tasks:60}],dimensions:[{id:"correctness"}]};
 const report={systems:{alpha:{comparisonMode:"product",allCategoriesScored:true,qualityScore:999,attempts:-4,successRate:120,medianLatencyMs:-10,categories:{MAT:{score:999,taskCoverage:300,expectedTasks:60,fullyRepeated:true}},dimensionScores:{correctness:{score:-5,reviewedAnswers:-2}}}}};
 const out=buildPublicResults(current,report).models[0];
 assert.equal(out.score,100);
 assert.equal(out.categoryScores.MAT,100);
 assert.equal(out.metrics.successRate,100);
 assert.equal(out.metrics.medianLatencyMs,null);
 assert.equal(out.attempts,0);
 assert.equal(out.dimensionScores.correctness.score,0);
 assert.equal(out.dimensionScores.correctness.reviewedAnswers,0);
 assert.equal(out.categoryCoverage.MAT.coveragePct,100);
});

test("request schedule interleaves participants with deterministic rotation",()=>{
 const tasks=[{id:"A"},{id:"B"}],targets=[{id:"one"},{id:"two"},{id:"three"}];
 const schedule=buildSchedule(tasks,targets,2);
 assert.equal(schedule.length,12);
 assert.deepEqual(schedule.slice(0,3).map(x=>x.target.id),["one","two","three"]);
 assert.deepEqual(schedule.slice(3,6).map(x=>x.target.id),["two","three","one"]);
 assert.deepEqual(schedule.slice(6,9).map(x=>x.target.id),["two","three","one"]);
 assert.deepEqual(schedule.slice(9,12).map(x=>x.target.id),["three","one","two"]);
 assert.equal(new Set(schedule.map(x=>x.task.id+"|"+x.target.id+"|"+x.repeat)).size,12);
});

test("publisher marks missing overall quality as partial even when coverage flags are set",()=>{
 const current={models:[{id:"alpha",comparisonMode:"product"}],categories:[{id:"MAT",tasks:1}],dimensions:[]};
 const report={systems:{alpha:{comparisonMode:"product",allCategoriesScored:true,qualityScore:null,categories:{MAT:{score:90,taskCoverage:100,fullyRepeated:true}},attempts:3}}};
 const out=buildPublicResults(current,report).models[0];
 assert.equal(out.score,null);
 assert.equal(out.status,"tested-partial");
});

test("dimension averages ignore duplicate and unknown task attempts",()=>{
 const task=benchmarkTasks.find(x=>x.category==="MAT");
 const row={target:"alpha",category:"MAT",taskId:task.id,repeat:1,status:"ok",review:{correctness:5,completeness:5,instructionFollowing:5,clarity:5,usefulness:5}};
 const duplicate={...row,review:{...row.review,correctness:0}};
 const unknown={...row,taskId:"NOT-A-TASK"};
 const result=summarize([row,duplicate,unknown]).systems.alpha;
 assert.equal(result.dimensionScores.correctness.score,100);
 assert.equal(result.dimensionScores.correctness.reviewedAnswers,1);
});

test("per-target reports retain reproducibility settings and timestamps",()=>{
 const task=benchmarkTasks.find(x=>x.category==="MAT");
 const row={target:"alpha",category:"MAT",taskId:task.id,repeat:1,status:"ok",startedAt:"2026-11-29T10:00:00.000Z",settings:{endpoint:"https://api.example.test/v1",protocol:"openai-compatible",temperature:0,maxTokens:2048,timeoutMs:120000,delayMs:3200,region:"eu"},review:{correctness:5,completeness:5,instructionFollowing:5,clarity:5,usefulness:5}};
 const result=summarize([row]).systems.alpha;
 assert.deepEqual(result.settings,row.settings);
 assert.equal(result.runStartedAt,row.startedAt);
 assert.equal(result.runLastStartedAt,row.startedAt);
});

test("run settings stay hidden from reviewers and are restored after blind merge",()=>{
 const blind=fs.readFileSync(path.join(root,"benchmark/blind-review.mjs"),"utf8");
 const merge=fs.readFileSync(path.join(root,"benchmark/merge-reviews.mjs"),"utf8");
 assert.match(blind,/settings:sample\.settings\|\|null/);
 assert.doesNotMatch(blind,/settings:row\.settings/);
 assert.match(merge,/settings:meta\.settings\|\|null/);
});
test("public results include reproducibility settings only after reviewed publication",()=>{
 const current={models:[{id:"alpha",comparisonMode:"product"}],categories:[],dimensions:[]};
 const settings={endpoint:"https://api.example.test/v1",protocol:"openai-compatible",temperature:0,maxTokens:2048,timeoutMs:120000,delayMs:3200,region:"eu"};
 const out=buildPublicResults(current,{systems:{alpha:{comparisonMode:"product",settings,runStartedAt:"2026-11-29T10:00:00.000Z",runLastStartedAt:"2026-11-29T10:05:00.000Z"}}}).models[0];
 assert.deepEqual(out.settings,settings);
 assert.equal(out.runStartedAt,"2026-11-29T10:00:00.000Z");
 assert.equal(out.runLastStartedAt,"2026-11-29T10:05:00.000Z");
});

test("public run metadata strips URL query strings, fragments and credentials",()=>{
 const runner=fs.readFileSync(path.join(root,"benchmark/runner.mjs"),"utf8");
 assert.match(runner,/url\.search=""/);
 assert.match(runner,/url\.hash=""/);
 assert.match(runner,/url\.username=""/);
 assert.match(runner,/Unsafe baseUrl/);
});

test("target request pacing must be a non-negative integer",()=>{
 const runner=fs.readFileSync(path.join(root,"benchmark/runner.mjs"),"utf8");
 assert.match(runner,/Invalid delayMs/);
});

test("request schedule has a hard allocation safety limit",()=>{
 assert.throws(()=>buildSchedule(Array.from({length:500},(_,i)=>({id:String(i)})),[{id:"a"},{id:"b"}],51),/50000-request safety limit/);
});

test("Anthropic and OpenAI-compatible requests share temperature defaults",()=>{
 const runner=fs.readFileSync(path.join(root,"benchmark/runner.mjs"),"utf8");
 assert.match(runner,/anthropic\?\{model:target\.model,max_tokens:target\.maxTokens\|\|2048,stream:true,temperature:Number\.isFinite\(target\.temperature\)\?target\.temperature:0/);
 assert.match(runner,/if\(target\.temperature===null\|\|target\.temperature===false\)delete payload\.temperature/);
});

test("blind review mapping key is tied to one immutable source run",()=>{
 const blind=fs.readFileSync(path.join(root,"benchmark/blind-review.mjs"),"utf8");
 assert.match(blind,/sourceHash=crypto\.createHash\("sha256"\)/);
 assert.match(blind,/key\.sourceHash!==sourceHash/);
});
test("reports reject mixed model versions or run settings",()=>{
 const task=benchmarkTasks.find(x=>x.category==="MAT");
 const base={target:"alpha",label:"Alpha",provider:"Provider",model:"model-v1",plan:"API",comparisonMode:"product",settings:{temperature:0},category:"MAT",taskId:task.id,repeat:1,status:"ok",review:{correctness:5,completeness:5,instructionFollowing:5,clarity:5,usefulness:5}};
 assert.throws(()=>summarize([{...base},{...base,model:"model-v2",taskId:benchmarkTasks.find(x=>x.category==="MAT"&&x.id!==task.id).id}]),/different model versions or run settings/);
});

test("reliability classifier separates timeouts, rate limits, HTTP and empty responses",()=>{
 const task=benchmarkTasks.find(x=>x.category==="MAT");
 const base={target:"alpha",category:"MAT",taskId:task.id,repeat:1,status:"error"};
 const result=summarize([
  {...base,error:"This operation was aborted"},
  {...base,taskId:benchmarkTasks.find(x=>x.category==="MAT"&&x.id!==task.id).id,error:"HTTP 429: rate limit"},
  {...base,taskId:benchmarkTasks.find(x=>x.category==="MAT"&&x.id!==task.id&&x.id!==benchmarkTasks.find(x=>x.category==="MAT").id).id,error:"HTTP 503: unavailable"},
  {...base,taskId:benchmarkTasks.find(x=>x.category==="MAT"&&x.id!=="PB1-MAT-001"&&x.id!=="PB1-MAT-002"&&x.id!=="PB1-MAT-003").id,error:"Empty response stream."}
 ]).systems.alpha.reliability;
 assert.equal(result.timeouts,1);
 assert.equal(result.rateLimits,1);
 assert.equal(result.httpErrors,1);
 assert.equal(result.emptyResponses,1);
 assert.equal(result.failed,4);
});

test("public results publisher preserves task coverage counts",()=>{
 const current={models:[],categories:[],taskCount:500,runnableTaskCount:500,excludedFixtureTasks:0,fixtureTaskCount:90};
 const out=buildPublicResults(current,{systems:{},taskCount:500,runnableTaskCount:500,excludedFixtureTasks:0,fixtureTaskCount:90});
 assert.equal(out.taskCount,500);
 assert.equal(out.runnableTaskCount,500);
 assert.equal(out.excludedFixtureTasks,0);
 assert.equal(out.fixtureTaskCount,90);
});

test("fixture metadata records original file hash and delivered representation",()=>{
 const runner=fs.readFileSync(path.join(root,"benchmark/runner.mjs"),"utf8");
 assert.match(runner,/fixtureSha256:crypto\.createHash\("sha256"\)/);
 assert.match(runner,/fixtureRepresentationSha256:crypto\.createHash\("sha256"\)/);
 assert.match(runner,/fixtureRepresentation/);
 assert.match(runner,/normalized source text/i);
 assert.match(runner,/sharp\(source\)\.png\(\)\.toBuffer\(\)/);
});
test("unsupported image capabilities are not counted as API failures",()=>{
 const task=benchmarkTasks.find(x=>x.category==="IMG");
 const result=summarize([{target:"alpha",category:task.category,taskId:task.id,repeat:1,status:"unsupported",error:"unsupported_fixture: target is not configured for image input."}]).systems.alpha;
 assert.equal(result.failed,0);
 assert.equal(result.unsupported,1);
 assert.equal(result.reliability.unsupportedTasks,1);
 assert.equal(result.successRate,null);
});

test("blind merge verifies original PDF and normalized text checksums",()=>{
 const task=benchmarkTasks.find(x=>x.category==="DOC"&&x.fixture.endsWith(".pdf"));
 const sourcePath=path.join(root,"benchmark/fixtures",task.fixture),sidecarPath=sourcePath.replace(/\.pdf$/i,".txt");
 const hash=file=>crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
 const row={blindId:"Model-01",taskId:task.id,category:task.category,repeat:1,status:"ok",prompt:task.prompt,fixture:task.fixture,fixtureSha256:hash(sourcePath),fixtureRepresentationSha256:hash(sidecarPath),fixtureFormat:"pdf",fixtureRepresentation:"normalized-text",answer:"answer",review:{correctness:4,completeness:4,instructionFollowing:4,clarity:4,usefulness:4}};
 const merged=mergeReviews([row],[row],{"Model-01":"alpha"});
 assert.equal(merged[0].fixtureSha256,row.fixtureSha256);
 assert.equal(merged[0].fixtureRepresentationSha256,row.fixtureRepresentationSha256);
 assert.throws(()=>mergeReviews([{...row,fixtureRepresentationSha256:"wrong"}],[{...row,fixtureRepresentationSha256:"wrong"}],{"Model-01":"alpha"}),/Fixture representation checksum mismatch/);
});

test("blind review packets carry both fixture checksums and merge verifies them",()=>{
 const blind=fs.readFileSync(path.join(root,"benchmark/blind-review.mjs"),"utf8");
 const merge=fs.readFileSync(path.join(root,"benchmark/merge-reviews.mjs"),"utf8");
 assert.match(blind,/fixtureRepresentationSha256:row\.fixtureRepresentationSha256/);
 assert.match(merge,/Fixture representation checksum mismatch/);
});

test("unsupported image rows survive blind merge without quality scores",()=>{
 const task=benchmarkTasks.find(x=>x.category==="IMG"),fixturePath=path.join(root,"benchmark/fixtures",task.fixture);
 const hash=crypto.createHash("sha256").update(fs.readFileSync(fixturePath)).digest("hex");
 const row={blindId:"Model-01",taskId:task.id,category:task.category,repeat:1,status:"unsupported",prompt:task.prompt,fixture:task.fixture,fixtureSha256:hash,fixtureRepresentationSha256:hash,fixtureFormat:"png",fixtureRepresentation:"image",answer:"",review:{correctness:null,completeness:null,instructionFollowing:null,clarity:null,usefulness:null}};
 const merged=mergeReviews([row],[row],{"Model-01":"alpha"});
 assert.equal(merged[0].status,"unsupported");
 assert.ok(Object.values(merged[0].review).every(value=>value===null));
});

test("model catalogue separates verified candidates from benchmark results",()=>{
 const catalog=JSON.parse(fs.readFileSync(path.join(root,"benchmark/model-catalog.json"),"utf8"));
 assert.equal(catalog.models.length,89);
 assert.ok(catalog.models.every(model=>model.executionStatus==="catalogue_only"&&model.source));
 assert.ok(catalog.retiredAliases.some(alias=>alias.alias==="deepseek-chat / deepseek-reasoner"&&alias.status==="retired"));
 const deepseekPro=catalog.models.find(model=>model.id==="deepseek-v4-pro");assert.equal(deepseekPro.lifecycle,"active");assert.equal(deepseekPro.modelVersion,"deepseek-v4-pro");
});


test("external leaderboard snapshots remain separate and source-tracked",()=>{
 const file=path.join(root,"benchmark/external/leaderboards.json");
 const snapshot=JSON.parse(fs.readFileSync(file,"utf8"));
 assert.equal(snapshot.benchmarks.length,10);
 assert.equal(snapshot.snapshotDate,"2026-12-29");
 for(const benchmark of snapshot.benchmarks){
  assert.ok(benchmark.id&&benchmark.name&&benchmark.sourceUrl&&benchmark.snapshotDate);
  assert.ok(benchmark.metric&&benchmark.unit&&Array.isArray(benchmark.results));
  assert.ok(benchmark.pongyRun&&benchmark.pongyRunNote);
  assert.ok(benchmark.results.every(row=>typeof row.model==="string"&&Number.isFinite(row.score)&&typeof row.status==="string"));
 }
 const html=fs.readFileSync(path.join(root,"public/benchmark.html"),"utf8");
 const script=fs.readFileSync(path.join(root,"public/benchmark.js"),"utf8");
 assert.match(html,/id="externalBenchmarks"/);
 assert.match(html,/id="externalBenchmarkGrid"/);
 assert.match(script,/benchmark\/external\/leaderboards\.json/);
 assert.match(script,/renderExternalBenchmarks/);
 assert.match(script,/external-benchmark-date/);
 assert.match(script,/benchmark\.unit/);
});
