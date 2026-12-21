/**
 * Live check of the multi-turn follow-up prompt against the real model.
 * Synthetic data only. Run with: npm run test:live
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const GeminiClient = require('../../src/GeminiClient.js');

const accounts = [
  { account_id: 'acc_bca_debit', account_name: 'BCA Debit', is_active: true },
  { account_id: 'acc_bri_debit', account_name: 'BRI Debit', is_active: true }
];
const categories = [
  { category_id: 'cat_food', category_name: 'Food & Beverage', category_type: 'expense', is_active: true },
  { category_id: 'cat_transport', category_name: 'Transportation', category_type: 'expense', is_active: true }
];
const base = { accounts, categories, received_at: '2026-11-26T12:00:00+07:00' };

const asked = {
  question_asked: 'Bayarnya pakai rekening apa? 👀',
  original_message: 'kopi 18rb',
  previous_candidate: {
    intent: 'create_transaction',
    transactions: [{ type: 'expense', amount: 18000, description: 'Kopi', category_id: 'cat_food', account_id: null, confidence: 0.9 }]
  }
};

function isQuota(e) {
  return e.message && /429|quota|RESOURCE_EXHAUSTED|503/.test(e.message);
}

describe('Gemini follow-up answers (live)', () => {
  const client = new GeminiClient();
  const run = (text, ctx) => {
    try {
      return client.extractFromText(text, Object.assign({}, base, ctx ? { clarification: ctx } : {}));
    } catch (e) {
      if (isQuota(e)) return null;
      throw e;
    }
  };

  test('an answer naming the account completes the earlier candidate', { timeout: 20000 }, (t) => {
    const res = run('pakai BCA', asked);
    if (!res) return t.skip('Gemini quota reached');
    assert.equal(res.needs_clarification, false);
    assert.equal(res.transactions.length, 1);
    assert.equal(res.transactions[0].amount, 18000);
    assert.equal(res.transactions[0].account_id, 'acc_bca_debit');
  });

  test('a one-word answer works the same', { timeout: 20000 }, (t) => {
    const res = run('bri', asked);
    if (!res) return t.skip('Gemini quota reached');
    assert.equal(res.needs_clarification, false);
    assert.equal(res.transactions[0].amount, 18000);
    assert.equal(res.transactions[0].account_id, 'acc_bri_debit');
  });

  test('an unrelated new transaction is extracted on its own, not merged', { timeout: 20000 }, (t) => {
    const res = run('bensin 50rb pakai BRI', asked);
    if (!res) return t.skip('Gemini quota reached');
    assert.equal(res.needs_clarification, false);
    assert.equal(res.transactions.length, 1);
    assert.equal(res.transactions[0].amount, 50000);
    assert.equal(res.transactions[0].account_id, 'acc_bri_debit');
  });

  test('a non-answer keeps asking instead of guessing an account', { timeout: 20000 }, (t) => {
    const res = run('hmm lupa', asked);
    if (!res) return t.skip('Gemini quota reached');
    assert.equal(res.needs_clarification, true);
    assert.ok(res.clarification_question);
    (res.transactions || []).forEach(x => assert.ok(!x.account_id, 'must not invent an account'));
  });
});
