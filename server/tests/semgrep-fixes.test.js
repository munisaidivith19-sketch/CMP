/**
 * Regressions for the Semgrep findings that were real:
 *  - an ARRAY of valid ids passed `isMongoId()` (it checks each element) and
 *    Mongoose turned it into `$in`; single-id body fields now refuse arrays;
 *  - AES-GCM decryption accepted a truncated (4-byte) authentication tag;
 *  - names, device strings and links went into HTML emails unescaped;
 *  - prototype keys in a query string were written back onto req.query.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startServer } from './helpers.js';
import { body, validationResult } from 'express-validator';
import { singleValue } from '../src/middleware/validate.js';
import { escapeHtml } from '../src/utils/http.js';
import { inputHygieneGuard } from '../src/middleware/security.js';
import { open, seal } from '../src/utils/cipher.js';
import { env } from '../src/config/env.js';

let ctx;
before(async () => {
  ctx = await startServer();
});
after(() => ctx?.stop());

const ID1 = '507f1f77bcf86cd799439011';
const ID2 = '507f1f77bcf86cd799439012';

test('isMongoId alone accepts an array of ids; singleValue refuses it and keeps optional() behaviour', async () => {
  const run = async (chain, value) => {
    const req = { body: value === undefined ? {} : { id: value } };
    await chain().run(req);
    return validationResult(req).isEmpty();
  };
  assert.equal(await run(() => body('id').isMongoId(), [ID1, ID2]), true, 'the gap this fix closes');
  const guarded = () => body('id').custom(singleValue).bail().isMongoId();
  assert.equal(await run(guarded, [ID1, ID2]), false);
  assert.equal(await run(guarded, [ID1]), false);
  assert.equal(await run(guarded, { $ne: null }), false);
  assert.equal(await run(guarded, ID1), true);
  const optional = () => body('id').optional({ values: 'falsy' }).custom(singleValue).bail().isMongoId();
  for (const v of [undefined, null, '']) assert.equal(await run(optional, v), true, `optional ${v}`);
  assert.equal(await run(optional, [ID1]), false);
});

test('a real route refuses an array where one id is expected (attendance correction)', async () => {
  const student = await ctx.createUser({ role: 'student', department: 'CSE', section: 'A' });
  const { token } = await ctx.loginMobile(student);
  const base = { date: new Date().toISOString().slice(0, 10), period: 1, requestedStatus: 'present', reason: 'I was in class that period.' };
  const arr = await ctx.request('POST', '/attendance/corrections', { token, body: { ...base, subjectId: [ID1, ID2] } });
  assert.equal(arr.status, 422, JSON.stringify(arr.body));
  const one = await ctx.request('POST', '/attendance/corrections', { token, body: { ...base, subjectId: ID1 } });
  assert.notEqual(one.status, 422, `a single id passes validation: ${JSON.stringify(one.body)}`);
});

test('chat cipher: round-trips, and refuses a value whose GCM tag is truncated', () => {
  assert.equal(open(seal('hello')), 'hello');
  // An empty message with only the first 4 bytes of its (correct) tag: Node accepts
  // 4-byte tags unless authTagLength is fixed, so this used to decrypt.
  const key = crypto.createHash('sha256').update(String(env.chatKey)).digest();
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.final();
  const forged = `enc:v1:${Buffer.concat([iv, c.getAuthTag().subarray(0, 4)]).toString('base64')}`;
  assert.equal(open(forged), '[message could not be decrypted]');
});

test('escapeHtml neutralises markup in email values', () => {
  assert.equal(escapeHtml('<img src=x onerror=alert(1)> & "q" \'s'), '&lt;img src=x onerror=alert(1)&gt; &amp; &quot;q&quot; &#39;s');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml('https://x.test/claim?token=a&b=1'), 'https://x.test/claim?token=a&amp;b=1');
});

test('query hygiene drops prototype keys instead of writing them back', () => {
  const req = { query: JSON.parse('{"__proto__":["a","b"],"constructor":["c","d"],"page":["1","2"]}') };
  inputHygieneGuard(req, {}, () => {});
  assert.equal(Object.getPrototypeOf(req.query), Object.prototype);
  assert.equal(Object.hasOwn(req.query, '__proto__'), false);
  assert.equal(Object.hasOwn(req.query, 'constructor'), false);
  assert.equal(req.query.page, '2', 'ordinary duplicates still collapse to the last value');
});
