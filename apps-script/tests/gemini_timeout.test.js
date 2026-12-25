/**
 * UrlFetchApp waits up to 6 minutes by default, the same as the Apps Script execution
 * limit, so a stuck Gemini call must be cut off early enough to still answer the owner.
 */
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const GeminiClient = require('../src/GeminiClient.js');

const realNow = Date.now;
afterEach(() => { Date.now = realNow; delete global.UrlFetchApp; });

test('every call has a deadline and a stuck Gemini gives up within the budget', () => {
  let clock = 0;
  const calls = [];
  Date.now = () => clock;
  global.UrlFetchApp = {
    fetch(url, opts) {
      calls.push({ url, opts });
      clock += opts.timeoutSeconds * 1000;
      throw new Error('Timeout');
    }
  };
  assert.throws(() => new GeminiClient('test-key', 'model-a')._callApi({}), /Timeout/);
  assert.ok(calls.length >= 2, 'a fallback model is tried');
  assert.notEqual(calls[0].url, calls[1].url);
  assert.ok(calls.every(c => c.opts.timeoutSeconds > 0 && c.opts.timeoutSeconds <= 20));
  assert.ok(clock <= 50000, `gave up after ${clock} ms`);
});

test('the API key travels in a header, never in the URL', () => {
  let call;
  global.UrlFetchApp = {
    fetch(url, opts) {
      call = { url, opts };
      return { getResponseCode: () => 200, getContentText: () => '{"ok":true}' };
    }
  };
  assert.deepEqual(new GeminiClient('test-key', 'model-a')._callApi({}), { ok: true });
  assert.doesNotMatch(call.url, /test-key|key=/);
  assert.equal(call.opts.headers['x-goog-api-key'], 'test-key');
});
