import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRepeatGate, newScanId, submitUntilClear } from '../src/utils/gateQr.js';

test('fast scan sends each new QR at once and ignores the same QR held in view', () => {
  let t = 0;
  const sent = [];
  const gate = createRepeatGate((v) => sent.push(v), { windowMs: 3000, now: () => t });
  assert.equal(gate.handle('CCGP:AB12'), true);
  for (t = 100; t < 2000; t += 100) assert.equal(gate.handle('CCGP:AB12'), false, 'held in front of the camera');
  t = 2050;
  assert.equal(gate.handle('CCGP:CD34'), true, 'next student straight away');
  t = 2100;
  assert.equal(gate.handle('CCGP:EF56'), true);
  t = 9000;
  assert.equal(gate.handle('CCGP:AB12'), true, 'shown again after leaving view');
  assert.deepEqual(sent, ['CCGP:AB12', 'CCGP:CD34', 'CCGP:EF56', 'CCGP:AB12']);
  assert.equal(gate.handle(''), false);
});

test('scan ids are unique and match the server pattern', () => {
  const ids = new Set(Array.from({ length: 50 }, newScanId));
  assert.equal(ids.size, 50);
  for (const id of ids) assert.match(id, /^[A-Za-z0-9-]{8,64}$/);
});

// ── Unclear answers: the same scanId is asked again until the server is clear ──

const noWait = { sleep: async () => {} };

test('a dropped connection, a busy server and "still processing" are asked again with the same scan', async () => {
  const answers = [
    { throw: { status: 'FETCH_ERROR' } },
    { throw: { status: 503, data: {} } },
    { throw: { status: 'PARSING_ERROR', originalStatus: 502 } },
    { throw: { status: 429, data: {} } },
    { pending: true },
    { outcome: 'success', code: 'EXIT_RECORDED' },
  ];
  const bodies = [];
  let checking = 0;
  const r = await submitUntilClear(
    async (body) => {
      bodies.push(body);
      const a = answers.shift();
      if (a.throw) throw a.throw;
      return a;
    },
    { scanId: 'same-id-01', payload: 'CCGP:A4G5' },
    { ...noWait, onChecking: () => (checking += 1) }
  );
  assert.equal(r.result.code, 'EXIT_RECORDED');
  assert.ok(bodies.every((b) => b.scanId === 'same-id-01'));
  assert.equal(checking, 5);
});

test('a clear refusal is final at once; a server that never answers ends as "unknown", not as "not recorded"', async () => {
  let calls = 0;
  const refused = await submitUntilClear(async () => {
    calls += 1;
    throw { status: 403, data: { message: 'Not authorized' } };
  }, {}, noWait);
  assert.equal(refused.error.status, 403);
  assert.equal(calls, 1);

  const waits = [];
  const silent = await submitUntilClear(async () => {
    throw { status: 'TIMEOUT_ERROR' };
  }, {}, { sleep: async (ms) => waits.push(ms) });
  assert.deepEqual(silent, { unknown: true });
  assert.ok(waits.length >= 5 && waits.reduce((a, b) => a + b, 0) >= 45000, 'keeps asking for about a minute, with growing pauses');
});
