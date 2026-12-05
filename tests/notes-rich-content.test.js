import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('notes preserve semantic document structures and safe links instead of flattening them',()=>{
  const notes=fs.readFileSync('public/notes.js','utf8');
  for(const tag of ['h1','h2','h3','pre','code','table','thead','tbody','tr','th','td','a','hr','sup','sub'])assert(notes.includes("'"+tag+"'"),'note sanitizer drops '+tag);
  for(const attr of ['href','target','rel','colspan','rowspan'])assert(notes.includes("'"+attr+"'"),'note sanitizer drops '+attr);
});
test('note editor uses a centered readable column and styles document structures',()=>{
  const css=fs.readFileSync('public/app.css','utf8');
  for(const selector of ['.note-scroll>*','#noteBody h1','#noteBody table','#noteBody pre','#noteBody a','#noteBody:focus-visible'])assert(css.includes(selector),'missing '+selector);
});
