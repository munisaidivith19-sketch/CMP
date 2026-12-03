// USB virtual-COM scanner over Web Serial: unplug / re-plug, and settings saved
// while the scanner is connected. The fake port follows the Web Serial rules:
// opening an open port fails, closing needs an unlocked stream, and losing the
// device fails the pending read and leaves no readable stream.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createSerialReader } from '../src/lib/serialReader.js';

const tick = (ms = 15) => new Promise((r) => setTimeout(r, ms));
const HINT = { usbVendorId: 1, usbProductId: 2 };

class FakePort {
  opened = false;
  readable = null;
  stream() {
    this.readable = new ReadableStream({ start: (c) => (this.controller = c) });
  }
  getInfo() {
    return HINT;
  }
  async open() {
    await tick(1);
    if (this.opened) throw new DOMException('The port is already open.', 'InvalidStateError');
    this.opened = true;
    this.stream();
  }
  async close() {
    if (this.readable?.locked) throw new TypeError('Cannot cancel a locked stream');
    await tick(1);
    this.opened = false;
    this.readable = null;
  }
  send(text) {
    this.controller.enqueue(new TextEncoder().encode(text));
  }
  unplug() {
    const c = this.controller;
    this.readable = null;
    this.opened = false;
    c.error(new DOMException('The device has been lost.', 'NetworkError'));
  }
  glitch() {
    const c = this.controller;
    this.stream(); // a framing error is not fatal: the port offers a fresh stream
    c.error(new DOMException('Framing error', 'FramingError'));
  }
}

let ports;
let states;
let lines;
let reader;
beforeEach(() => {
  ports = [new FakePort()];
  states = [];
  lines = [];
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { serial: { getPorts: async () => ports, requestPort: async () => ports[0] } } });
  reader = createSerialReader({ onLine: (l) => lines.push(l), onState: (s) => states.push(s), onInputProblem: () => {} });
});

test('an unplugged scanner is released, so plugging it back in connects again', async () => {
  await reader.reconnect(HINT, 9600);
  ports[0].unplug();
  await tick();
  assert.equal(states.at(-1), 'disconnected');
  assert.equal(reader.open, false, 'the app reconnects only while no port is held');

  ports = [new FakePort()];
  await reader.reconnect(HINT, 9600);
  ports[0].send('CCGP:A4G5\r\n');
  await tick();
  assert.equal(states.at(-1), 'connected');
  assert.deepEqual(lines, ['CCGP:A4G5']);
});

test('closing and reconnecting back to back (settings saved) keeps the scanner working', async () => {
  await reader.reconnect(HINT, 9600);
  for (let i = 0; i < 3; i += 1) {
    reader.close(); // not awaited, exactly like the React effect clean-up
    reader.reconnect(HINT, 9600);
  }
  await tick(80);
  assert.equal(states.includes('error'), false, states.join(' → '));
  assert.equal(states.at(-1), 'connected');
  ports[0].send('CCGP:B5H6\r');
  await tick();
  assert.deepEqual(lines, ['CCGP:B5H6']);
});

test('a line glitch does not show a working scanner as disconnected', async () => {
  await reader.reconnect(HINT, 9600);
  ports[0].glitch();
  await tick();
  ports[0].send('CCGP:C6J7\r');
  await tick();
  assert.deepEqual(lines, ['CCGP:C6J7']);
  assert.equal(states.at(-1), 'connected');
});

test('closing by hand ends as idle and frees the port for other programs', async () => {
  await reader.choose(9600);
  assert.equal(ports[0].opened, true);
  await reader.close();
  assert.equal(ports[0].opened, false);
  assert.equal(reader.open, false);
  assert.equal(states.at(-1), 'idle');
});
