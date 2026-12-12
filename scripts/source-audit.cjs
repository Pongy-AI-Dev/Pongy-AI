'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
function references(root,files,pkg){
 const errors=[],present=new Set(files);
 const check=(target,owner)=>{if(!target.startsWith(root+path.sep)||!fs.existsSync(target)||!fs.statSync(target).isFile())errors.push('Missing local dependency: '+path.relative(root,target)+' (referenced by '+owner+')')};
 for(const [name,command] of Object.entries(pkg.scripts||{})){
  for(const match of command.matchAll(/(?:^|\s|["'])([^\s"';&|]+\.(?:cjs|mjs|js))(?=$|\s|["';&|])/g)){
   if(!/[?*]/.test(match[1]))check(path.resolve(root,match[1]),'npm script '+name);
  }
 }
 for(const file of files.filter(f=>f==='server.js'||/^lib\/.*\.(?:js|mjs|cjs)$/.test(f))){
  const source=fs.readFileSync(path.join(root,file),'utf8');
  const base=file==='lib/server.js'&&pkg.main==='server.js'?'':path.dirname(file);
  for(const m of source.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\s*\(\s*)['"](\.{1,2}\/[^'"?#]+)['"]/g))check(path.resolve(root,base,m[1]),file);
  for(const m of source.matchAll(/\bnew\s+URL\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*,\s*import\.meta\.url\s*\)/g))check(path.resolve(root,base,m[1]),file);
 }
 return [...new Set(errors)];
}
function gitNormalizedContents(root,names){
 try{
  if(!names.length)return new Map();
  const nl=String.fromCharCode(10),input=Buffer.from(names.join(nl)+nl);
  const ids=execFileSync('git',['hash-object','-w','--stdin-paths'],{cwd:root,input,maxBuffer:64*1024*1024,timeout:60000}).toString('utf8').trim().split(/\r?\n/);
  if(ids.length!==names.length||ids.some(id=>!/^[a-f0-9]{40,64}$/.test(id)))return null;
  const batch=execFileSync('git',['cat-file','--batch'],{cwd:root,input:Buffer.from(ids.join(nl)+nl),maxBuffer:512*1024*1024,timeout:60000});
  const result=new Map();let offset=0;
  for(let i=0;i<ids.length;i++){
   const end=batch.indexOf(10,offset);if(end<0)return null;
   const header=batch.subarray(offset,end).toString('ascii').split(' '),size=Number(header[2]);
   if(header[0]!==ids[i]||header[1]!=='blob'||!Number.isSafeInteger(size)||size<0)return null;
   const start=end+1,finish=start+size;if(finish>batch.length)return null;
   result.set(names[i],batch.subarray(start,finish));
   offset=finish+1;
  }
  return result;
 }catch{return null;}
}
function releaseIntegrity(root,files){
 const manifest=path.join(root,'MANIFEST.sha256'),errors=[],seen=new Set(),entries=[];
 if(!fs.existsSync(manifest))return ['Missing release manifest: MANIFEST.sha256'];
 for(const line of fs.readFileSync(manifest,'utf8').split(/\r?\n/).filter(Boolean)){
  const m=line.match(/^([a-f0-9]{64})  (.+)$/);
  if(!m){errors.push('Invalid release manifest entry');continue;}
  const name=m[2],target=path.resolve(root,name);
  if(seen.has(name)||name==='MANIFEST.sha256'||!target.startsWith(root+path.sep)){errors.push('Invalid or duplicate release manifest path: '+name);continue;}
  seen.add(name);
  if(!files.includes(name)){errors.push('Release file missing: '+name);continue;}
  entries.push({name,target,expected:m[1]});
 }
 // Git's clean filters normalize text files consistently across Windows and Linux.
 // Hash the canonical Git blob bytes instead of platform-specific working-tree line endings.
 const normalized=gitNormalizedContents(root,entries.map(entry=>entry.name));
 for(const entry of entries){
  const bytes=normalized?.get(entry.name)||fs.readFileSync(entry.target);
  const actual=crypto.createHash('sha256').update(bytes).digest('hex');if(actual!==entry.expected)errors.push('Release file differs (mixed version or local edit): '+entry.name+' expected='+entry.expected+' actual='+actual);
 }
 for(const file of files)if(file!=='MANIFEST.sha256'&&!seen.has(file))errors.push('File is not in release manifest: '+file);
 return errors;
}
module.exports={references,releaseIntegrity};
function secretIssues(file,source){
 const errors=[];
 if(/\bAIza[A-Za-z0-9_-]{35}\b/.test(source)||/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(source)||/\bsk-or-v1-[a-f0-9]{40,}\b/i.test(source)||/\bsk-[a-f0-9]{32,64}\b/i.test(source)||/\bgithub_pat_[A-Za-z0-9_]{60,}\b/.test(source)||/\bgh[pousr]_[A-Za-z0-9]{36,}\b/.test(source))errors.push('Possible credential in '+file+' (value withheld)');
 if(file==='.env.example')for(const line of source.split(/\r?\n/))if(/^\s*[A-Z][A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD)\s*=\s*[^\s#]/.test(line))errors.push('Environment template contains a nonempty credential setting (value withheld)');
 return [...new Set(errors)];
}
module.exports.secretIssues=secretIssues;
