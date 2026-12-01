import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventDateKeys } from '../src/utils/eventDates.js';

test('eventDateKeys lists each local calendar day of the event', () => {
  assert.deepEqual(eventDateKeys(new Date(2026, 9, 10, 9, 0), new Date(2026, 9, 12, 17, 0)), ['2026-10-10', '2026-10-11', '2026-10-12']);
  assert.deepEqual(eventDateKeys(new Date(2026, 9, 10, 9, 0), new Date(2026, 9, 10, 11, 0)), ['2026-10-10']);
  // Crosses a month and a year boundary.
  assert.deepEqual(eventDateKeys(new Date(2026, 11, 31, 18, 0), new Date(2027, 0, 1, 10, 0)), ['2026-12-31', '2027-01-01']);
});

test('eventDateKeys is capped at 30 days and always terminates', () => {
  const days = eventDateKeys(new Date(2026, 0, 1), new Date(2030, 0, 1));
  assert.equal(days.length, 30);
  assert.equal(days[29], '2026-01-30');
});

test('eventDateKeys: missing dates give nothing, an end before the start gives the start day', () => {
  assert.deepEqual(eventDateKeys(null, new Date(2026, 0, 1)), []);
  assert.deepEqual(eventDateKeys(new Date(2026, 0, 1), undefined), []);
  assert.deepEqual(eventDateKeys(new Date(2026, 0, 5, 9), new Date(2026, 0, 1)), ['2026-01-05']);
});
