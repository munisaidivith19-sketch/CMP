/**
 * Regressions for SonarQube phase 2 (javascript:S8786): each hand-written
 * replacement for a regular expression that backtracked badly gives exactly
 * the old expression's result (exhaustively on small alphabets, and on
 * structured random input from a fixed seed), and stays fast on the inputs
 * that made the old expression take quadratic time.
 * No database is needed.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trimChar, trimEndWhere, replaceSeparator } from '../src/utils/strings.js';
import { scrubOutput } from '../ai/scopeGuard.js';
import { repeatedPhraseStart } from '../ai/outputGuard.js';
import { shortenPaths } from '../src/services/soc/sanitize.js';

/** Every string up to `len` characters over a small alphabet. */
function* strings(alphabet, len) {
  yield '';
  for (let n = 1; n <= len; n += 1) {
    const idx = new Array(n).fill(0);
    for (;;) {
      yield idx.map((i) => alphabet[i]).join('');
      let k = n - 1;
      while (k >= 0 && idx[k] === alphabet.length - 1) idx[k--] = 0;
      if (k < 0) break;
      idx[k] += 1;
    }
  }
}

/** A fixed-seed xorshift generator, so a failure always reproduces. */
function rng(seed) {
  let x = seed;
  const next = () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
  const pick = (a) => a[Math.floor(next() * a.length)];
  const gen = (alphabet, max) => {
    let s = '';
    for (let n = Math.floor(next() * max); n > 0; n -= 1) s += pick(alphabet);
    return s;
  };
  return { next, pick, gen };
}

function elapsedMs(fn) {
  const t = performance.now();
  fn();
  return performance.now() - t;
}

// ── src/utils/strings.js ──

test('trimChar matches s.replace(/^c+|c+$/g, "") exactly', () => {
  for (const ch of ['-', '_']) {
    const old = (s) => s.replace(ch === '-' ? /^-+|-+$/g : /^_+|_+$/g, '');
    for (const s of strings([ch, 'a', ' ', '-'], 7)) assert.equal(trimChar(s, ch), old(s), JSON.stringify(s));
  }
});

test('trimChar is linear on a long run of the character inside the string', () => {
  const s = `a${'-'.repeat(200_000)}b`;
  assert.ok(elapsedMs(() => trimChar(s, '-')) < 100);
  assert.equal(trimChar(s, '-'), s);
});

test('trimEndWhere matches s.replace(/[\\s"\'.]+$/g, "") exactly', () => {
  const quoteDot = (c) => /[\s"'.]/.test(c);
  for (const s of strings(['.', '"', "'", ' ', '\n', 'a'], 6)) {
    assert.equal(trimEndWhere(s, quoteDot), s.replace(/[\s"'.]+$/g, ''), JSON.stringify(s));
  }
  const s = `a${' '.repeat(200_000)}b`;
  assert.ok(elapsedMs(() => trimEndWhere(s, quoteDot)) < 100);
});

test('replaceSeparator matches s.replace(/\\s*→\\s*/g, " > ") exactly', () => {
  for (const s of strings(['→', ' ', '\n', 'a'], 7)) {
    assert.equal(replaceSeparator(s, '→', ' > '), s.replace(/\s*→\s*/g, ' > '), JSON.stringify(s));
  }
  const s = `CSE${' '.repeat(200_000)}x`;
  assert.ok(elapsedMs(() => replaceSeparator(s, '→', ' > ')) < 100);
});

// ── ai/scopeGuard.js scrubOutput ──

const OLD_SCRUB = (text) =>
  String(text)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\((?:https?:|ftp:|data:|javascript:)[^)]*\)/gi, '$1')
    .replace(/<img\b[^>]*>/gi, '')
    .replace(/\b(?:https?|ftp):\/\/[^\s)<>"']+/gi, '[link removed]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[contact removed]')
    .replace(/(?<![\d.])(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g, '[contact removed]');

test('scrubOutput gives the old expressions’ result on markdown links and images', () => {
  const r = rng(12345);
  const piece = () =>
    r.pick([
      () => `[${r.gen(['a', '[', ' ', '\n', 'b'], 4)}](${r.pick(['http:', 'https:', 'FTP:', 'data:', 'JavaScript:', 'mailto:', 'x'])}${r.gen(['/', 'a', ')', '(', ' ', ']'], 5)})`,
      () => `![${r.gen(['a', ']', '['], 3)}](${r.gen(['a', ')', '('], 3)})`,
      () => r.gen(['[', ']', '(', ')', 'a', ' ', '!', 'http:'], 5),
    ])();
  let changed = 0;
  for (let k = 0; k < 20_000; k += 1) {
    let s = '';
    for (let j = 1 + Math.floor(r.next() * 6); j > 0; j -= 1) s += piece();
    const want = OLD_SCRUB(s);
    if (want !== s) changed += 1;
    assert.equal(scrubOutput(s), want, JSON.stringify(s));
  }
  assert.ok(changed > 5_000, 'the inputs exercise the link rules');
  for (const s of ['[a [b](https://x.y/z) c', '[](http://x)', '[x](http:no-close', '[x] (http://y)', '![i](https://t/p.png)[l](javascript:alert(1))']) {
    assert.equal(scrubOutput(s), OLD_SCRUB(s), JSON.stringify(s));
  }
});

test('scrubOutput gives the old expressions’ result on e-mail addresses and phone numbers', () => {
  const r = rng(777);
  const alphabet = ['@', '.', 'a', 'B', 'z', '1', '-', '_', '%', '+', ' ', 'co', 'in', '.com', '@x', '!', 'é', '..', '9876543210', '+91 '];
  let changed = 0;
  for (let k = 0; k < 40_000; k += 1) {
    const s = r.gen(alphabet, 30);
    const want = OLD_SCRUB(s);
    if (want !== s) changed += 1;
    assert.equal(scrubOutput(s), want, JSON.stringify(s));
  }
  assert.ok(changed > 4_000, 'the inputs exercise the e-mail rule');
  for (const s of ['mail me at a.b@college.edu.in.', 'x@y.z@ab.cd', 'a@b@c.com', 'a@1.2.co', 'name@host', 'a@b.c1de']) {
    assert.equal(scrubOutput(s), OLD_SCRUB(s), JSON.stringify(s));
  }
});

test('scrubOutput is linear on runs that made the old expressions backtrack', () => {
  const attacks = [
    '['.repeat(50_000), // every "[" scanned to the end for a "]"
    `${'[a]('.repeat(20_000)}`, // "](" without a scheme
    `${'[a](http:'.repeat(10_000)}`, // a scheme with no ")"
    'a'.repeat(50_000), // an e-mail local part with no "@"
    `a@${'1.'.repeat(25_000)}`, // a domain with no two-letter label
    `${'a@b.'.repeat(12_000)}`,
  ];
  for (const s of attacks) assert.ok(elapsedMs(() => scrubOutput(s)) < 200, `${JSON.stringify(s.slice(0, 12))}… took too long`);
});

// ── ai/outputGuard.js repeatedPhraseStart ──

const OLD_PHRASE = (t) => /(.{4,60}?)\1{4,}$/su.exec(t)?.index ?? -1;

test('repeatedPhraseStart is /(.{4,60}?)\\1{4,}$/su.exec(tail)?.index', () => {
  const r = rng(4242);
  let hits = 0;
  for (let k = 0; k < 20_000; k += 1) {
    const unit = r.gen(['a', 'b', ' ', 'é', '😀', 'c'], 12) || 'abcd';
    const reps = 3 + Math.floor(r.next() * 8);
    const tail = r.gen(['a', 'b', ' ', '😀'], 10) + unit.repeat(reps) + unit.slice(0, Math.floor(r.next() * unit.length));
    const want = OLD_PHRASE(tail);
    if (want >= 0) hits += 1;
    assert.equal(repeatedPhraseStart(tail), want, JSON.stringify(tail));
  }
  assert.ok(hits > 5_000, 'the inputs exercise the loop rule');
  for (const tail of strings(['a', 'b'], 12)) assert.equal(repeatedPhraseStart(tail), OLD_PHRASE(tail), tail);
  assert.equal(repeatedPhraseStart(`intro ${'la la '.repeat(10)}`), OLD_PHRASE(`intro ${'la la '.repeat(10)}`));
});

test('repeatedPhraseStart is fast on a full 600-character tail', () => {
  for (const tail of [`${'ab'.repeat(299)}c`, `${'a'.repeat(599)}b`, 'abcd'.repeat(150)]) {
    assert.ok(elapsedMs(() => repeatedPhraseStart(tail)) < 50);
    assert.equal(repeatedPhraseStart(tail), OLD_PHRASE(tail));
  }
});

// ── src/services/soc/sanitize.js shortenPaths ──

const OLD_SHORTEN = (l) => l.replace(/\(?(?:[A-Za-z]:)?[^\s()]*?[\\/](server|client|src|node_modules)[\\/]/g, '($1/');

test('shortenPaths matches the old path-shortening expression exactly', () => {
  const r = rng(99);
  const tokens = ['/', '\\', 'server', 'client', 'src', 'node_modules', 'C:', 'a', '(', ')', ' ', 'x.js', ':1:2', 'at ', 'Server'];
  for (let k = 0; k < 40_000; k += 1) {
    const l = r.gen(tokens, 16);
    assert.equal(shortenPaths(l), OLD_SHORTEN(l), JSON.stringify(l));
  }
  for (const l of [
    'at fn (C:\\Users\\me\\app\\server\\src\\x.js:1:2)',
    'at /home/u/app/node_modules/pkg/index.js:3:4',
    'at ((C:\\server\\x.js',
    'x)C:\\server\\a',
  ]) {
    assert.equal(shortenPaths(l), OLD_SHORTEN(l), l);
  }
});

test('shortenPaths is linear on a long path without a project folder', () => {
  const l = `at (C:${'\\a'.repeat(100_000)}.js:1:2)`;
  assert.ok(elapsedMs(() => shortenPaths(l)) < 100);
  assert.equal(shortenPaths(l), l);
});
