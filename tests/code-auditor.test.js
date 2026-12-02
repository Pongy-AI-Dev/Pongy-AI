import test from 'node:test';
import assert from 'node:assert/strict';
import {auditSourceFiles} from '../lib/code-auditor.js';
import {createTools} from '../lib/tools.js';

test('static auditor detects credentials without exposing their value',()=>{
  const secret='sk-'+('a'.repeat(32));
  const report=auditSourceFiles([{name:'src/config.js',content:'const apiKey = "'+secret+'";'}]);
  assert(report.findings.length>=1);
  assert.equal(report.findings[0].severity,'high');
  assert.equal(report.findings[0].code,'possible_generic_api_key');
  assert.equal(JSON.stringify(report).includes(secret),false);
  assert.equal(report.executed,false);
});

test('static auditor flags risky APIs as review items without matching unrelated exec methods',()=>{
  const report=auditSourceFiles([{name:'src/app.js',content:"import {spawnSync} from 'node:child_process';\neval(userInput);\ndatabase.exec(query);\nchild_process.exec(command);\nspawnSync(command);\nelement.innerHTML = value;"}]);
  assert(report.findings.some(f=>f.code==='dynamic_code'&&f.severity==='review'));
  assert(report.findings.some(f=>f.code==='unsafe_html'&&f.severity==='review'));
  const processFindings=report.findings.filter(f=>f.code==='shell_execution');
  assert.equal(processFindings.length,2);
  assert(processFindings.every(f=>f.severity==='review'));
});

test('complete project audit reports missing relative imports; partial audit is explicit',()=>{
  const files=[{name:'src/main.js',content:"import './missing.js';"}];
  const partial=auditSourceFiles(files);
  const complete=auditSourceFiles(files,{completeProject:true});
  assert.equal(partial.findings[0].severity,'info');
  assert.equal(complete.findings[0].severity,'info');
  assert.equal(complete.completeProject,true);
});

test('module audit ignores import-like text in comments, strings and template fixtures',()=>{
  const tick=String.fromCharCode(96);
  const content=["// import './missing-comment.js';", "const script = \"await import('./missing-string.js')\";", "const template = "+tick+"const {x}=await import('./missing-template.js');"+tick+";", "import './real-missing.js';"].join(String.fromCharCode(10));
  const report=auditSourceFiles([{name:'tests/fixture.test.js',content}]);
  const missing=report.findings.filter(f=>f.code==='unresolved_local_import');
  assert.equal(missing.length,1);
  assert.equal(missing[0].line,4);
});

test('auditor rejects traversal paths and reports duplicate paths case-insensitively',()=>{
  const report=auditSourceFiles([
    {name:'../outside.js',content:'x'},
    {name:'src/App.js',content:'export const x=1;'},
    {name:'src/app.js',content:'export const y=2;'}
  ]);
  assert(report.findings.some(f=>f.code==='invalid_file'));
  assert(report.findings.some(f=>f.code==='duplicate_path'));
});

test('auditor parses JSON and enforces bounded input',()=>{
  assert(auditSourceFiles([{name:'config.json',content:'{bad'}]).findings.some(f=>f.code==='invalid_json'));
  assert.throws(()=>auditSourceFiles(Array.from({length:1001},(_,i)=>({name:'f'+i+'.js',content:''}))),/1000/);
});

test('project audit tool scans only readable source attachments and emits a bounded public work-log event',async()=>{
 const events=[];
 const req={user:{id:1},body:{locale:'en',mode:'coding',messages:[{role:'user',content:'Audit this project'}]}};
 const files=[{id:'a',name:'src/main.js',text:"import './missing.js';\\nexport const ok = true;",analysisComplete:true}];
 const tools=createTools({req,config:{},getFiles:async()=>files,saveFile:async()=>{}});
 const result=await tools.runTool('audit_project',{}, {signal:new AbortController().signal,emit:async(name,data)=>events.push({name,data})});
 assert.equal(result.filesScanned,1);
 assert.equal(result.complete,true);
 assert.equal(result.executed,false);
 assert(events.some(e=>e.name==='work_log'&&e.data.type==='code_audit'));
 assert.equal(events.find(e=>e.name==='work_log'&&e.data.type==='code_audit').data.findings[0].code,'unresolved_local_import');
});

test('private environment files are flagged by name while the example template is allowed',()=>{
 const privateFile=auditSourceFiles([{name:'config/.env.production',content:'TOKEN=placeholder'}]);
 const example=auditSourceFiles([{name:'.env.example',content:'TOKEN='}]);
 assert(privateFile.findings.some(f=>f.code==='private_env_file'&&f.severity==='high'));
 assert(!example.findings.some(f=>f.code==='private_env_file'));
});

test('static auditor does not mistake a local animation spawn helper for process execution',()=>{
  const report=auditSourceFiles([{name:'public/effects.js',content:'function spawn(){ return {x: 1}; }\nspawn();'}]);
  assert.equal(report.findings.filter(f=>f.code==='shell_execution').length,0);
});

test('test-only credential-shaped fixtures are informational and values remain hidden',()=>{
  const report=auditSourceFiles([{name:'tests/auth.test.js',content:'const password = "fixture-password-value";'}]);
  assert.equal(report.findings[0].severity,'info');
  assert.equal(report.findings[0].code,'test_fixture_credential_assignment');
  assert.equal(JSON.stringify(report).includes('fixture-password-value'),false);
});


test('static auditor keeps test-only process and dynamic execution findings informational',()=>{
  const report=auditSourceFiles([{name:'tests/safety.test.js',content:"import {spawnSync} from 'node:child_process';\nspawnSync(process.execPath,['--version'],{shell:false});\neval('fixture');"}]);
  const findings=report.findings.filter(f=>['test_dynamic_code_fixture','test_process_execution'].includes(f.code));
  assert.deepEqual(findings.map(f=>f.code).sort(),['test_dynamic_code_fixture','test_process_execution']);
  assert(findings.every(f=>f.severity==='info'));
});


test('static auditor classifies empty resets and fixed icon helpers separately from unsafe HTML',()=>{
  const report=auditSourceFiles([{name:'public/ui.js',content:"icon.innerHTML = controlIcon('close');\nnode.innerHTML = '';\nunsafe.innerHTML = userInput;"}]);
  assert.equal(report.findings.filter(f=>f.code==='reviewed_html_assignment').length,2);
  assert.equal(report.findings.filter(f=>f.code==='unsafe_html').length,1);
});

test('test harness process launches are informational, not production shell vulnerabilities',()=>{
  const report=auditSourceFiles([{name:'tests/browser.test.js',content:"import {spawnSync} from 'node:child_process';\nspawnSync(process.execPath,['--version']);"}]);
  assert.equal(report.findings[0].severity,'info');
  assert.equal(report.findings[0].code,'test_process_execution');
});


test('static auditor recognises fixed Node and configured worker process launchers',()=>{
  const report=auditSourceFiles([{name:'lib/worker.js',content:"import {spawn} from 'node:child_process';\nspawn(process.execPath,['--check','worker.js'],{shell:false});"}]);
  assert.equal(report.findings[0].severity,'info');
  assert.equal(report.findings[0].code,'reviewed_process_execution');
});


test('static auditor recognises document.write only in a locked-down opaque-origin preview sandbox',()=>{
  const source="app.get('/preview-runner',(_req,res)=>res.set({'Content-Security-Policy':\"default-src 'none'; script-src 'unsafe-inline'; connect-src 'none'; sandbox allow-scripts\"}).send(\"addEventListener('message',function(e){if(e.source!==parent||!e.data||e.data.type!=='pongy-preview')return;document.write(e.data.html)})\"));";
  const report=auditSourceFiles([{name:'server.js',content:source}]);
  assert.equal(report.findings[0].severity,'info');
  assert.equal(report.findings[0].code,'sandboxed_preview_document_write');
});


test('static auditor classifies literal HTML templates and test-only sinks without hiding dynamic production sinks',()=>{
  const report=auditSourceFiles([{name:'public/ui.js',content:"host.innerHTML = '<span>Loading</span>';\nunsafe.innerHTML = userInput;"},{name:'tests/ui.cjs',content:"fixture.innerHTML = '<b>fixture</b>';"}]);
  assert.equal(report.findings.filter(f=>f.code==='reviewed_html_assignment').length,1);
  assert.equal(report.findings.filter(f=>f.code==='test_html_sink_fixture').length,1);
  assert.equal(report.findings.filter(f=>f.code==='unsafe_html').length,1);
});


test('static auditor checks every HTML sink on a shared source line',()=>{
  const report=auditSourceFiles([{name:'src/mixed.js',content:"safe.innerHTML = '<b>ok</b>'; unsafe.innerHTML = userInput;"}]);
  assert.equal(report.findings.filter(f=>f.code==='reviewed_html_assignment').length,1);
  assert.equal(report.findings.filter(f=>f.code==='unsafe_html').length,1);
});

test('static auditor accepts controlled SVG maps and escaped HTML templates but keeps raw user HTML visible',()=>{
  const report=auditSourceFiles([
    {name:'public/safe-ui.js',content:"const paths={tool:'M0 0'};icon.innerHTML='<svg><path d=\\\"'+(paths[kind]||paths.tool)+'\\\"/></svg>';host.innerHTML='<span>'+esc(tr('hello'))+'</span>';"},
    {name:'public/unsafe-ui.js',content:"host.innerHTML='<span>'+userInput+'</span>';"}
  ]);
  assert.equal(report.findings.filter(f=>f.code==='reviewed_html_assignment').length,2);
  assert.equal(report.findings.filter(f=>f.code==='unsafe_html').length,1);
});

test('static auditor does not silently truncate large source finding sets',()=>{
  const content=Array.from({length:240},()=> 'element.innerHTML = userInput;').join('\\n');
  const report=auditSourceFiles([{name:'src/many-sinks.js',content}]);
  assert.equal(report.findings.length,240);
  assert.equal(report.findingsTruncated,false);
  assert.equal(report.findingsLimit,2000);
});


test('static auditor keeps ambiguous test credentials visible for review without exposing values',()=>{
  const report=auditSourceFiles([{name:'tests/auth.test.js',content:'const password = "' + 'unmarked-secret-shaped-value' + '";'}]);
  assert.equal(report.findings[0].severity,'review');
  assert.equal(report.findings[0].code,'test_credential_needs_review');
  assert.equal(JSON.stringify(report).includes('unmarked-secret-shaped-value'),false);
});

test('static auditor does not suppress multiline dynamic HTML assignments',()=>{
  const report=auditSourceFiles([{name:'public/ui.js',content:'host.innerHTML =\n  userInput;'}]);
  assert.equal(report.findings[0].severity,'review');
  assert.equal(report.findings[0].code,'unsafe_html');
});

test('static auditor detects process launches through dynamic child_process imports',()=>{
  const report=auditSourceFiles([{name:'src/dynamic-process.js',content:"const cp=await import('node:child_process');\ncp.spawnSync(command);"}]);
  assert(report.findings.some(f=>f.code==='shell_execution'&&f.severity==='review'));
});
