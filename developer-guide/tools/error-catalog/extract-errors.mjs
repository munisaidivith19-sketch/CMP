// Extracts every `new ApiError(...)` and express-validator message from the server.
// Usage: node extract-errors.mjs <projectRoot> <outJson>
import fs from 'node:fs';
import path from 'node:path';

const root = process.argv[2];
const out = process.argv[3];

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'tests' || e.name === 'seed') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else if (/\.(m?js)$/.test(e.name)) acc.push(p);
  }
  return acc;
}

// Split call arguments starting at index i (just after '('), respecting strings/templates/brackets.
function parseArgs(src, i) {
  const args = [];
  let depth = 0;
  let cur = '';
  while (i < src.length) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      let tdepth = 0;
      while (j < src.length) {
        if (src[j] === '\\') { j += 2; continue; }
        if (c === '`' && src[j] === '$' && src[j + 1] === '{') { tdepth++; j += 2; continue; }
        if (c === '`' && tdepth > 0 && src[j] === '}') { tdepth--; j++; continue; }
        if (src[j] === c && tdepth === 0) break;
        j++;
      }
      cur += src.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (c === '(' || c === '[' || c === '{') depth++;
    if (c === ')' || c === ']' || c === '}') {
      if (depth === 0) { args.push(cur.trim()); return args; }
      depth--;
    }
    if (c === ',' && depth === 0) { args.push(cur.trim()); cur = ''; i++; continue; }
    cur += c;
    i++;
  }
  return args;
}

const lineOf = (src, idx) => src.slice(0, idx).split('\n').length;

function literal(a) {
  if (!a) return null;
  const m = a.match(/^(['"`])([\s\S]*)\1$/);
  if (m) return m[2].replace(/\s+/g, ' ');
  return null;
}

const files = [...walk(path.join(root, 'server/src')), ...walk(path.join(root, 'server/ai'))];
const errors = [];
const validators = [];
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  const rel = path.relative(root, f).replace(/\\/g, '/');
  let idx = 0;
  const re = /new (ApiError|TransitionError|DiagnosticError|RoutingError)\(/g;
  let m;
  while ((m = re.exec(src))) {
    const args = parseArgs(src, m.index + m[0].length);
    const cls = m[1];
    let status, msg, code;
    if (cls === 'RoutingError') {
      code = literal(args[0]);
      msg = args[1];
      status = args[2] || '422';
    } else {
      status = args[0];
      msg = args[1];
    }
    const rest = args.slice(2).join(',');
    const cm = rest.match(/code:\s*['"]([A-Za-z0-9_]+)['"]/);
    if (cm) code = cm[1];
    const lm = literal(msg);
    errors.push({
      file: rel,
      line: lineOf(src, m.index),
      cls,
      status: /^\d{3}$/.test(String(status)) ? Number(status) : String(status),
      message: lm ?? `(dynamic: ${String(msg || '').replace(/\s+/g, ' ').slice(0, 80)})`,
      dynamic: lm === null,
      code: code || '',
    });
  }
  // res.status(NNN).json({ ... message: '...' })
  const re2 = /res\.status\((\d{3})\)\.json\(\{([^}]*)\}/g;
  while ((m = re2.exec(src))) {
    const mm = m[2].match(/message:\s*(['"`])((?:\\.|(?!\1).)*)\1/);
    const cm = m[2].match(/code:\s*['"]([A-Za-z0-9_]+)['"]/);
    if (!mm) continue;
    errors.push({ file: rel, line: lineOf(src, m.index), cls: 'res.status', status: Number(m[1]), message: mm[2], dynamic: false, code: cm ? cm[1] : '' });
  }
  if (rel.includes('/routes/') || rel.endsWith('passwordPolicy.js')) {
    const re3 = /\.withMessage\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g;
    while ((m = re3.exec(src))) validators.push({ file: rel, line: lineOf(src, m.index), message: m[2] });
    const re4 = /\b(?:param|body|query|check)\(\s*['"][^'"]+['"]\s*,\s*(['"])((?:\\.|(?!\1).)*)\1\s*\)/g;
    while ((m = re4.exec(src))) validators.push({ file: rel, line: lineOf(src, m.index), message: m[2] });
  }
}
fs.writeFileSync(out, JSON.stringify({ errors, validators }, null, 1));
console.log('errors', errors.length, 'validators', validators.length, 'dynamic', errors.filter((e) => e.dynamic).length);
