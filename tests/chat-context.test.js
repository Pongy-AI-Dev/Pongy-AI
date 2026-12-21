import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const sandbox={};
sandbox.globalThis=sandbox;
vm.runInNewContext(fs.readFileSync('public/chat-context.js','utf8'),sandbox);
vm.runInNewContext(fs.readFileSync('public/chat-title.js','utf8'),sandbox);
const buildHistory=sandbox.PongyChatContext.buildHistory;
const makeChatTitle=sandbox.PongyChatTitle;
const plain=value=>JSON.parse(JSON.stringify(value));

test('failed assistant turns are omitted but original user prompts stay in history',()=>{
 const history=[
  {role:'user',text:'Earlier successful question'},
  {role:'assistant',text:'Earlier successful answer'},
  {role:'user',text:'OLD_REQUEST_1: generate a long report'},
  {role:'assistant',text:'',meta:{id:'err-1',error:true,recoveryCode:'AI_UNAVAILABLE'}},
  {role:'user',text:'OLD_REQUEST_2: build a presentation'},
  {role:'assistant',text:'Partial deck draft',meta:{id:'err-2',interrupted:true,recoveryCode:'RESPONSE_INTERRUPTED'}},
 ];
 const result=plain(buildHistory(history,{continuation:false}));
 assert.deepEqual(result.map(m=>m.content),['Earlier successful question','Earlier successful answer','OLD_REQUEST_1: generate a long report','OLD_REQUEST_2: build a presentation']);
 assert.deepEqual(result.map(m=>m.role),['user','assistant','user','user']);
});
test('a new request follows complete history without orphaned failed user turns',()=>{
 const history=[
  {role:'user',text:'Old request 1'},
  {role:'assistant',text:'Old response 1'},
  {role:'user',text:'Old request 2'},
  {role:'assistant',text:'',meta:{id:'failed',error:true}},
 ];
 const messages=plain(buildHistory(history,{})).concat([{role:'user',content:'NEW_REQUEST_3: explain a different topic'}]);
 assert.deepEqual(messages.map(m=>m.content),['Old request 1','Old response 1','Old request 2','NEW_REQUEST_3: explain a different topic']);
 assert.deepEqual(messages.map(m=>m.role),['user','assistant','user','user']);
});
test('continuation keeps the interrupted task and earlier user context',()=>{
 const history=[
  {role:'user',text:'OLD_REQUEST_1: make a report'},
  {role:'assistant',text:'',meta:{id:'old-error',error:true}},
  {role:'user',text:'CURRENT_REQUEST_2: write a coding example',mode:'coding'},
  {role:'assistant',text:'const answer = ',meta:{id:'current-partial',interrupted:true,recoveryCode:'RESPONSE_INTERRUPTED'},attachments:[{id:'old-image'}]},
 ];
 const result=plain(buildHistory(history,{continuation:true,continuationId:'current-partial'}));
 assert.deepEqual(result.map(m=>m.content),['OLD_REQUEST_1: make a report','CURRENT_REQUEST_2: write a coding example','const answer = ']);
 assert.deepEqual(result.map(m=>m.role),['user','user','assistant']);
 assert.equal(result[1].mode,'coding');
 assert.deepEqual(result[1].attachments,[]);
});
test('a stale continuation ID does not resurrect an unrelated interrupted request',()=>{
 const history=[
  {role:'user',text:'OLD_REQUEST: restore the old project'},
  {role:'assistant',text:'partial old result',meta:{id:'old-partial',interrupted:true}},
  {role:'user',text:'NEW_REQUEST: calculate something else'},
 ];
 const result=plain(buildHistory(history,{continuation:true,continuationId:'missing-id'}));
 assert.deepEqual(result.map(m=>m.content),['OLD_REQUEST: restore the old project','NEW_REQUEST: calculate something else']);
 assert.deepEqual(result.map(m=>m.role),['user','user']);
});
test('complete successful history and current attachments are kept intact',()=>{
 const history=[
  {role:'user',text:'Review this image',attachments:[{id:'image-1'}]},
  {role:'assistant',text:'The image shows a chart.'},
  {role:'user',text:'Compare the two values',mode:'coding',attachments:[{id:'file-2'}]},
 ];
 const result=plain(buildHistory(history,{}));
 assert.equal(result.length,3);
 assert.deepEqual(result[0].attachments,['image-1']);
 assert.equal(result[2].mode,'coding');
 assert.deepEqual(result[2].attachments,['file-2']);
});
test('unsent drafts never enter provider conversation history',()=>{
 const history=[
  {role:'user',text:'A request that was sent'},
  {role:'assistant',text:'A complete answer'},
  {role:'user',text:'A draft that was never sent',delivery:'not_sent'},
 ];
 const result=plain(buildHistory(history,{}));
 assert.deepEqual(result.map(m=>m.content),['A request that was sent','A complete answer']);
});


test('a failed no-output turn keeps the exact user request available for retry',()=>{
 const history=[{role:'user',text:'Write my programming language'},{role:'assistant',text:'',meta:{id:'failed',error:true,recoveryCode:'AI_UNAVAILABLE'}}];
 const result=plain(buildHistory(history,{}));
 assert.deepEqual(result.map(m=>m.content),['Write my programming language']);
 assert.equal(sandbox.PongyChatContext.resolveContinueIntent('Продолжи',history,{}).kind,'retry_required');
});
test('a typed Continue resumes the last recoverable partial response only',()=>{
 const history=[{role:'user',text:'Write the SQL migration',mode:'coding',extensions:[{id:'db-skill',kind:'skills'}]},{role:'assistant',text:'ALTER TABLE ',meta:{id:'partial-2',interrupted:true,smart:true}}];
 const intent=plain(sandbox.PongyChatContext.resolveContinueIntent('Продолжи',history,{}));
 assert.equal(intent.kind,'continue');assert.equal(intent.continuation,true);assert.equal(intent.continuationId,'partial-2');assert.equal(intent.mode,'coding');assert.equal(intent.smart,true);
});
test('a typed Continue after a no-output failure requests retry instead of reviving an older task',()=>{
 const history=[{role:'user',text:'Older task'},{role:'assistant',text:'Older successful answer'},{role:'user',text:'LATEST_TASK: make a presentation'},{role:'assistant',text:'Error: unavailable',meta:{id:'failed-3',error:true,recoveryCode:'AI_UNAVAILABLE'}}];
 const intent=plain(sandbox.PongyChatContext.resolveContinueIntent('Continue',history,{}));
 assert.equal(intent.kind,'retry_required');assert.equal(intent.recoveryCode,'AI_UNAVAILABLE');
});
test('a typed Continue after a successful answer remains a normal follow-up',()=>{
 const history=[{role:'user',text:'Explain the water cycle'},{role:'assistant',text:'Water evaporates, condenses and falls as precipitation.',meta:{id:'complete',error:false,interrupted:false}}];
 assert.equal(sandbox.PongyChatContext.resolveContinueIntent('Continue',history,{}),null);
});
test('non-exact requests are never silently converted into continuations',()=>{
 const history=[{role:'user',text:'Write a script'},{role:'assistant',text:'partial',meta:{id:'partial',interrupted:true}}];
 assert.equal(sandbox.PongyChatContext.resolveContinueIntent('Continue by adding error handling',history,{}),null);
});

test('provider history keeps the newest 150 valid turns rather than silently dropping the recent context',()=>{
 const history=[];for(let i=0;i<180;i++){history.push({role:'user',text:'user-'+i},{role:'assistant',text:'assistant-'+i});}
 const result=plain(buildHistory(history,{}));
 assert.equal(result.length,150);
 assert.equal(result[0].content,'user-105');
 assert.equal(result.at(-1).content,'assistant-179');
});

test('provider history keeps the newest 150 valid turns rather than silently dropping recent context',()=>{
 const history=[];for(let i=0;i<180;i++){history.push({role:'user',text:'user-'+i},{role:'assistant',text:'assistant-'+i});}
 const result=plain(buildHistory(history,{}));
 assert.equal(result.length,150);
 assert.equal(result[0].content,'user-105');
 assert.equal(result.at(-1).content,'assistant-179');
});
test('chat titles become useful labels and do not remain on the new-dialog placeholder',()=>{
 const title=makeChatTitle('Создай Python-компилятор с проверкой синтаксиса');
 assert(title.length<=36);
 assert(title.startsWith('Создай Python'));
 assert.notEqual(title,'Новый диалог');
 assert.equal(makeChatTitle('  Напиши   функцию   сортировки  '),'Напиши функцию сортировки');
 assert.equal(makeChatTitle('Please, explain how to build a simple REST API'),'explain how to build a simple…');
});
