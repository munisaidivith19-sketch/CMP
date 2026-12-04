// Local-only browser smoke test. Uses a disposable database and two generated
// accounts, never the development or deployed database. Build client first.
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

process.env.NODE_ENV = 'test';
process.env.DB_TARGET = 'local';
process.env.TEST_MONGO_URI = 'mongodb://127.0.0.1:27017/cmp_chat_browser_test';
process.env.FCM_SERVICE_ACCOUNT = '{}';
process.env.FCM_SERVICE_ACCOUNT_FILE = 'disabled-for-local-tests';
process.env.API_RATE_LIMIT = '100000';
const { startServer, PASSWORD } = await import('../tests/helpers.js');
const packagePath = process.env.CHAT_PLAYWRIGHT_PATH || path.join(process.env.TEMP || '/tmp', 'cmp-chat-browser/node_modules/playwright/index.mjs');
const { chromium } = await import(pathToFileURL(packagePath).href);
const ctx = await startServer();
let browser;
try {
  const a = await ctx.createUser({ name: 'Chat Browser Sender', department: 'CSE', section: 'A' });
  const b = await ctx.createUser({ name: 'Chat Browser Recipient', department: 'CSE', section: 'A' });
  const auth = await ctx.loginWeb(a);
  const conversation = await ctx.request('POST', '/chat/conversations', { token: auth.token, body: { participantIds: [String(b._id)] } });
  assert.equal(conversation.status, 201);
  const id = conversation.body._id;
  browser = await chromium.launch({ headless: true });
  const sender = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const recipient = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const pageA = await sender.newPage();
  const pageB = await recipient.newPage();
  const errors = [];
  for (const page of [pageA, pageB]) page.on('pageerror', (error) => errors.push(error.message));
  async function login(page, user) {
    await page.goto(`${ctx.base}/login`);
    await page.getByLabel('Email', { exact: true }).fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForURL((url) => !url.pathname.includes('login'));
  }
  async function send(text) {
    const response = pageA.waitForResponse((r) => r.url().endsWith(`/chat/conversations/${id}/messages`) && r.request().method() === 'POST');
    await pageA.getByRole('textbox', { name: 'Message', exact: true }).fill(text);
    await pageA.getByRole('button', { name: 'Send', exact: true }).click();
    const r = await response;
    assert.equal(r.status(), 201);
    return (await r.json())._id;
  }
  async function tick(messageId, label) {
    await pageA.locator(`[id="msg-${messageId}"]`).getByLabel(label, { exact: true }).waitFor({ timeout: 15000 });
  }
  await login(pageA, a);
  await pageA.goto(`${ctx.base}/chat/${id}`);
  const first = await send('Saved while the recipient is offline');
  await tick(first, 'Sent');
  console.log('PASS: offline recipient leaves one grey tick');

  await login(pageB, b);
  await pageB.goto(`${ctx.base}/chat`);
  await pageB.getByPlaceholder('Search chats').waitFor();
  const second = await send('Received without opening this thread');
  await tick(second, 'Delivered');
  console.log('PASS: receipt on another page gives two grey ticks, not read');

  await pageB.goto(`${ctx.base}/chat/${id}`);
  await pageB.bringToFront();
  await tick(second, 'Read');
  await tick(first, 'Read');
  console.log('PASS: opening focused thread produces blue read ticks');
  await pageA.reload();
  await tick(second, 'Read');
  console.log('PASS: read status survives reload');

  await pageA.bringToFront();
  // Headless contexts can each report focus simultaneously. Emulate the
  // browser's hidden-tab visibility explicitly, rather than relying on its UI.
  await pageB.evaluate(() => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }));
  const background = await send('A background thread must not mark this as read');
  await tick(background, 'Delivered');
  await pageB.evaluate(() => { delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); });
  await pageB.bringToFront();
  await tick(background, 'Read');
  console.log('PASS: simulated hidden thread acknowledges delivery but waits for visibility to read');

  await recipient.setOffline(true);
  await pageA.bringToFront();
  const third = await send('Catch up after reconnect');
  await tick(third, 'Sent');
  await recipient.setOffline(false);
  await pageB.reload();
  await pageB.bringToFront();
  await tick(third, 'Read');
  console.log('PASS: reconnect/history catches up delivery and read status');

  assert.deepEqual(errors, [], 'no browser runtime errors');
  await pageA.screenshot({ path: path.join(process.env.TEMP || '/tmp', 'cmp-chat-ticks.png'), fullPage: true });
  console.log('PASS: no browser runtime errors; screenshot saved to temporary folder');
} finally {
  await browser?.close();
  await ctx.stop();
}
