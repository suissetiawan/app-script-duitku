import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import gateway from '../src/index.js';
import { signEnvelope, computeHmacSha256 } from '../src/signer.js';
import { verifySlackSignature, normalizeSlackEvent } from '../src/slack.js';
import { verifyTelegramSecret, normalizeTelegramUpdate } from '../src/telegram.js';

describe('Gateway Signer Tests', () => {
  test('signEnvelope creates valid envelope with HMAC signature', async () => {
    const payload = { action: 'processEvent', event: { text: 'makan 20rb' } };
    const secret = 'test-secret';
    const envelope = await signEnvelope(payload, secret, 'corr_123');

    assert.equal(envelope.version, '1');
    assert.equal(envelope.correlation_id, 'corr_123');
    assert.ok(envelope.nonce);
    assert.ok(envelope.timestamp);
    assert.match(envelope.signature, /^[a-f0-9]{64}$/);
  });
});

describe('Slack Webhook Tests', () => {
  const signingSecret = 'slack_test_signing_secret';

  test('URL Verification challenge is answered directly', async () => {
    const challengeBody = JSON.stringify({
      type: 'url_verification',
      challenge: 'test-challenge-token-xyz'
    });

    const timestamp = Math.floor(Date.now() / 1000);
    const sigBase = `v0:${timestamp}:${challengeBody}`;
    const hex = await computeHmacSha256(sigBase, signingSecret);

    const req = new Request('https://gateway.example.com/webhooks/slack/events', {
      method: 'POST',
      headers: {
        'x-slack-signature': `v0=${hex}`,
        'x-slack-request-timestamp': String(timestamp),
        'Content-Type': 'application/json'
      },
      body: challengeBody
    });

    const res = await gateway.fetch(req, { SLACK_SIGNING_SECRET: signingSecret }, {});
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.challenge, 'test-challenge-token-xyz');
  });

  test('Valid Slack signature acknowledges immediately and enqueues event', async () => {
    const eventBody = JSON.stringify({
      token: 'verification_token',
      event_id: 'Ev123456',
      event: {
        type: 'message',
        user: 'U123',
        text: 'Makan siang 35rb pakai BCA debit',
        ts: '1795708840.000100',
        channel: 'C123'
      }
    });

    const timestamp = Math.floor(Date.now() / 1000);
    const sigBase = `v0:${timestamp}:${eventBody}`;
    const hex = await computeHmacSha256(sigBase, signingSecret);

    const queued = [];
    const mockQueue = {
      send: async (item) => queued.push(item)
    };

    const req = new Request('https://gateway.example.com/webhooks/slack/events', {
      method: 'POST',
      headers: {
        'x-slack-signature': `v0=${hex}`,
        'x-slack-request-timestamp': String(timestamp),
        'Content-Type': 'application/json'
      },
      body: eventBody
    });

    const res = await gateway.fetch(req, {
      SLACK_SIGNING_SECRET: signingSecret,
      OWNER_SLACK_USER_ID: 'U123',
      INBOUND_QUEUE: mockQueue
    }, {});

    assert.equal(res.status, 200);
    assert.equal(queued.length, 1);
    assert.equal(queued[0].channel, 'slack');
    assert.equal(queued[0].text, 'Makan siang 35rb pakai BCA debit');
    assert.equal(queued[0].user_id, 'U123');
  });

  test('Forged Slack signature is rejected with 401', async () => {
    const req = new Request('https://gateway.example.com/webhooks/slack/events', {
      method: 'POST',
      headers: {
        'x-slack-signature': 'v0=forged_bad_signature_hex',
        'x-slack-request-timestamp': String(Math.floor(Date.now() / 1000)),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ event: { text: 'fake' } })
    });

    const res = await gateway.fetch(req, { SLACK_SIGNING_SECRET: signingSecret }, {});
    assert.equal(res.status, 401);
  });

  test('Bot message is ignored without queueing', async () => {
    const norm = normalizeSlackEvent({
      event: {
        type: 'message',
        subtype: 'bot_message',
        text: 'I am a bot'
      }
    });
    assert.equal(norm.ignore, true);
  });
});

describe('Telegram Webhook Tests', () => {
  const secretToken = 'telegram_secret_token_abc';

  test('Valid secret token normalizes update and enqueues', async () => {
    const update = {
      update_id: 998877,
      message: {
        message_id: 42,
        from: { id: 123456 },
        chat: { id: 123456 },
        date: 1795708840,
        text: 'kopi 18rb'
      }
    };

    const queued = [];
    const mockQueue = { send: async (item) => queued.push(item) };

    const req = new Request('https://gateway.example.com/webhooks/telegram', {
      method: 'POST',
      headers: {
        'x-telegram-bot-api-secret-token': secretToken,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(update)
    });

    const res = await gateway.fetch(req, {
      TELEGRAM_WEBHOOK_SECRET: secretToken,
      OWNER_TELEGRAM_USER_ID: '123456',
      INBOUND_QUEUE: mockQueue
    }, {});

    assert.equal(res.status, 200);
    assert.equal(queued.length, 1);
    assert.equal(queued[0].channel, 'telegram');
    assert.equal(queued[0].text, 'kopi 18rb');
    assert.equal(queued[0].event_id, 'tg_998877');
  });

  test('Invalid Telegram secret token is rejected with 401', async () => {
    const req = new Request('https://gateway.example.com/webhooks/telegram', {
      method: 'POST',
      headers: {
        'x-telegram-bot-api-secret-token': 'wrong-secret',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({})
    });

    const res = await gateway.fetch(req, { TELEGRAM_WEBHOOK_SECRET: secretToken }, {});
    assert.equal(res.status, 401);
  });

  test('Telegram endpoint rejects everything when no webhook secret is configured', async () => {
    const queued = [];
    const req = new Request('https://gateway.example.com/webhooks/telegram', {
      method: 'POST',
      body: JSON.stringify({ update_id: 1, message: { message_id: 1, from: { id: 9 }, chat: { id: 9 }, text: 'gaji 100jt' } })
    });
    const res = await gateway.fetch(req, { INBOUND_QUEUE: { send: async (i) => queued.push(i) } }, {});
    assert.equal(res.status, 401);
    assert.equal(queued.length, 0);
  });

  test('Telegram messages are dropped when OWNER_TELEGRAM_USER_ID is not configured', async () => {
    const queued = [];
    const req = new Request('https://gateway.example.com/webhooks/telegram', {
      method: 'POST',
      headers: { 'x-telegram-bot-api-secret-token': secretToken },
      body: JSON.stringify({ update_id: 2, message: { message_id: 2, from: { id: 9 }, chat: { id: 9 }, text: 'kopi 18rb' } })
    });
    const res = await gateway.fetch(req, { TELEGRAM_WEBHOOK_SECRET: secretToken, INBOUND_QUEUE: { send: async (i) => queued.push(i) } }, {});
    assert.equal(res.status, 200);
    assert.equal(queued.length, 0);
  });
});

describe('Dashboard short link', () => {
  const target = 'https://script.google.com/macros/s/EXAMPLE/exec';

  test('GET /dashboard and GET / redirect to the Apps Script dashboard', async () => {
    for (const path of ['/dashboard', '/']) {
      const res = await gateway.fetch(new Request(`https://gateway.example.com${path}`), { APPS_SCRIPT_WEBAPP_URL: target }, {});
      assert.equal(res.status, 302);
      assert.equal(res.headers.get('location'), target);
      assert.equal(res.headers.get('cache-control'), 'no-store');
    }
  });

  test('missing APPS_SCRIPT_WEBAPP_URL returns 503 instead of an open redirect', async () => {
    const res = await gateway.fetch(new Request('https://gateway.example.com/dashboard'), {}, {});
    assert.equal(res.status, 503);
  });

  test('redirect target cannot be chosen by the caller', async () => {
    const res = await gateway.fetch(new Request('https://gateway.example.com/dashboard?next=https://evil.example'), { APPS_SCRIPT_WEBAPP_URL: target }, {});
    assert.equal(res.headers.get('location'), target);
  });

  test('POST /dashboard is not a redirect', async () => {
    const res = await gateway.fetch(new Request('https://gateway.example.com/dashboard', { method: 'POST' }), { APPS_SCRIPT_WEBAPP_URL: target }, {});
    assert.equal(res.status, 404);
  });
});

describe('Gateway Health Check', () => {
  test('GET /health returns 200 healthy', async () => {
    const req = new Request('https://gateway.example.com/health', { method: 'GET' });
    const res = await gateway.fetch(req, {}, {});
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.status, 'healthy');
    assert.equal(data.version, 'unversioned');
  });

  test('GET /health reports the deployed release label', async () => {
    const req = new Request('https://gateway.example.com/health', { method: 'GET' });
    const res = await gateway.fetch(req, { APP_VERSION: 'v1.0.0 (abc1234)' }, {});
    const data = await res.json();
    assert.equal(data.version, 'v1.0.0 (abc1234)');
    assert.equal(data.environment, 'production');
  });

  test('GET /health reports staging environment', async () => {
    const res = await gateway.fetch(new Request('https://gateway.example.com/health'), { ENVIRONMENT: 'staging' }, {});
    assert.equal((await res.json()).environment, 'staging');
  });
});

describe('Slack reply delivery (processEventDirect)', () => {
  const signingSecret = 'slack_test_signing_secret';
  const gasUrl = 'https://script.example.com/exec';
  const baseEvent = {
    event_id: 'Ev777',
    channel: 'slack',
    user_id: 'U123',
    text: 'Makan siang 45rb pakai BCA debit',
    reply_context: { channel: 'D123', thread_ts: null }
  };

  // Records Slack postMessage calls; answers Apps Script with `gasImpl`.
  function mockFetch(gasImpl) {
    const slackPosts = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      if (String(url).startsWith('https://slack.com/api/chat.postMessage')) {
        slackPosts.push(JSON.parse(init.body));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return gasImpl(url, init);
    };
    return { slackPosts, restore: () => { globalThis.fetch = original; } };
  }

  const env = { APPS_SCRIPT_WEBAPP_URL: gasUrl, GATEWAY_SHARED_SECRET: 's', SLACK_BOT_TOKEN: 'xoxb-test' };

  test('saved transaction reply is posted to Slack', async () => {
    const m = mockFetch(async () => new Response(JSON.stringify({
      success: true, data: { reply: { text: '✅ Tersimpan: Makan siang — Rp45.000' } }
    }), { status: 200 }));
    try {
      await gateway.processEventDirect(baseEvent, env);
      assert.equal(m.slackPosts.length, 1);
      assert.equal(m.slackPosts[0].channel, 'D123');
      assert.match(m.slackPosts[0].text, /Rp45\.000/);
      assert.equal('thread_ts' in m.slackPosts[0], false);
    } finally { m.restore(); }
  });

  test('staging replies are labelled; production replies are not', async () => {
    const m = mockFetch(async () => new Response(JSON.stringify({
      success: true, data: { reply: { text: '✅ Tersimpan' } }
    }), { status: 200 }));
    try {
      await gateway.processEventDirect(baseEvent, { ...env, ENVIRONMENT: 'staging' });
      await gateway.processEventDirect(baseEvent, { ...env, ENVIRONMENT: 'production' });
      assert.equal(m.slackPosts[0].text, '🧪 [STAGING] ✅ Tersimpan');
      assert.equal(m.slackPosts[1].text, '✅ Tersimpan');
    } finally { m.restore(); }
  });

  test('staging error replies are labelled too', async () => {
    const m = mockFetch(async () => new Response('<html></html>', { status: 200 }));
    try {
      await gateway.processEventDirect(baseEvent, { ...env, ENVIRONMENT: 'staging' });
      assert.match(m.slackPosts[0].text, /^🧪 \[STAGING\] ⚠️/);
    } finally { m.restore(); }
  });

  test('Apps Script error is reported to Slack instead of staying silent', async () => {
    const m = mockFetch(async () => new Response(JSON.stringify({
      success: false, error: { code: 'AI_UNAVAILABLE', message: 'kuota habis' }
    }), { status: 200 }));
    try {
      await gateway.processEventDirect(baseEvent, env);
      assert.equal(m.slackPosts.length, 1);
      assert.match(m.slackPosts[0].text, /kuota habis/);
    } finally { m.restore(); }
  });

  test('non-JSON Apps Script page (wrong URL / access) is reported to Slack', async () => {
    const m = mockFetch(async () => new Response('<html>Halaman Tidak Ditemukan</html>', { status: 200 }));
    try {
      await gateway.processEventDirect(baseEvent, env);
      assert.equal(m.slackPosts.length, 1);
      assert.match(m.slackPosts[0].text, /bukan JSON/);
    } finally { m.restore(); }
  });

  test('Apps Script timeout is reported to Slack', async () => {
    const m = mockFetch((url, init) => new Promise((_, reject) => {
      init.signal.addEventListener('abort', () => {
        const e = new Error('aborted'); e.name = 'AbortError'; reject(e);
      });
    }));
    const realSetTimeout = globalThis.setTimeout;
    globalThis.setTimeout = (fn) => realSetTimeout(fn, 0); // fire the 25s timeout immediately
    try {
      await gateway.processEventDirect(baseEvent, env);
      assert.equal(m.slackPosts.length, 1);
      assert.match(m.slackPosts[0].text, /terlalu lama/);
    } finally { globalThis.setTimeout = realSetTimeout; m.restore(); }
  });

  test('a failing Slack API call does not throw out of processEventDirect', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = async (url) => String(url).includes('slack.com')
      ? new Response(JSON.stringify({ ok: false, error: 'not_in_channel' }), { status: 200 })
      : new Response(JSON.stringify({ success: true, data: { reply: { text: 'ok' } } }), { status: 200 });
    try {
      await gateway.processEventDirect(baseEvent, env); // must resolve
    } finally { globalThis.fetch = original; }
  });

  async function signedSlackRequest(body, extraHeaders = {}) {
    const raw = JSON.stringify(body);
    const ts = Math.floor(Date.now() / 1000);
    const hex = await computeHmacSha256(`v0:${ts}:${raw}`, signingSecret);
    return new Request('https://gateway.example.com/webhooks/slack/events', {
      method: 'POST',
      headers: { 'x-slack-signature': `v0=${hex}`, 'x-slack-request-timestamp': String(ts), ...extraHeaders },
      body: raw
    });
  }

  const msgBody = { event_id: 'Ev1', event: { type: 'message', user: 'U123', text: 'kopi 18rb', ts: '1.1', channel: 'D1' } };

  test('Slack retry deliveries are acknowledged but not processed again', async () => {
    const queued = [];
    const req = await signedSlackRequest(msgBody, { 'x-slack-retry-num': '1', 'x-slack-retry-reason': 'http_timeout' });
    const res = await gateway.fetch(req, { SLACK_SIGNING_SECRET: signingSecret, INBOUND_QUEUE: { send: async (i) => queued.push(i) } }, {});
    assert.equal(res.status, 200);
    assert.equal(queued.length, 0);
  });

  test('Slack messages are dropped when OWNER_SLACK_USER_ID is not configured', async () => {
    const queued = [];
    const req = await signedSlackRequest(msgBody);
    const res = await gateway.fetch(req, { SLACK_SIGNING_SECRET: signingSecret, INBOUND_QUEUE: { send: async (i) => queued.push(i) } }, {});
    assert.equal(res.status, 200);
    assert.equal(queued.length, 0);
  });

  test('missing SLACK_SIGNING_SECRET rejects instead of using a default', async () => {
    const req = await signedSlackRequest(msgBody);
    const res = await gateway.fetch(req, {}, {});
    assert.equal(res.status, 500);
  });

  test('missing GATEWAY_SHARED_SECRET is reported to Slack, nothing is sent to Apps Script', async () => {
    let gasCalled = false;
    const m = mockFetch(async () => { gasCalled = true; return new Response('{}'); });
    try {
      await gateway.processEventDirect(baseEvent, { APPS_SCRIPT_WEBAPP_URL: gasUrl, SLACK_BOT_TOKEN: 'xoxb-test' });
      assert.equal(gasCalled, false);
      assert.match(m.slackPosts[0].text, /GATEWAY_SHARED_SECRET/);
    } finally { m.restore(); }
  });

  test('messages from a non-owner Slack user are not processed', async () => {
    const queued = [];
    const req = await signedSlackRequest(msgBody);
    const res = await gateway.fetch(req, {
      SLACK_SIGNING_SECRET: signingSecret, OWNER_SLACK_USER_ID: 'UOWNER', INBOUND_QUEUE: { send: async (i) => queued.push(i) }
    }, {});
    assert.equal(res.status, 200);
    assert.equal(queued.length, 0);
  });

  test('message edits and deletions are ignored', () => {
    assert.equal(normalizeSlackEvent({ event: { type: 'message', subtype: 'message_changed', channel: 'D1' } }).ignore, true);
    assert.equal(normalizeSlackEvent({ event: { type: 'message', subtype: 'message_deleted', channel: 'D1' } }).ignore, true);
  });
});
