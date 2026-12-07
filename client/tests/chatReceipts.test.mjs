import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDeliveryQueue, mergeMessages, mergeReceipt, messageStatus, receiptLabel } from '../src/utils/chatReceipts.js';

test('ticks distinguish sent, delivered and read; delayed receipts cannot downgrade', () => {
  const sent = { state: 'sent', recipientCount: 2, deliveredCount: 0, readCount: 0 };
  const delivered = { ...sent, state: 'delivered', deliveredCount: 2 };
  const read = { ...delivered, state: 'read', readCount: 2 };
  for (const r of [sent, delivered, read]) assert.equal(messageStatus({ receipt: r }), r.state);
  assert.equal(mergeReceipt(read, delivered).state, 'read');
  assert.equal(mergeReceipt(delivered, sent).deliveredCount, 2);
  assert.equal(receiptLabel({ receipt: delivered }, 'delivered'), 'Delivered to all recipients');
});

test('history merges retain older loaded messages and newer live receipt state', () => {
  const old = { _id: '1', createdAt: '2026-01-01', body: 'old' };
  const current = { _id: '2', createdAt: '2026-01-02', readBy: ['recipient'], receipt: { state: 'read', readCount: 1 } };
  const merged = mergeMessages([old, current], [{ ...current, readBy: [], receipt: { state: 'sent', readCount: 0 } }]);
  assert.equal(merged.length, 2);
  assert.equal(merged[1].receipt.state, 'read');
  assert.deepEqual(merged[1].readBy, ['recipient']);
});

test('legacy groups do not infer historical reads from current membership', () => {
  const m = { readBy: ['sender', 'recipient'], receipt: { legacy: true, state: 'unknown', recipientCount: null } };
  assert.equal(messageStatus(m, [{ _id: 'recipient' }]), 'unknown');
  assert.match(receiptLabel(m, 'unknown'), /historical delivery and read status unavailable/);
});

const fakeClock = () => ({ schedule: () => 1, cancel: () => {} });
test('delivery queue batches at 100, deduplicates history and socket receipt, never reads', async () => {
  const calls = [];
  const q = createDeliveryQueue(async (id, ids) => calls.push({ id, ids }), fakeClock());
  q.receive('room', Array.from({ length: 120 }, (_, i) => String(i)));
  q.receive('room', ['0', '1']);
  await q.flush();
  await q.flush();
  q.receive('room', ['0']);
  await q.flush();
  assert.deepEqual(calls.map((c) => c.ids.length), [100, 20]);
  q.stop();
});

test('delivery queue retries a network failure and stops on sign out', async () => {
  let count = 0;
  const q = createDeliveryQueue(async () => { if (++count === 1) throw { status: 'FETCH_ERROR' }; }, fakeClock());
  q.receive('room', ['one']);
  await q.flush();
  await q.flush();
  assert.equal(count, 2);
  q.stop();
  q.receive('room', ['two']);
  await q.flush();
  assert.equal(count, 2);
});

test('removed member receipts do not retry forever', async () => {
  let count = 0;
  const q = createDeliveryQueue(async () => { count++; throw { status: 403 }; }, fakeClock());
  q.receive('room', ['one']);
  await q.flush();
  await q.flush();
  assert.equal(count, 1);
  q.stop();
});
