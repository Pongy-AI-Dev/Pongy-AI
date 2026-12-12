import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {scanText}=require('../scripts/secret-scan.cjs');

test('scanner detects high-confidence provider credentials without returning the values',()=>{
  const aws='AKIA'+'A'.repeat(16);
  const github='ghp_'+'B'.repeat(32);
  const stripe='sk_live_'+'C'.repeat(24);
  const google='AIza'+'D'.repeat(35);
  const source='ordinary line\nAWS='+aws+'\nGithub='+github+'\nStripe='+stripe+'\nGoogle='+google+'\n';
  const findings=scanText(source,'fixture.env');
  assert.deepEqual(findings.map(x=>x.rule).sort(),[
    'aws-access-key-id','github-token','google-api-key','stripe-secret-key',
  ]);
  assert(findings.every(x=>x.file==='fixture.env'));
  assert(findings.every(x=>Number.isInteger(x.line)&&x.line>0));
  assert.equal(JSON.stringify(findings).includes(aws),false);
  assert.equal(JSON.stringify(findings).includes(github),false);
  assert.equal(JSON.stringify(findings).includes(stripe),false);
  assert.equal(JSON.stringify(findings).includes(google),false);
});

test('scanner ignores safe placeholders and ordinary model identifiers',()=>{
  const findings=scanText([
    'OPENROUTER_API_KEY=',
    'GEMINI_API_KEY=replace-me',
    'model=google/gemma-3-27b-it:free',
    'const note = "Never commit an API key";',
  ].join('\n'),'template.env');
  assert.deepEqual(findings,[]);
});

test('scanner recognises private-key headers and reports line metadata only',()=>{
  const marker='-----BEGIN '+'PRIVATE KEY'+'-----';const findings=scanText('header\n'+marker+'\nredacted','fixture.pem');
  assert.deepEqual(findings,[{file:'fixture.pem',rule:'private-key-pem',line:2}]);
});
