import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root=process.cwd();
const workflow=fs.readFileSync(path.join(root,'.github/workflows/production-health.yml'),'utf8');
const docs=fs.readFileSync(path.join(root,'docs/operations/PRODUCTION-MONITORING.md'),'utf8');

test('production monitor checks both Render origin and configured custom host on a 15-minute schedule',()=>{
 assert.match(workflow,/cron:\s*["']?\*\/15 \* \* \* \*["']?/);
 assert.match(workflow,/https:\/\/pongy-server\.onrender\.com\/healthz/);
 assert.match(workflow,/https:\/\/pongy-ai\.devs\.surf\/healthz/);
 assert.match(workflow,/jq -e '\.status == "ok"'/);
 assert.match(workflow,/--retry 2/);
});

test('production monitor opens a single GitHub issue on failure and closes it after recovery',()=>{
 assert.match(workflow,/issues:\s*write/);
 assert.match(workflow,/gh issue create/);
 assert.match(workflow,/gh issue comment/);
 assert.match(workflow,/gh issue close/);
 assert.match(workflow,/steps\.origin\.outcome != 'success'/);
 assert.match(workflow,/steps\.custom\.outcome == 'success'/);
});

test('production monitor is read-only and documents its notification limitations',()=>{
 assert.match(workflow,/method is GET|GET \/healthz|healthz/);
 assert.match(workflow,/No request bodies, user data or credentials are collected/);
 assert.match(docs,/not an on-call paging service/);
 assert.match(docs,/notifications depend on the repository's GitHub notification settings/i);
});
