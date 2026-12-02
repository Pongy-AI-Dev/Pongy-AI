import path from 'node:path';

const SOURCE_EXT = /\.(?:[cm]?js|jsx|tsx?|json|html|css|py|ya?ml|toml|xml|sql|sh|ps1|go|rs|java|kt|swift|php|rb|cs|cpp?|h)$/i;
const SECRET_PATTERNS = [
  ['private_key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['google_api_key', /\bAIza[A-Za-z0-9_-]{35}\b/],
  ['github_token', /\bgh[pousr]_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b/],
  ['generic_api_key', /\b(?:sk-[A-Za-z0-9_-]{24,}|sk-or-v1-[a-f0-9]{32,})\b/i],
  ['credential_assignment', /\b(?:api[_-]?key|client[_-]?secret|access[_-]?token|password)\s*[:=]\s*['"][^'"]{12,}['"]/i]
];
const RISK_PATTERNS = [
  ['dynamic_code', /\beval\s*\(|\bnew\s+Function\s*\(/g, 'Dynamic code execution requires a clear trust boundary.'],
  // Prefer high-confidence process-launch signatures; a generic `.exec()` match
  // creates noise for unrelated application methods and database APIs.
  ['shell_execution', /\b(?:execFile|execFileSync|spawn|spawnSync|fork)\s*\(|\bchild_process\.(?:exec|execSync)\s*\(/g, 'Process execution should use fixed commands and validated arguments.'],
  ['unsafe_html', /\b(?:innerHTML|outerHTML)\s*=/g, 'Review HTML injection and sanitization at this assignment.'],
  ['document_write', /\bdocument\.write\s*\(/g, 'document.write can create injection and lifecycle risks.']
];

function safeName(value) {
  const name = String(value || '').replaceAll('\\', '/');
  if (!name || name.length > 240 || name.startsWith('/') || /^[a-z]:/i.test(name) ||
      name.split('/').some(part => !part || part === '.' || part === '..')) return null;
  return name;
}

const MAX_FINDINGS = 2000;
function add(findings, finding) {
  if (findings.length < MAX_FINDINGS) findings.push(finding);
  else findings.truncated = true;
}

/**
 * Static, non-executing source audit. Findings are signals for human/model review,
 * not proof of exploitability or absence of defects.
 */
export function auditSourceFiles(files, { completeProject = false } = {}) {
  if (!Array.isArray(files) || files.length > 1000) throw new Error('Audit accepts up to 1000 source files');
  const findings = [], byName = new Map(), normalized = new Map();
  let bytes = 0;
  for (const item of files) {
    const name = safeName(item?.name);
    if (!name || typeof item?.content !== 'string') {
      add(findings, { severity: 'error', code: 'invalid_file', file: String(item?.name || '').slice(0, 160), line: 0, message: 'Invalid or unsafe source path/content.' });
      continue;
    }
    bytes += Buffer.byteLength(item.content);
    if (bytes > 8_000_000) throw new Error('Audit source limit exceeded (8 MB)');
    const key = name.toLowerCase();
    if (normalized.has(key)) add(findings, { severity: 'error', code: 'duplicate_path', file: name, line: 0, message: 'Duplicate path differs only by letter case.' });
    normalized.set(key, name);
    byName.set(name, item.content);
  }
  for (const [name, source] of byName) {
    const lines = source.split(/\r?\n/);
    if (/(?:^|\/)\.env(?:\..*)?$/i.test(name) && !/(?:^|\/)\.env\.example$/i.test(name)) {
      add(findings, { severity: 'high', code: 'private_env_file', file: name, line: 0, message: 'Private environment files should not be included in project attachments.' });
    }
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      for (const [code, pattern] of SECRET_PATTERNS) {
        if (pattern.test(line)) {
          const testFile = /(?:^|\/)tests\//i.test(name);
          const credentialValue = line.match(/\b(?:api[_-]?key|client[_-]?secret|access[_-]?token|password)\s*[:=]\s*['"]([^'"]{12,})['"]/i)?.[1] || '';
          const syntheticFixture = code === 'credential_assignment' && testFile && /(?:fixture|example|test|dummy|fake|placeholder|invalid|local-only)/i.test(credentialValue);
          const ambiguousTestCredential = code === 'credential_assignment' && testFile && !syntheticFixture;
          add(findings, { severity: syntheticFixture ? 'info' : ambiguousTestCredential ? 'review' : 'high', code: syntheticFixture ? 'test_fixture_credential_assignment' : ambiguousTestCredential ? 'test_credential_needs_review' : 'possible_' + code, file: name, line: i + 1, message: syntheticFixture ? 'Test fixture contains a clearly synthetic credential-shaped value; value withheld.' : ambiguousTestCredential ? 'Credential-shaped value in test source is not clearly synthetic; verify it and rotate if real. Value withheld.' : 'Possible credential detected; value intentionally withheld. Rotate it if it is real.' });
        }
      }
      for (const [code, pattern, message] of RISK_PATTERNS) {
        pattern.lastIndex = 0;
        if (code === 'shell_execution' && !/\b(?:from\s*['"](?:node:)?child_process['"]|require\(\s*['"](?:node:)?child_process['"]\s*\)|import\(\s*['"](?:node:)?child_process['"]\s*\))/.test(source) && !/\bchild_process\.(?:exec|execSync)\s*\(/.test(line)) continue;
        if (pattern.test(line)) {
          const testFile = /(?:^|\/)tests\//i.test(name);
          if (code === 'document_write' && /sandbox allow-scripts/.test(source) && !/allow-same-origin/.test(source) && /connect-src 'none'/.test(source) && /e\.source!==parent/.test(source) && /e\.data\.type!=='pongy-preview'/.test(source)) {
            add(findings, { severity: 'info', code: 'sandboxed_preview_document_write', file: name, line: i + 1, message: 'document.write is confined to a strict opaque-origin preview sandbox with no network access and a parent/source message check.' });
          } else if (code === 'unsafe_html' && testFile) {
            add(findings, { severity: 'info', code: 'test_html_sink_fixture', file: name, line: i + 1, message: 'HTML sink appears in test-only setup or assertions, not application runtime.' });
          } else if (code === 'unsafe_html') {
            const assignments = [...line.matchAll(/\b(?:innerHTML|outerHTML)\s*=\s*/g)];
            for (const match of assignments) {
              const rhsStart = match.index + match[0].length;
              const semicolon = line.indexOf(';', rhsStart);
              const rhs = line.slice(rhsStart, semicolon < 0 ? line.length : semicolon).trim();
              const staticLiteral = /^(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")$/.test(rhs);
              const reviewed = staticLiteral || /^(?:''|""|null)\s*;?$/.test(rhs) || /^(?:renderMd|safeHTML|DOMPurify\.sanitize|renderAnswer|PongyRich\.render|icon|controlIcon|actionIcon|welcomeLogo|logo|stageGlyph)\s*\(/.test(rhs) || /^(?:SVGS|icons)\.[A-Za-z_$][\w$]*\s*;?$/.test(rhs) || /^(?:PongyExtensions\.icon|PongyReminders\.bell|cameraIcon|cross|bell)\b/.test(rhs);
              if (testFile) add(findings, { severity: 'info', code: 'test_html_sink_fixture', file: name, line: i + 1, message: 'HTML sink appears in test-only setup or assertions, not application runtime.' });
              else if (reviewed) add(findings, { severity: 'info', code: 'reviewed_html_assignment', file: name, line: i + 1, message: 'HTML assignment uses a fixed template/icon, empty reset or an approved sanitizing renderer.' });
              else add(findings, { severity: 'review', code, file: name, line: i + 1, message });
            }
          } else if (testFile && code === 'shell_execution') {
            add(findings, { severity: 'info', code: 'test_process_execution', file: name, line: i + 1, message: 'Test harness process launch; verify command and arguments remain fixed.' });
          } else if (code === 'shell_execution' && /\b(?:spawn|spawnSync|execFile)\s*\(\s*(?:process\.execPath|config\.piperPython|'powershell\.exe')/.test(line) && !/shell\s*:\s*true/.test(line)) {
            add(findings, { severity: 'info', code: 'reviewed_process_execution', file: name, line: i + 1, message: 'Reviewed fixed executable and argument-array launch; shell interpolation is disabled.' });
          } else if (testFile && code === 'dynamic_code') {
            add(findings, { severity: 'info', code: 'test_dynamic_code_fixture', file: name, line: i + 1, message: 'Dynamic-code pattern appears in a test fixture; verify it is not used by application runtime.' });
          } else {
            add(findings, { severity: 'review', code, file: name, line: i + 1, message });
          }
        }
      }
    }
    if (/\.(?:js|mjs|cjs)$/i.test(name)) {
      const imports = [
        ...source.matchAll(/\bfrom\s*['"]([^'"]+)['"]|\bimport\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)|\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g)
      ];
      for (const match of imports) {
        const rawSpecifier = match[1] || match[2] || match[3] || match[4];
        const specifier = typeof rawSpecifier === 'string' ? rawSpecifier.replace(/[?#].*$/, '') : '';
        if (!specifier.startsWith('.')) continue;
        const target = path.posix.normalize(path.posix.join(path.posix.dirname(name), specifier));
        const candidates = [target, ...['.js', '.mjs', '.cjs', '.json', '/index.js'].map(suffix => target + suffix)];
        if (!candidates.some(candidate => byName.has(candidate) || normalized.has(candidate.toLowerCase()))) {
          add(findings, { severity: 'info', code: 'unresolved_local_import', file: name, line: source.slice(0, match.index).split(/\r?\n/).length, message: completeProject ? 'Relative import target is not present in the supplied project files.' : 'Relative import target was not supplied; project completeness is unknown.' });
        }
      }
    }
    if (/\.json$/i.test(name)) {
      try { JSON.parse(source); }
      catch { add(findings, { severity: 'error', code: 'invalid_json', file: name, line: 0, message: 'JSON parsing failed.' }); }
    }
  }
  const counts = findings.reduce((out, item) => { out[item.severity] = (out[item.severity] || 0) + 1; return out; }, {});
  return {
    filesScanned: byName.size,
    bytesScanned: bytes,
    completeProject: !!completeProject,
    findings,
    findingsLimit: MAX_FINDINGS,
    findingsTruncated: !!findings.truncated,
    counts,
    executed: false,
    limitations: ['Static heuristic audit only; no source code was executed.', 'Risk-pattern matches require context and are not proof of a vulnerability.', 'No audit can guarantee the absence of bugs, secrets or security issues.']
  };
}
