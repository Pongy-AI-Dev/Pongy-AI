'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');

const root=path.resolve(__dirname,'..');
const excluded=new Set(['.git','node_modules','data','.ci-logs','.quality-logs','artifacts','playwright-report','test-results','workspace-ui-rerun.log']);

function walk(dir){
 return fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{
  if(excluded.has(entry.name))return[];
  const absolute=path.join(dir,entry.name);
  const relative=path.relative(root,absolute).split(path.sep).join('/');
  if(/^tests\/[^/]*-probe\.cjs$/.test(relative))return[];
  if(entry.isSymbolicLink()||entry.isDirectory()&&/^native\/[^/]+\/build$/.test(relative))return[];
  if(entry.isDirectory())return walk(absolute);
  return entry.isFile()&&!entry.name.endsWith('.encoding-backup')&&relative!=='MANIFEST.sha256'?[relative]:[];
 });
}

function canonicalGitBlobs(files){
 if(!files.length)return [];
 const nl=String.fromCharCode(10);
 const ids=execFileSync('git',['hash-object','-w','--stdin-paths'],{
  cwd:root,input:Buffer.from(files.join(nl)+nl),encoding:'utf8',
  maxBuffer:64*1024*1024,timeout:60000,
 }).trim().split(/\r?\n/);
 if(ids.length!==files.length||ids.some(id=>!/^[a-f0-9]{40,64}$/.test(id))){
  throw new Error('Git clean-filter hashing returned an invalid object list.');
 }
 const batch=execFileSync('git',['cat-file','--batch'],{
  cwd:root,input:Buffer.from(ids.join(nl)+nl),
  maxBuffer:512*1024*1024,timeout:60000,
 });
 const blobs=[];
 let offset=0;
 for(let i=0;i<ids.length;i++){
  const end=batch.indexOf(10,offset);
  if(end<0)throw new Error('Truncated Git blob batch header for '+files[i]);
  const header=batch.subarray(offset,end).toString('ascii').split(' ');
  const size=Number(header[2]);
  if(header[0]!==ids[i]||header[1]!=='blob'||!Number.isSafeInteger(size)||size<0){
   throw new Error('Invalid Git blob returned for '+files[i]);
  }
  const start=end+1,finish=start+size;
  if(finish>batch.length)throw new Error('Truncated Git blob content for '+files[i]);
  blobs.push(batch.subarray(start,finish));
  offset=finish+1;
 }
 return blobs;
}

const files=walk(root).sort();
const blobs=canonicalGitBlobs(files);
const lines=files.map((file,index)=>
 crypto.createHash('sha256').update(blobs[index]).digest('hex')+'  '+file
);
fs.writeFileSync(path.join(root,'MANIFEST.sha256'),lines.join('\n')+'\n','utf8');
console.log('Updated MANIFEST.sha256 with '+lines.length+' files using canonical Git clean-filter bytes.');
