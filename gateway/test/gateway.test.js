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
  const target = 'https://numi-dashboard.pages.dev';

  test('GET /dashboard and GET / redirect to the Pages dashboard', async () => {
    for (const path of ['/dashboard', '/']) {
      const res = await gateway.fetch(new Request(`https://gateway.example.com${path}`), { DASHBOARD_URL: target }, {});
      assert.equal(res.status, 302);
      assert.equal(res.headers.get('location'), target);
      assert.equal(res.headers.get('cache-control'), 'no-store');
    }
  });

  test('missing DASHBOARD_URL returns 503 instead of an open redirect', async () => {
    const res = await gateway.fetch(new Request('https://gateway.example.com/dashboard'), {}, {});
    assert.equal(res.status, 503);
  });

  test('redirect target cannot be chosen by the caller', async () => {
    const res = await gateway.fetch(new Request('https://gateway.example.com/dashboard?next=https://evil.example'), { DASHBOARD_URL: target }, {});
    assert.equal(res.headers.get('location'), target);
  });

  test('POST /dashboard is not a redirect', async () => {
    const res = await gateway.fetch(new Request('https://gateway.example.com/dashboard', { method: 'POST' }), { DASHBOARD_URL: target }, {});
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
    // Like real fetch: reject at once if the signal is already aborted (the forced
    // 0 ms timer can fire before fetch is called), otherwise on the abort event.
    const m = mockFetch((url, init) => new Promise((_, reject) => {
      const fail = () => { const e = new Error('aborted'); e.name = 'AbortError'; reject(e); };
      if (init.signal.aborted) return fail();
      init.signal.addEventListener('abort', fail);
    }));
    const realSetTimeout = globalThis.setTimeout;
    globalThis.setTimeout = (fn) => realSetTimeout(fn, 0); // fire the 25s timeout immediately
    try {
      await gateway.processEventDirect(baseEvent, env);
      assert.equal(m.slackPosts.length, 1);
      // Apps Script keeps running and posts the reply itself: say it will follow, never "resend".
      assert.match(m.slackPosts[0].text, /masih memproses pesanmu, balasannya menyusul/);
      assert.match(m.slackPosts[0].text, /Jangan kirim ulang/);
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

describe('Internal notify (Apps Script → Worker → Slack)', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const AppsScriptAuth = require('../../apps-script/src/AuthSecurity.js');
  const secret = 'notify-shared-secret';
  const env = { GATEWAY_SHARED_SECRET: secret, SLACK_BOT_TOKEN: 'xoxb-test' };
  const notification = { channel: 'slack', target: 'C0TESTCHAN', text: '📊 *Laporan harian — Jumat, 28 Nov 2026*\nPengeluaran: Rp45.000', kind: 'daily_report' };

  function capture(slackResponse = { ok: true }) {
    const posts = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      if (String(url).includes('slack.com')) { posts.push(JSON.parse(init.body)); return new Response(JSON.stringify(slackResponse)); }
      throw new Error('unexpected fetch ' + url);
    };
    return { posts, restore: () => { globalThis.fetch = original; } };
  }
  const post = (body) => new Request('https://gw.example.com/internal/notify', { method: 'POST', body: JSON.stringify(body) });

  test('envelope signed by the Apps Script code (non-ASCII text) is accepted and posted to Slack', async () => {
    const m = capture();
    try {
      const envelope = AppsScriptAuth.signEnvelope({ action: 'notify', notification }, secret);
      const res = await gateway.fetch(post(envelope), env, {});
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { ok: true });
      assert.equal(m.posts.length, 1);
      assert.equal(m.posts[0].channel, 'C0TESTCHAN');
      assert.equal(m.posts[0].text, notification.text);
    } finally { m.restore(); }
  });

  test('staging prefixes the notification', async () => {
    const m = capture();
    try {
      const envelope = AppsScriptAuth.signEnvelope({ action: 'notify', notification }, secret);
      await gateway.fetch(post(envelope), { ...env, ENVIRONMENT: 'staging' }, {});
      assert.match(m.posts[0].text, /^🧪 \[STAGING\] 📊/);
    } finally { m.restore(); }
  });

  test('wrong secret, tampered payload and stale timestamp are rejected without posting', async () => {
    const m = capture();
    try {
      const bad = AppsScriptAuth.signEnvelope({ action: 'notify', notification }, 'other-secret');
      assert.equal((await gateway.fetch(post(bad), env, {})).status, 401);

      const tampered = AppsScriptAuth.signEnvelope({ action: 'notify', notification }, secret);
      tampered.payload.notification = { ...notification, target: 'C0ATTACKER' };
      assert.equal((await gateway.fetch(post(tampered), env, {})).status, 401);

      const stale = AppsScriptAuth.signEnvelope({ action: 'notify', notification }, secret);
      stale.timestamp -= 3600;
      assert.equal((await gateway.fetch(post(stale), env, {})).status, 401);

      assert.equal(m.posts.length, 0);
    } finally { m.restore(); }
  });

  test('missing GATEWAY_SHARED_SECRET fails closed', async () => {
    const envelope = AppsScriptAuth.signEnvelope({ action: 'notify', notification }, secret);
    const res = await gateway.fetch(post(envelope), { SLACK_BOT_TOKEN: 'xoxb-test' }, {});
    assert.equal(res.status, 500);
  });

  test('invalid target, unknown channel and unknown action are refused', async () => {
    const m = capture();
    try {
      const sign = (p) => post(AppsScriptAuth.signEnvelope(p, secret));
      let res = await gateway.fetch(sign({ action: 'notify', notification: { ...notification, target: '#general' } }), env, {});
      assert.equal(res.status, 502);
      assert.match((await res.json()).error, /tidak valid/);
      res = await gateway.fetch(sign({ action: 'notify', notification: { ...notification, channel: 'whatsapp' } }), env, {});
      assert.match((await res.json()).error, /belum didukung/);
      res = await gateway.fetch(sign({ action: 'deleteEverything' }), env, {});
      assert.equal(res.status, 400);
      assert.equal(m.posts.length, 0);
    } finally { m.restore(); }
  });

  test('Slack errors are returned so the dashboard can show them', async () => {
    const m = capture({ ok: false, error: 'not_in_channel' });
    try {
      const res = await gateway.fetch(post(AppsScriptAuth.signEnvelope({ action: 'notify', notification }, secret)), env, {});
      assert.equal(res.status, 502);
      assert.equal((await res.json()).error, 'Slack: not_in_channel');
    } finally { m.restore(); }
  });
});

describe('Daily-limit alerts from processEvent', () => {
  test('alerts returned by Apps Script are delivered after the chat reply', async () => {
    const posts = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      if (String(url).includes('slack.com')) { posts.push(JSON.parse(init.body)); return new Response(JSON.stringify({ ok: true })); }
      return new Response(JSON.stringify({
        success: true,
        data: {
          reply: { text: '✅ Tersimpan' },
          notifications: [{ channel: 'slack', target: 'C0ALERTS1', text: '⚠️ Batas harian terlampaui', kind: 'daily_limit_alert' }]
        }
      }));
    };
    try {
      await gateway.processEventDirect(
        { event_id: 'Ev9', channel: 'slack', reply_context: { channel: 'D0CHAT', thread_ts: null } },
        { APPS_SCRIPT_WEBAPP_URL: 'https://script.example.com/exec', GATEWAY_SHARED_SECRET: 's', SLACK_BOT_TOKEN: 'xoxb-test' }
      );
      assert.deepEqual(posts.map(p => [p.channel, p.text]), [['D0CHAT', '✅ Tersimpan'], ['C0ALERTS1', '⚠️ Batas harian terlampaui']]);
    } finally { globalThis.fetch = original; }
  });
});

describe('Slack slash command /numi', async () => {
  const { isSlackResponseUrl, runSlashCommand } = await import('../src/slashCommands.js');
  const signingSecret = 'slash-signing-secret';
  const env = {
    SLACK_SIGNING_SECRET: signingSecret, OWNER_SLACK_USER_ID: 'U0OWNER',
    APPS_SCRIPT_WEBAPP_URL: 'https://script.example.com/exec', GATEWAY_SHARED_SECRET: 'gw-secret'
  };
  const RESPONSE_URL = 'https://hooks.slack.com/commands/T1/123/abc';

  async function slashRequest(fields, secret = signingSecret) {
    const body = new URLSearchParams(Object.assign({
      command: '/numi', text: 'hari', user_id: 'U0OWNER', channel_id: 'C0CHAN', response_url: RESPONSE_URL, trigger_id: '1.2.3'
    }, fields)).toString();
    const ts = Math.floor(Date.now() / 1000);
    const hex = await computeHmacSha256(`v0:${ts}:${body}`, secret);
    return new Request('https://gw.example.com/webhooks/slack/commands', {
      method: 'POST',
      headers: { 'x-slack-signature': `v0=${hex}`, 'x-slack-request-timestamp': String(ts), 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    });
  }

  function mockFetch(appsScriptBody = { success: true, data: { reply: { text: '💸 *Hari ini* — Rp45.000' } } }) {
    const calls = { appsScript: [], slack: [] };
    const original = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      if (String(url).startsWith('https://hooks.slack.com/')) { calls.slack.push({ url: String(url), body: JSON.parse(init.body) }); return new Response('ok'); }
      if (String(url).startsWith('https://script.example.com/')) { calls.appsScript.push(JSON.parse(init.body)); return new Response(JSON.stringify(appsScriptBody)); }
      throw new Error('unexpected fetch ' + url);
    };
    return { calls, restore: () => { globalThis.fetch = original; } };
  }
  const ctxCollect = () => { const tasks = []; return { tasks, waitUntil: (p) => tasks.push(p) }; };

  test('owner command: instant ephemeral ack, then a signed Apps Script call and the answer via response_url', async () => {
    const m = mockFetch();
    try {
      const ctx = ctxCollect();
      const res = await gateway.fetch(await slashRequest({ text: '  hari  ' }), { ...env, DASHBOARD_URL: 'https://numi.pages.dev' }, ctx);
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { response_type: 'ephemeral', text: '⏳ Sebentar, Numi cek dulu…' });
      await Promise.all(ctx.tasks);
      assert.equal(m.calls.appsScript.length, 1);
      const envelope = m.calls.appsScript[0];
      assert.deepEqual(envelope.payload, {
        action: 'slashCommand',
        command: {
          text: 'hari',
          name: '/numi',
          user_id: 'U0OWNER',
          channel_id: 'C0CHAN',
          trigger_id: '1.2.3',
          dashboard_url: 'https://numi.pages.dev'
        }
      });
      // Verified by the real Apps Script verifier (cross-component check).
      const { createRequire } = await import('node:module');
      const AppsScriptAuth = createRequire(import.meta.url)('../../apps-script/src/AuthSecurity.js');
      assert.equal(AppsScriptAuth.verifyEnvelope(envelope, 'gw-secret').isValid, true);
      assert.equal(AppsScriptAuth.verifyEnvelope(envelope, 'other').isValid, false);
      assert.deepEqual(m.calls.slack, [{ url: RESPONSE_URL, body: { response_type: 'ephemeral', replace_original: true, text: '💸 *Hari ini* — Rp45.000' } }]);
    } finally { m.restore(); }
  });

  test('the typed command name is forwarded; a malformed one falls back to /numi', async () => {
    const m = mockFetch();
    try {
      const ctx = ctxCollect();
      await gateway.fetch(await slashRequest({ command: '/numi-staging' }), env, ctx);
      await gateway.fetch(await slashRequest({ command: '<!here>' }), env, ctx);
      await Promise.all(ctx.tasks);
      assert.deepEqual(m.calls.appsScript.map(e => e.payload.command.name), ['/numi-staging', '/numi']);
    } finally { m.restore(); }
  });

  test('staging labels both the ack and the answer', async () => {
    const m = mockFetch();
    try {
      const ctx = ctxCollect();
      const res = await gateway.fetch(await slashRequest({}), { ...env, ENVIRONMENT: 'staging' }, ctx);
      assert.match((await res.json()).text, /^🧪 \[STAGING\] ⏳/);
      await Promise.all(ctx.tasks);
      assert.match(m.calls.slack[0].body.text, /^🧪 \[STAGING\] 💸/);
    } finally { m.restore(); }
  });

  test('bad signature → 401; non-owner → polite refusal; neither reaches Apps Script', async () => {
    const m = mockFetch();
    try {
      const ctx = ctxCollect();
      assert.equal((await gateway.fetch(await slashRequest({}, 'wrong-secret'), env, ctx)).status, 401);
      const res = await gateway.fetch(await slashRequest({ user_id: 'U0STRANGER' }), env, ctx);
      assert.match((await res.json()).text, /hanya untuk pemilik/);
      const noOwner = await gateway.fetch(await slashRequest({}), { ...env, OWNER_SLACK_USER_ID: '' }, ctx);
      assert.match((await noOwner.json()).text, /hanya untuk pemilik/);
      assert.equal(ctx.tasks.length, 0);
      assert.equal(m.calls.appsScript.length, 0);
    } finally { m.restore(); }
  });

  test('response_url must be a Slack commands URL (no posting data elsewhere)', async () => {
    assert.equal(isSlackResponseUrl(RESPONSE_URL), true);
    assert.equal(isSlackResponseUrl('https://evil.example.com/commands/x'), false);
    assert.equal(isSlackResponseUrl('http://hooks.slack.com/commands/x'), false);
    assert.equal(isSlackResponseUrl('https://hooks.slack.com.evil.com/commands/x'), false);
    assert.equal(isSlackResponseUrl('https://hooks.slack.com/services/x'), false);
    const ctx = ctxCollect();
    const res = await gateway.fetch(await slashRequest({ response_url: 'https://evil.example.com/commands/x' }), env, ctx);
    assert.equal(res.status, 400);
    assert.equal(ctx.tasks.length, 0);
  });

  test('missing signing secret fails closed; ssl_check is acknowledged', async () => {
    assert.equal((await gateway.fetch(await slashRequest({}), { ...env, SLACK_SIGNING_SECRET: '' }, ctxCollect())).status, 500);
    const ctx = ctxCollect();
    const res = await gateway.fetch(await slashRequest({ ssl_check: '1' }), env, ctx);
    assert.equal(res.status, 200);
    assert.equal(ctx.tasks.length, 0);
  });

  test('Apps Script errors and timeouts become a short ephemeral message', async () => {
    const m = mockFetch({ success: false, error: { code: 'COMMAND_FAILED', message: 'Data belum bisa diambil. Coba lagi sebentar.' } });
    try {
      await runSlashCommand(env, { text: 'hari', response_url: RESPONSE_URL });
      assert.equal(m.calls.slack[0].body.text, '⚠️ Data belum bisa diambil. Coba lagi sebentar.');
    } finally { m.restore(); }

    const original = globalThis.fetch;
    const posted = [];
    globalThis.fetch = async (url, init = {}) => {
      if (String(url).startsWith('https://hooks.slack.com/')) { posted.push(JSON.parse(init.body)); return new Response('ok'); }
      const err = new Error('aborted'); err.name = 'AbortError'; throw err;
    };
    try {
      await runSlashCommand(env, { text: 'hari', response_url: RESPONSE_URL });
      assert.match(posted[0].text, /lebih lama dari biasanya/);
    } finally { globalThis.fetch = original; }
  });

  test('very long answers are truncated under Slack\'s limit', async () => {
    const m = mockFetch({ success: true, data: { reply: { text: 'x'.repeat(5000) } } });
    try {
      await runSlashCommand(env, { text: 'terakhir', response_url: RESPONSE_URL });
      assert.ok(m.calls.slack[0].body.text.length <= 3902);
    } finally { m.restore(); }
  });
});

describe('Reply delivered by Apps Script', () => {
  const env = { APPS_SCRIPT_WEBAPP_URL: 'https://script.example.com/exec', GATEWAY_SHARED_SECRET: 's', SLACK_BOT_TOKEN: 'xoxb-test' };
  const event = { event_id: 'Ev10', channel: 'slack', reply_context: { channel: 'C0CHAT123', thread_ts: '1795708840.000100' } };
  function run(body) {
    const posts = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      if (String(url).includes('slack.com')) { posts.push(JSON.parse(init.body)); return new Response(JSON.stringify({ ok: true })); }
      return new Response(JSON.stringify(body));
    };
    return gateway.processEventDirect(event, env).then(() => posts).finally(() => { globalThis.fetch = original; });
  }

  test('reply_delivered: the Worker posts nothing (no duplicate reply or alert)', async () => {
    const posts = await run({ success: true, reply_delivered: true, data: { reply: { text: 'Sip!' }, notifications: [], timings: { ai_ms: 1, save_ms: 2, deliver_ms: 3, total_ms: 6 } } });
    assert.deepEqual(posts, []);
  });

  test('without reply_delivered the Worker still posts (fallback when GATEWAY_URL is missing)', async () => {
    const posts = await run({ success: true, data: { reply: { text: 'Sip!' } } });
    assert.deepEqual(posts.map(p => [p.channel, p.thread_ts, p.text]), [['C0CHAT123', '1795708840.000100', 'Sip!']]);
  });

  test('/internal/notify posts chat replies into the thread; a malformed thread_ts is dropped', async () => {
    const { createRequire } = await import('node:module');
    const AppsScriptAuth = createRequire(import.meta.url)('../../apps-script/src/AuthSecurity.js');
    const posts = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => { posts.push(JSON.parse(init.body)); return new Response(JSON.stringify({ ok: true })); };
    try {
      const send = (n) => gateway.fetch(new Request('https://gw.example.com/internal/notify', {
        method: 'POST', body: JSON.stringify(AppsScriptAuth.signEnvelope({ action: 'notify', notification: n }, 'notify-secret'))
      }), { GATEWAY_SHARED_SECRET: 'notify-secret', SLACK_BOT_TOKEN: 'xoxb-test' }, {});
      assert.equal((await send({ channel: 'slack', target: 'C0CHAT123', thread_ts: '1795708840.000100', text: 'Sip!', kind: 'chat_reply' })).status, 200);
      assert.equal((await send({ channel: 'slack', target: 'C0CHAT123', thread_ts: '<!here>', text: 'x', kind: 'chat_reply' })).status, 200);
      assert.equal(posts[0].thread_ts, '1795708840.000100');
      assert.equal(posts[1].thread_ts, undefined);
    } finally { globalThis.fetch = original; }
  });
});
