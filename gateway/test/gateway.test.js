const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const gateway = require('../src/index.js');
const { signEnvelope, computeHmacSha256 } = require('../src/signer.js');
const { verifySlackSignature, normalizeSlackEvent } = require('../src/slack.js');
const { verifyTelegramSecret, normalizeTelegramUpdate } = require('../src/telegram.js');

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
});

describe('Gateway Health Check', () => {
  test('GET /health returns 200 healthy', async () => {
    const req = new Request('https://gateway.example.com/health', { method: 'GET' });
    const res = await gateway.fetch(req, {}, {});
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.status, 'healthy');
  });
});
