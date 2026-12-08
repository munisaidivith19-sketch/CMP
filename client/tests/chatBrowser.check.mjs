// Optional real-Chromium check: CHROME_PATH=... node tests/chatBrowser.check.mjs
// Uses a fresh temporary profile, synthetic accounts, and no running CMP backend.
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const profile = await mkdtemp(join(tmpdir(), 'cmp-chat-web-check-'));
const chrome = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const require = createRequire(import.meta.url);
const vite = spawn(process.execPath, [join(dirname(require.resolve('vite/package.json')), 'bin/vite.js'), '--host', '127.0.0.1', '--port', '5187', '--strictPort', '--bypass-lock'], { windowsHide: true, stdio: 'ignore' });
const browser = spawn(chrome, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=9337', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
const sockets = [];
const keepAlive = setInterval(() => {}, 1000);
const waitFor = async (url) => {
  for (let i = 0; i < 300; i++) {
    try { const r = await fetch(url); if (r.ok) return r; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error(`Timed out starting isolated browser harness: ${url}`);
};
async function tab() {
  const target = await (await fetch('http://127.0.0.1:9337/json/new?about:blank', { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl); sockets.push(ws);
  await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }));
  let seq = 0;
  const pending = new Map();
  ws.addEventListener('message', ({ data }) => {
    const value = JSON.parse(data);
    if (!value.id) return;
    const p = pending.get(value.id); pending.delete(value.id);
    if (value.error) p.reject(Error(value.error.message)); else p.resolve(value.result);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(`CDP timeout: ${method}`)), 15000);
    const id = ++seq; pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } }); ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  await send('Page.enable');
  await send('Page.navigate', { url: 'http://127.0.0.1:5187/tests/chat-browser.html' });
  for (let i = 0; i < 100; i++) {
    if (await evaluate('location.pathname === "/tests/chat-browser.html" && document.readyState === "complete"')) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  return { send, evaluate };
}
try {
  await Promise.all([waitFor('http://127.0.0.1:5187/tests/chat-browser.html'), waitFor('http://127.0.0.1:9337/json/version')]);
  const a = await tab(), b = await tab();
  const setup = `(async () => {
    window.cryptoModule = await import('/src/services/e2eCrypto.js');
    window.keys = await import('/src/services/chatDeviceStore.js');
    window.alerts = await import('/src/services/chatAlerts.js');
    window.policy = await import('/src/utils/chatSession.js');
    return true;
  })()`;
  await Promise.all([a.evaluate(setup), b.evaluate(setup)]);
  const claims = await Promise.all([a.evaluate('alerts.claimAlert("same-account:same-message")'), b.evaluate('alerts.claimAlert("same-account:same-message")')]);
  assert.equal(claims.filter(Boolean).length, 1);
  const saved = await a.evaluate(`(async () => {
    const device = { userId: 'test-account', deviceId: 'web-device', ...await cryptoModule.generateDeviceKey() };
    await keys.saveDeviceRecord(device);
    const envelope = await cryptoModule.encryptMessage('6650a1b2c3d4e5f601234567', 'Readable after reload', [device]);
    return { publicKey: device.publicKey, envelope };
  })()`);
  await a.send('Page.reload');
  await new Promise((r) => setTimeout(r, 500));
  await a.evaluate(setup);
  const opened = await a.evaluate(`(async () => {
    const device = await keys.loadDeviceRecord('test-account');
    const text = await policy.savedPreview({ allowed: true, message: { e2e: ${JSON.stringify(saved.envelope)} }, conversationId: '6650a1b2c3d4e5f601234567', userId: 'test-account', load: keys.loadDeviceRecord, decrypt: cryptoModule.decryptMessage });
    return { text, publicKey: device.publicKey, extractable: device.privateKey.extractable };
  })()`);
  assert.equal(opened.text, 'Readable after reload');
  assert.equal(opened.publicKey, saved.publicKey);
  assert.equal(opened.extractable, false);
  const empty = await b.evaluate(`policy.savedPreview({ allowed: true, message: { e2e: ${JSON.stringify(saved.envelope)} }, conversationId: '6650a1b2c3d4e5f601234567', userId: 'new-account', load: keys.loadDeviceRecord, decrypt: cryptoModule.decryptMessage })`);
  assert.equal(empty, 'New message');
  assert.equal(await b.evaluate('(async () => (await keys.loadDeviceRecord("new-account")) == null)()'), true);
  const newDevice = await b.evaluate(`(async () => {
    const device = { userId: 'new-account', deviceId: 'new-browser-device', ...await cryptoModule.generateDeviceKey() };
    await keys.saveDeviceRecord(device);
    const options = { allowed: true, conversationId: '6650a1b2c3d4e5f601234567', userId: 'new-account', load: keys.loadDeviceRecord, decrypt: cryptoModule.decryptMessage };
    const old = await policy.savedPreview({ ...options, message: { e2e: ${JSON.stringify(saved.envelope)} } });
    const e2e = await cryptoModule.encryptMessage(options.conversationId, 'Subsequent message', [device]);
    const next = await policy.savedPreview({ ...options, message: { e2e } });
    const hidden = await policy.savedPreview({ ...options, allowed: false, message: { e2e } });
    return { old, next, hidden };
  })()`);
  assert.deepEqual(newDevice, { old: 'New message', next: 'Subsequent message', hidden: 'New message' });
  console.log('PASS: real Chromium atomic cross-tab claims, IndexedDB non-extractable key across reload, local preview decryption, missing-key fallback without registration, new-device old-history exclusion and subsequent-message decryption, hidden previews.');
} finally {
  clearInterval(keepAlive);
  sockets.forEach((s) => s.close()); browser.kill(); vite.kill();
  await new Promise((r) => setTimeout(r, 1000));
  // Only the exact temporary profile created above is removed.
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
