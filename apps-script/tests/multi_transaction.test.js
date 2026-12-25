/**
 * Regression: one chat message with several transactions
 * ("rujak buah 17rb, makan warteg 18rb dan es teh 5rb pakai blu bca semua")
 * used to save only the first item, then crash with "Invalid amount type: undefined",
 * because each item ran the per-message idempotency check separately.
 */
const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { TransactionService } = require('../src/TransactionService.js');
const { ApiHandler } = require('../src/ApiHandler.js');

const accounts = [{ account_id: 'acc_blu', account_name: 'blu BCA', is_active: true }];
const categories = [
  { category_id: 'cat_food', category_name: 'Makan', category_type: 'expense', is_active: true },
  { category_id: 'cat_drink', category_name: 'Minuman', category_type: 'expense', is_active: true }
];
const ITEMS = [
  { type: 'expense', amount: 17000, description: 'Rujak buah', category_id: 'cat_food', account_id: 'acc_blu', date: '2026-11-28', confidence: 0.95 },
  { type: 'expense', amount: 18000, description: 'Makan warteg', category_id: 'cat_food', account_id: 'acc_blu', date: '2026-11-28', confidence: 0.95 },
  { type: 'expense', amount: 5000, description: 'Es teh', category_id: 'cat_drink', account_id: 'acc_blu', date: '2026-11-28', confidence: 0.95 }
];

let txns, events, audits, service;
beforeEach(() => {
  txns = [];
  events = new Map();
  audits = [];
  service = new TransactionService({
    Transactions: { insert: (t) => { txns.push(t); return t; }, list: () => txns.slice() },
    Accounts: { listActive: () => accounts },
    Categories: { listActive: () => categories },
    AuditLogs: { log: (e) => audits.push(e) },
    ProcessedEvents: {
      findByEventKey: (k) => events.get(k) || null,
      markEvent: (r) => events.set(r.event_key, Object.assign({}, events.get(r.event_key), r))
    }
  });
});

describe('processTransactionBatch', () => {
  test('saves every item of one message and completes the event with all IDs', () => {
    const res = service.processTransactionBatch(ITEMS, { accounts, categories, event_key: 'slack:Ev1' });
    assert.equal(res.status, 'saved');
    assert.equal(res.transactions.length, 3);
    assert.deepEqual(txns.map(t => t.amount), [17000, 18000, 5000]);
    assert.equal(new Set(txns.map(t => t.transaction_id)).size, 3, 'unique IDs');
    assert.equal(audits.length, 3);
    const ev = events.get('slack:Ev1');
    assert.equal(ev.status, 'completed');
    assert.deepEqual(JSON.parse(ev.transaction_ids), txns.map(t => t.transaction_id));
  });

  test('a retry of the same message saves nothing more', () => {
    service.processTransactionBatch(ITEMS, { accounts, categories, event_key: 'slack:Ev1' });
    const again = service.processTransactionBatch(ITEMS, { accounts, categories, event_key: 'slack:Ev1' });
    assert.equal(again.status, 'duplicate');
    assert.equal(txns.length, 3);
  });

  test('one invalid item saves none, marks the event failed, and allows a corrected resend', () => {
    const bad = [ITEMS[0], Object.assign({}, ITEMS[1], { amount: undefined })];
    assert.throws(() => service.processTransactionBatch(bad, { accounts, categories, event_key: 'slack:Ev2' }));
    assert.equal(txns.length, 0, 'no half-saved message');
    assert.equal(events.get('slack:Ev2').status, 'failed');
    const ok = service.processTransactionBatch(ITEMS, { accounts, categories, event_key: 'slack:Ev2' });
    assert.equal(ok.status, 'saved');
    assert.equal(txns.length, 3);
  });

  test('single createTransaction still works and still dedupes', () => {
    assert.equal(service.createTransaction(ITEMS[0], { accounts, categories }, { event_key: 'slack:Ev3' }).status, 'saved');
    const dup = service.createTransaction(ITEMS[0], { accounts, categories }, { event_key: 'slack:Ev3' });
    assert.equal(dup.status, 'duplicate');
    assert.equal(dup.transaction, null);
  });
});

describe('ApiHandler with a multi-item message', () => {
  const handler = () => new ApiHandler({
    repositories: {
      Accounts: { listActive: () => accounts },
      Categories: { listActive: () => categories },
      ProcessedEvents: { getEvent: (k) => events.get(k) || null }
    },
    gemini: { extractFromText: () => ({ intent: 'create_transaction', needs_clarification: false, transactions: ITEMS }) },
    transactionService: service,
    notifications: null
  });
  const event = { channel: 'slack', event_id: 'Ev9', text: 'rujak buah 17rb, makan warteg 18rb dan es teh 5rb pakai blu bca semua' };

  test('replies with all three items and the total', () => {
    const res = handler().processEvent(event, 'corr1');
    assert.equal(res.success, true, JSON.stringify(res.error));
    assert.equal(res.data.transactions.length, 3);
    const text = res.data.reply.text;
    assert.match(text, /Sip! 3 transaksi sudah tercatat ✨/);
    assert.match(text, /1\. Rujak buah — Rp17\.000 \(Makan\)/);
    assert.match(text, /2\. Makan warteg — Rp18\.000 \(Makan\)/);
    assert.match(text, /3\. Es teh — Rp5\.000 \(Minuman\)/);
    assert.match(text, /\*Total:\* Rp40\.000/);
  });

  test('a duplicate delivery replies "sudah tersimpan" instead of crashing', () => {
    handler().processEvent(event, 'corr1');
    events.set('slack:Ev9', Object.assign({}, events.get('slack:Ev9'), { status: 'processing' }));
    const res = handler().processEvent(event, 'corr2');
    assert.equal(res.success, true);
    assert.equal(res.data.status, 'duplicate');
    assert.equal(txns.length, 3);
  });
});

describe('Apps Script posts the chat reply itself (no timeout duplicates)', () => {
  const AuthSecurity = require('../src/AuthSecurity.js');
  const secret = 'gw-secret';
  const slackEvent = { channel: 'slack', event_id: 'Ev20', text: 'rujak buah 17rb, makan warteg 18rb dan es teh 5rb pakai blu bca semua', reply_context: { channel: 'C0CHAT123', thread_ts: '1795708840.000100' } };
  function handlerWith(notifications, extract) {
    const h = new ApiHandler({
      repositories: {
        Accounts: { listActive: () => accounts },
        Categories: { listActive: () => categories },
        ProcessedEvents: { getEvent: (k) => events.get(k) || null }
      },
      gemini: { extractFromText: extract || (() => ({ intent: 'create_transaction', needs_clarification: false, transactions: ITEMS })) },
      transactionService: service,
      notifications
    });
    h.getSharedSecret = () => secret;
    return h;
  }
  const post = (h, ev) => h.handlePost(JSON.stringify(AuthSecurity.signEnvelope({ action: 'processEvent', event: ev }, secret, 'corr_d')));

  test('reply and alerts go to the Slack thread via the gateway; response says reply_delivered', () => {
    const sent = [];
    const notify = {
      send: (n) => { sent.push(n); return { ok: true }; },
      checkDailyLimits: () => ['👀 Makan sudah lewat batas harian'],
      getSettings: () => ({ alerts_enabled: true }),
      alertNotifications: (a) => a.map(text => ({ channel: 'slack', target: 'C0ALERTS1', text, kind: 'daily_limit_alert' }))
    };
    const res = post(handlerWith(notify), slackEvent);
    assert.equal(res.success, true);
    assert.equal(res.reply_delivered, true);
    assert.equal(sent[0].target, 'C0CHAT123');
    assert.equal(sent[0].thread_ts, '1795708840.000100');
    assert.equal(sent[0].kind, 'chat_reply');
    assert.match(sent[0].text, /3 transaksi sudah tercatat/);
    assert.deepEqual(sent.slice(1).map(n => n.target), ['C0ALERTS1']);
    assert.deepEqual(res.data.notifications, [], 'Worker must not send the alerts again');
    for (const k of ['load_ms', 'ai_ms', 'save_ms', 'alerts_ms', 'deliver_ms', 'total_ms']) {
      assert.ok(Number.isInteger(res.timings[k]), `timings.${k}`);
    }
    assert.equal(txns.length, 3);
  });

  test('errors are delivered to the thread too', () => {
    const sent = [];
    const res = post(handlerWith({ send: (n) => sent.push(n) }, () => { throw new Error('Gemini API error (HTTP 429)'); }), slackEvent);
    assert.equal(res.success, false);
    assert.equal(res.reply_delivered, true);
    assert.match(sent[0].text, /^Waduh, ada kendala: .*kuota AI/);
    assert.ok(Number.isInteger(res.timings.ai_ms) && Number.isInteger(res.timings.total_ms), 'timings on errors too');
  });

  test('gateway delivery failing (e.g. GATEWAY_URL empty) falls back to the Worker posting', () => {
    const res = post(handlerWith({ send: () => { throw new Error('INVALID_SETTINGS: GATEWAY_URL belum diisi'); }, checkDailyLimits: () => [] }), slackEvent);
    assert.equal(res.success, true);
    assert.equal(res.reply_delivered, undefined);
    assert.match(res.data.reply.text, /3 transaksi sudah tercatat/);
    assert.equal(txns.length, 3, 'saved exactly once regardless of delivery');
  });

  test('Telegram and events without reply_context keep the old path', () => {
    const sent = [];
    const res = post(handlerWith({ send: (n) => sent.push(n), checkDailyLimits: () => [] }), { channel: 'telegram', event_id: 'T1', text: 'x', reply_context: { chat_id: 1 } });
    assert.equal(res.reply_delivered, undefined);
    assert.equal(sent.length, 0);
  });
});
