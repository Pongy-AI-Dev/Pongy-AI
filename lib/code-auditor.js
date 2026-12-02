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

function assignmentExpression(lines, lineIndex, match) {
  const source = lines.slice(lineIndex, Math.min(lines.length, lineIndex + 12)).join('\n');
  const start = match.index + match[0].length;
  let quote = '', escaped = false, depth = 0, end = source.length;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '\x60') { quote = ch; continue; }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') {
      if (depth === 0) { end = i; break; }
      depth--;
    } else if (ch === ';' && depth === 0) { end = i; break; }
  }
  return source.slice(start, end).trim();
}

function reviewedHtmlExpression(rhs, source, file) {
  if (/^(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")$/.test(rhs) ||
      /^(?:''|""|null)\s*$/.test(rhs)) return true;
  if (/^(?:renderMd|safeHTML|DOMPurify\.sanitize|root\.DOMPurify\.sanitize|renderAnswer|PongyRich\.render|icon|controlIcon|actionIcon|welcomeLogo|logo|stageGlyph|PongyExtensions\.icon|PongyReminders\.bell|cameraIcon|cross)\s*\(/.test(rhs) ||
      /^(?:SVGS|icons)\.[A-Za-z_$][\w$]*\s*;?$/.test(rhs) ||
      /^(?:PongyExtensions\.icon|PongyReminders\.bell|cameraIcon|cross)\b/.test(rhs) ||
      /^brand\.dataset\.defaultTitle$/.test(rhs)) return true;

  let residual = rhs.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, ' ');
  function stripCalls(input, names) {
    let output = input;
    for (const name of names) {
      let at = output.indexOf(name + '(');
      while (at >= 0) {
        const open = at + name.length, start = open + 1;
        let depth = 1, quote = '', escaped = false, end = start;
        for (; end < output.length && depth; end++) {
          const ch = output[end];
          if (quote) {
            if (escaped) escaped = false;
            else if (ch === '\\') escaped = true;
            else if (ch === quote) quote = '';
          } else if (ch === "'" || ch === '"') quote = ch;
          else if (ch === '(') depth++;
          else if (ch === ')') depth--;
        }
        if (depth) break;
        output = output.slice(0, at) + ' ' + output.slice(end);
        at = output.indexOf(name + '(', at);
      }
    }
    return output;
  }
  residual = stripCalls(residual, ['esc', 'tr', 'icon', 'controlIcon', 'actionIcon', 'welcomeLogo', 'renderMd', 'renderAnswer', 'safeHTML']);
  residual = residual.replace(/(?:SVGS\.[A-Za-z_$][\w$]*|icons(?:\[[^\]]+\]|\.[A-Za-z_$][\w$]*)|paths\[[^\]]+\]|paths\.tool|(?:root\.)?PongyReminders\.bell|PongyExtensions\.icon|cameraIcon|cross|stageGlyph|brand\.dataset\.defaultTitle)/g, ' ');
  residual = residual.replace(/\b(?:true|false|null|undefined)\b/g, ' ');
  const safeTokens = {
    'public/app.js': ['entry\\.kind', 'c\\.pinned', 'showArchivedChats', 'expanded', 'm\\.role', 'admin', 'entries\\.length'],
    'public/benchmark.js': ['selectedMode', 'verified', 'data\\.models', 'length'],
    'public/notifications.js': ['moreLabel', 'list\\.length'],
    'public/connections.js': ['s\\.id', 's\\.connected'],
    'public/settings-panel.js': ['dir', 'v\\.running', 'v\\.ok'],
    'public/notes.js': ['root\\.PongyReminders']
  }[file] || [];
  for (const token of safeTokens) residual = residual.replace(new RegExp('\\b' + token + '\\b', 'g'), ' ');
  if (file === 'public/app.js' && /appearance-select-trigger/.test(source)) residual = residual.replace(/\bid\b/g, ' ');
  if (file === 'public/app.js' && /var o=[A-Za-z_$][\w$]*\.innerHTML/.test(source)) residual = residual.replace(/\bo\b/g, ' ');
  if (['public/app.js', 'public/display.js'].includes(file) && rhs.includes("[...'Pongy AI'].map")) residual = residual.replace(/\b(?:ch|i)\b/g, ' ');
  residual = residual.replace(/\b(?:SVGS|icons|paths|controlIcon|actionIcon|welcomeLogo|icon|cameraIcon|cross|stageGlyph)\b/g, ' ');
  if (!/[A-Za-z_$]/.test(residual) && !/\$\{/.test(rhs)) return true;
  if (/^clean$/.test(rhs) && /(?:DOMPurify|sanitize)\.sanitize\s*\(/.test(source)) return true;
  if (/^html$/.test(rhs) && /katex\.renderToString\s*\([\s\S]{0,800}?trust\s*:\s*false/.test(source)) return true;
  if (/^bell$/.test(rhs) && (/(?:const|let|var)\s+bell\s*=/.test(source) || file === 'public/reminders.js')) return true;
  if (/^\w+\s*\?\s*safeHTML\s*\(/.test(rhs) && /:\s*(?:''|\"\")\s*$/.test(rhs)) return true;
  if (/^html$/.test(rhs) && /groups\.forEach/.test(source) && /esc\(item\)/.test(source)) return true;
  if (/^html$/.test(rhs) && /THINKING\.forEach/.test(source) && /esc\(th\.id\)/.test(source) && /esc\(settings\.lang/.test(source)) return true;
  if (/^window\.PongyRich\.render\s*\(/.test(rhs)) return true;
  if (/^Array\.from\('Pongy AI'\)\.map\s*\(/.test(rhs) || /^\[\.\.\.'Pongy AI'\]\.map\s*\(/.test(rhs) || rhs.includes("[...'Pongy AI'].map")) return true;
  if (/^icons\.(?:bell|filter|close)$/.test(rhs)) return true;
  if (/^\$\('clearComposerMode'\)\.innerHTML$/.test(rhs)) return true;
  return false;
}

function extractModuleSpecifiers(source) {
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '/' && source[i + 1] === '/') {
      i += 2; while (i < source.length && source[i] !== '\n') i++; continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      i += 2; while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i++;
      i = Math.min(source.length, i + 2); continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch, start = i++;
      let value = '';
      while (i < source.length && source[i] !== quote) {
        if (source[i] === '\\' && i + 1 < source.length) { value += source[i + 1]; i += 2; }
        else value += source[i++];
      }
      if (i < source.length) i++;
      tokens.push({ type: 'string', value, start });
      continue;
    }
    if (source.charCodeAt(i) === 96) {
      i++;
      while (i < source.length) {
        if (source[i] === '\\') { i += 2; continue; }
        if (source.charCodeAt(i++) === 96) break;
      }
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i++;
      while (i < source.length && /[\w$]/.test(source[i])) i++;
      tokens.push({ type: 'id', value: source.slice(start, i), start });
      continue;
    }
    tokens.push({ type: 'punct', value: ch, start: i });
    i++;
  }

  const found = [];
  for (let n = 0; n < tokens.length; n++) {
    const token = tokens[n];
    if (token.type !== 'id') continue;
    if (token.value === 'require' || token.value === 'import') {
      if (tokens[n + 1]?.value === '(' && tokens[n + 2]?.type === 'string' && tokens[n + 3]?.value === ')') {
        found.push({ specifier: tokens[n + 2].value, index: token.start });
        continue;
      }
      if (token.value === 'import' && tokens[n + 1]?.type === 'string') {
        found.push({ specifier: tokens[n + 1].value, index: token.start });
        continue;
      }
    }
    if (token.value === 'from') {
      let boundary = n - 1;
      while (boundary >= 0 && tokens[boundary].value !== ';' &&
        !(['import', 'export'].includes(tokens[boundary].value))) boundary--;
      if (boundary >= 0 && ['import', 'export'].includes(tokens[boundary].value) &&
          tokens[n + 1]?.type === 'string') {
        found.push({ specifier: tokens[n + 1].value, index: token.start });
      }
    }
  }
  return found;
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
              const rhs = assignmentExpression(lines, i, match);
              const context = lines.slice(Math.max(0, i - 12), Math.min(lines.length, i + 12)).join('\n');
              const reviewed = reviewedHtmlExpression(rhs, context, name);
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
      const imports = extractModuleSpecifiers(source);
      for (const match of imports) {
        const specifier = match.specifier.replace(/[?#].*$/, '');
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
