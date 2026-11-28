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
    Transactions: { insert: (t) => { txns.push(t); return t; } },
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
