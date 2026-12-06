import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const css=fs.readFileSync(new URL('../public/app.css',import.meta.url),'utf8');
test('recovery cards expose a decorative status icon, readable detail and a real action',()=>{
  assert.ok(app.includes('response-recovery-icon'));
  assert.ok(app.includes('card.append(icon,body)'));
  assert.ok(app.includes("card.setAttribute('role','status')"));
  assert.ok(app.includes('response-recovery-action'));
});
test('assistant answers have consistent readable typography and structured Markdown spacing',()=>{
  for(const selector of ['.answer-body>p','.answer-body .answer-heading','.answer-body li','.answer-body blockquote','.answer-body table','.answer-body th','.answer-body :not(pre)>code'])assert.ok(css.includes(selector),selector+' styling missing');
  assert.ok(css.includes('@media(max-width:600px)'));
});
test('recovery cards remain responsive and preserve visible keyboard focus',()=>{
  assert.ok(css.includes('.response-recovery{display:grid'));
  assert.ok(css.includes('.response-recovery-action:focus-visible'));
  assert.ok(css.includes('prefers-reduced-motion:reduce'));
});
