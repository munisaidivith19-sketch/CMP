// Real IndexedDB + non-extractable WebCrypto keys, isolated Chrome profiles.
// Run with CHAT_TEST_BROWSER pointing to Chrome/Edge. No personal profile is used.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { startServer } from './helpers.js';

async function browser(executable, directory) {
  const child = spawn(executable, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', `--user-data-dir=${directory}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  try {
    let port;
    for (let n = 0; n < 150; n++) {
      try { port = Number((await readFile(join(directory, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); } catch {}
      if (port) break;
      if (child.exitCode !== null) throw new Error('Test browser exited during startup');
      await delay(100);
    }
    if (!port) throw new Error('Test browser debugging port did not start');
    const sockets = [];
    return {
      async page(url) {
        const target = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
        const socket = new WebSocket(target.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
        sockets.push(socket);
        let sequence = 0;
        const pending = new Map();
        socket.onmessage = ({ data }) => {
          const msg = JSON.parse(data);
          if (!pending.has(msg.id)) return;
          const { resolve, reject, timer } = pending.get(msg.id);
          pending.delete(msg.id);
          clearTimeout(timer);
          msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
        };
        const call = (method, params = {}) => new Promise((resolve, reject) => {
          const id = ++sequence;
          const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timed out: ${method}`)); }, 20000);
          pending.set(id, { resolve, reject, timer });
          socket.send(JSON.stringify({ id, method, params }));
        });
        const evaluate = async (expression) => {
          const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
          if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
          return result.result.value;
        };
        // Wait for navigation before importing the application services.
        for (let n = 0; n < 100; n++) {
          if (await evaluate(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`)) break;
          await delay(50);
        }
        return { evaluate, call };
      },
      async close() {
        sockets.forEach((s) => s.close());
        child.kill();
        await exited;
      },
    };
  } catch (err) {
    child.kill();
    await exited;
    throw err;
  }
}

test('browser device persists across tabs/reload and new profiles receive subsequent encrypted messages', {
  skip: !process.env.CHAT_TEST_BROWSER, timeout: 120000,
}, async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'cmp-chat-browser-'));
  let ctx;
  let vite;
  const browsers = [];
  try {
    ctx = await startServer();
    const { createServer } = await import('../../client/node_modules/vite/dist/node/index.js');
    vite = await createServer({
      configFile: false, root: fileURLToPath(new URL('../../client', import.meta.url)),
      cacheDir: join(scratch, 'vite-cache'), publicDir: false,
      server: { host: '127.0.0.1', port: 0, proxy: { '/api': ctx.base } },
      plugins: [{ name: 'blank-chat-test-page', configureServer(server) {
        server.middlewares.use('/__chat_test', (_req, res) => { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><title>Chat service test</title>'); });
      } }],
    });
    await vite.listen();
    const url = `http://127.0.0.1:${vite.httpServer.address().port}/__chat_test`;
    const placement = { department: 'CSE', section: 'A', year: 2 };
    const a = await ctx.loginWeb(await ctx.createUser(placement));
    const b = await ctx.loginWeb(await ctx.createUser(placement));
    const conv = (await ctx.request('POST', '/chat/conversations', { token: a.token, body: { participantIds: [b.user._id] } })).body._id;
    const profile = await browser(process.env.CHAT_TEST_BROWSER, join(scratch, 'original'));
    browsers.push(profile);
    const tab1 = await profile.page(url);
    const tab2 = await profile.page(url);
    const setup = (page, account) => page.evaluate(`(async () => {
      document.cookie = ${JSON.stringify(`${account.csrfCookie}; path=/`)};
      const { store } = await import('/src/app/store.js');
      const { setCredentials } = await import('/src/features/authSlice.js');
      window.chat = await import('/src/services/e2e.js');
      window.store = store;
      window.api = (await import('/src/services/api.js')).api;
      store.dispatch(setCredentials(${JSON.stringify({ user: account.user, accessToken: account.token })}));
      const me = await chat.ensureDevice();
      return { deviceId: me.deviceId, extractable: me.privateKey.extractable };
    })()`);
    const [first, second] = await Promise.all([setup(tab1, a), setup(tab2, a)]);
    assert.equal(first.deviceId, second.deviceId, 'simultaneous first-time tabs retain ONE identity');
    assert.equal(first.extractable, false);
    // Another user on this origin has their own record and cannot reuse A's plaintext cache.
    await setup(tab2, b);
    const send = (page, text) => page.evaluate(`chat.sendSecure(${JSON.stringify(conv)}, ${JSON.stringify(text)},
      payload => store.dispatch(api.endpoints.sendMessage.initiate({ id: ${JSON.stringify(conv)}, ...payload })).unwrap())`);
    const history = async (account, id) => {
      const res = await ctx.request('GET', `/chat/conversations/${conv}/messages`, { token: account.token });
      assert.equal(res.status, 200);
      return res.body.messages.find((m) => m._id === id);
    };
    const open = (page, env) => page.evaluate(`chat.openEnvelope(${JSON.stringify(conv)}, ${JSON.stringify(env)})`);
    const sent = await send(tab1, 'original profile history');
    const delivered = await history(a, sent._id);
    assert.ok(delivered.e2e.keys.some((k) => k.d === first.deviceId), 'registered browser ID is included in history');
    assert.equal(await open(tab1, delivered.e2e), 'original profile history');
    // A history response missing an entry must not poison a later complete envelope.
    const incomplete = { ...delivered.e2e, keys: [] };
    const missing = await open(tab1, incomplete);
    assert.match(missing, /no encrypted key for this browser/);
    assert.equal(await open(tab1, delivered.e2e), 'original profile history');
    await tab1.call('Page.reload');
    await delay(250);
    const reloaded = await setup(tab1, a);
    assert.equal(reloaded.deviceId, first.deviceId, 'reload reuses IndexedDB identity');
    assert.equal(await open(tab1, (await history(a, sent._id)).e2e), 'original profile history', 'no in-memory plaintext needed');
    await send(tab1, 'warm recipient cache');
    const newProfile = await browser(process.env.CHAT_TEST_BROWSER, join(scratch, 'new-browser'));
    browsers.push(newProfile);
    const newcomer = await newProfile.page(url);
    const newDevice = await setup(newcomer, a);
    assert.notEqual(newDevice.deviceId, first.deviceId);
    const oldHistory = await history(a, sent._id);
    assert.ok(!oldHistory.e2e.keys.some((k) => k.d === newDevice.deviceId), 'old message predates the new browser');
    assert.match(await open(newcomer, oldHistory.e2e), /no encrypted key for this browser/);
    // The sender cached recipient keys before newProfile registered: this send
    // exercises E2E_DEVICES_CHANGED -> refetch -> re-encrypt.
    const next = await send(tab1, 'subsequent encrypted message');
    const received = await history(a, next._id);
    assert.ok(received.e2e.keys.some((k) => k.d === newDevice.deviceId));
    assert.equal(await open(newcomer, received.e2e), 'subsequent encrypted message');
    assert.equal(await open(tab1, received.e2e), 'subsequent encrypted message');
    const stored = await ctx.models.Message.findById(next._id).lean();
    assert.equal(stored.body, undefined, 'server stores ciphertext, never plaintext');
    console.log(JSON.stringify({ originalDevice: first.deviceId, afterReload: reloaded.deviceId,
      oldMessageKeyIds: oldHistory.e2e.keys.map((k) => k.d), newDevice: newDevice.deviceId,
      subsequentMessageKeyIds: received.e2e.keys.map((k) => k.d) }));
  } catch (err) {
    console.error('Browser chat regression:', err.message);
    throw err;
  } finally {
    for (const instance of browsers.reverse()) await instance.close();
    await vite?.close();
    await ctx?.stop();
    assert.equal(dirname(resolve(scratch)), resolve(tmpdir()), 'cleanup must stay in the temporary directory');
    await rm(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
