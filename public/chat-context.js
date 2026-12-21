(function(root){
 'use strict';
 function buildHistory(history,options){
  const source=Array.isArray(history)?history:[];
  const continuation=options?.continuation===true;
  const continuationId=typeof options?.continuationId==='string'?options.continuationId:'';
  const result=[];
  for(let i=0;i<source.length;i++){
   const message=source[i];
   if(!message||!['user','assistant'].includes(message.role)||message.delivery==='not_sent')continue;
   if(message.role==='assistant'){
    const meta=message.meta&&typeof message.meta==='object'?message.meta:{};
    const failed=meta.error===true||meta.interrupted===true;
    const isContinuationTarget=continuation&&meta.interrupted===true&&continuationId!==''&&meta.id===continuationId;
    if(failed&&!isContinuationTarget){
     // Preserve the user's unanswered request; omit only the failed assistant turn.
     continue;
    }
    if(isContinuationTarget&&(!message.text||!message.text.trim()))continue;
   }
   if(typeof message.text!=='string'||!message.text.trim())continue;
   result.push({
    role:message.role,
    content:message.text,
    mode:['coding','image'].includes(message.mode)?message.mode:undefined,
    attachments:(continuation&&message.role==='assistant'&&message.meta?.id===continuationId?[]:message.attachments||[]).map(file=>file.id)
   });
  }
  return result.slice(-150);
 }
 function resolveContinueIntent(text,history,options){
  if(options?.continuation===true||!/^(?:continue|продолжи|продолжить)[.!?\s]*$/iu.test(String(text||'').trim()))return null;
  const source=Array.isArray(history)?history:[];
  const last=source.at(-1);
  if(last?.role!=='assistant'||!last.meta)return null;
  if(last.meta.interrupted===true&&typeof last.text==='string'&&last.text.trim()){
   let user=null;
   for(let i=source.length-2;i>=0;i--)if(source[i]?.role==='user'){user=source[i];break;}
   return {kind:'continue',continuation:true,continuationId:String(last.meta.id||''),smart:!!last.meta.smart,mode:user?.mode||options?.mode||'chat',extensions:user?.extensions||[]};
  }
  if(last.meta.error===true)return {kind:'retry_required',recoveryCode:String(last.meta.recoveryCode||'')};
  return null;
 }
 root.PongyChatContext={buildHistory,resolveContinueIntent};
})(globalThis);
