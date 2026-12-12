'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');

const MAX_TEXT_BYTES = 2 * 1024 * 1024;
const IGNORED_DIRS = new Set([
  '.git', 'node_modules', 'coverage', 'dist', 'build', 'test-results',
  'playwright-report', '.ci-logs', '.quality-logs', 'tests/artifacts',
]);
const RULES = [
  ['private-key-pem', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g],
  ['aws-access-key-id', /\bAKIA[0-9A-Z]{16}\b/g],
  ['google-api-key', /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ['github-token', /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g],
  ['stripe-secret-key', /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g],
  ['stripe-webhook-secret', /\bwhsec_[A-Za-z0-9]{16,}\b/g],
  ['slack-token', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g],
  ['openai-api-key', /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/g],
  ['sendgrid-api-key', /\bSG\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\b/g],
  ['npm-access-token', /\bnpm_[A-Za-z0-9]{30,}\b/g],
];

function isText(buffer) {
  return !buffer.includes(0);
}

function scanText(text, file) {
  if (typeof text !== 'string') throw new TypeError('scanText expects a string');
  const findings = [];
  for (const [rule, expression] of RULES) {
    expression.lastIndex = 0;
    let match;
    while ((match = expression.exec(text)) !== null) {
      const prefix = text.slice(0, match.index);
      const line = 1 + (prefix.match(/\n/g) || []).length;
      findings.push({file, rule, line});
      if (match[0].length === 0) expression.lastIndex++;
    }
  }
  return findings;
}

function safeRead(fullPath, relativePath) {
  try {
    const stat = fs.statSync(fullPath);
    if (!stat.isFile() || stat.size > MAX_TEXT_BYTES) return [];
    const buffer = fs.readFileSync(fullPath);
    if (!isText(buffer)) return [];
    return scanText(buffer.toString('utf8'), relativePath);
  } catch {
    return [];
  }
}

function walkTextFiles(root, relative = '', findings = []) {
  let entries;
  try {
    entries = fs.readdirSync(path.join(root, relative), {withFileTypes: true});
  } catch {
    return findings;
  }
  for (const entry of entries) {
    const rel = relative ? path.join(relative, entry.name) : entry.name;
    const normalized = rel.split(path.sep).join('/');
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(normalized) && !IGNORED_DIRS.has(entry.name)) {
        walkTextFiles(root, rel, findings);
      }
    } else {
      findings.push(...safeRead(path.join(root, rel), normalized));
    }
  }
  return findings;
}

function historyObjects(root) {
  let listing;
  try {
    listing = execFileSync('git', ['rev-list', '--objects', '--all'], {
      cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    throw new Error('Could not enumerate Git history: ' + error.message);
  }
  const pathBySha = new Map();
  for (const row of listing.split(/\r?\n/)) {
    const match = row.match(/^([0-9a-f]{40,64})(?: (.*))?$/i);
    if (match && !pathBySha.has(match[1])) pathBySha.set(match[1], match[2] || '(object without path)');
  }
  if (!pathBySha.size) return [];
  const shas = [...pathBySha.keys()];
  const metadata = execFileSync('git', ['cat-file', '--batch-check=%(objectname) %(objecttype) %(objectsize)'], {
    cwd: root, input: shas.join('\n') + '\n', encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  const blobs = metadata.split(/\r?\n/).flatMap(row => {
    const [sha, type, rawSize] = row.split(' ');
    const size = Number(rawSize);
    return sha && type === 'blob' && Number.isSafeInteger(size) && size > 0 && size <= MAX_TEXT_BYTES
      ? [{sha, size, file: pathBySha.get(sha) || sha}]
      : [];
  });
  if (!blobs.length) return [];

  const output = execFileSync('git', ['cat-file', '--batch'], {
    cwd: root,
    input: blobs.map(item => item.sha).join('\n') + '\n',
    maxBuffer: Math.max(32 * 1024 * 1024, blobs.reduce((sum, item) => sum + item.size + 256, 0) + 1024),
  });
  const findings = [];
  let offset = 0;
  for (const blob of blobs) {
    const endHeader = output.indexOf(0x0a, offset);
    if (endHeader < 0) break;
    const header = output.subarray(offset, endHeader).toString('ascii').split(' ');
    const type = header[1];
    const size = Number(header[2]);
    offset = endHeader + 1;
    if (type !== 'blob' || !Number.isSafeInteger(size) || size < 0 || offset + size >= output.length) break;
    const content = output.subarray(offset, offset + size);
    if (isText(content)) findings.push(...scanText(content.toString('utf8'), blob.file + ' [git history ' + blob.sha.slice(0, 12) + ']'));
    offset += size + 1;
  }
  return findings;
}

function run(options = {}) {
  const root = path.resolve(options.root || process.cwd());
  const includeHistory = options.history !== false;
  const findings = walkTextFiles(root);
  if (includeHistory) findings.push(...historyObjects(root));
  const deduped = [...new Map(findings.map(item => [item.file + '|' + item.rule + '|' + item.line, item])).values()];
  return {root, findings: deduped, scannedHistory: includeHistory};
}

if (require.main === module) {
  try {
    const result = run({history: !process.argv.includes('--no-history')});
    if (result.findings.length) {
      process.stderr.write('Potential committed or local secrets detected (values intentionally suppressed):\n');
      for (const item of result.findings) {
        process.stderr.write(item.file + ':' + item.line + ' [' + item.rule + ']\n');
      }
      process.stderr.write('Revoke and rotate confirmed credentials; deleting a value from the latest file is not sufficient.\n');
      process.exitCode = 1;
    } else {
      process.stdout.write('Secret scan passed. Text files in the worktree and reachable Git history were checked; secret values were not emitted.\n');
    }
  } catch (error) {
    process.stderr.write('Secret scan could not complete: ' + error.message + '\n');
    process.exitCode = 2;
  }
}

module.exports = {RULES, scanText, run};
