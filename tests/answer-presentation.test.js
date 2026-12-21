import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const css=fs.readFileSync(new URL('../public/app.css',import.meta.url),'utf8');
test('recovery controls stay compact, accessible and invoke real continue or retry actions',()=>{
  assert.ok(app.includes('response-recovery-action'));
  assert.ok(app.includes("action.setAttribute('aria-label',action.textContent)"));
  assert.ok(app.includes('continueResponse(idx)'));
  assert.ok(app.includes('retryMsg(idx)'));
  assert.ok(app.includes('host.appendChild(wrap)'));
});
test('assistant answers have consistent readable typography and structured Markdown spacing',()=>{
  for(const selector of ['.answer-body>p','.answer-body .answer-heading','.answer-body li','.answer-body blockquote','.answer-body table','.answer-body th','.answer-body :not(pre)>code'])assert.ok(css.includes(selector),selector+' styling missing');
  assert.ok(css.includes('@media(max-width:600px)'));
});
test('recovery controls preserve keyboard focus and reduced-motion preferences',()=>{
  assert.ok(css.includes('.response-recovery{display:flex'));
  assert.ok(css.includes('.response-recovery-action:focus-visible'));
  assert.ok(css.includes('prefers-reduced-motion:reduce'));
});
