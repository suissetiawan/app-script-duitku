/**
 * Live Gemini regression (synthetic data): matching driven by sheet configuration.
 * Run with: npm run test:live
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const GeminiClient = require('../../src/GeminiClient.js');

const accounts = [
  { account_id: 'acc_bca_debit', account_name: 'BCA Debit', account_type: 'bank', institution: 'BCA', aliases: 'bca,m-bca,qris bca' },
  { account_id: 'acc_jago', account_name: 'Bank Jago', account_type: 'bank', institution: 'Jago', aliases: 'jago,kantong belanja', ai_notes: 'Kantong khusus belanja bulanan' },
  { account_id: 'acc_cash', account_name: 'Cash', account_type: 'cash', aliases: 'tunai,cash' }
];
const categories = [
  { category_id: 'cat_food', category_name: 'Food & Beverage', category_type: 'expense', keywords: 'makan,minum,kopi,bakso' },
  { category_id: 'cat_pet', category_name: 'Hewan Peliharaan', category_type: 'expense', keywords: 'kucing,whiskas,pasir kucing' },
  { category_id: 'cat_subs', category_name: 'Langganan', category_type: 'expense', ai_notes: 'Netflix, Spotify, iCloud, YouTube Premium dan langganan digital bulanan lain' },
  { category_id: 'cat_other_expense', category_name: 'Other', category_type: 'expense' }
];
const ctx = { accounts, categories, received_at: '2026-11-27T12:00:00+07:00' };

describe('Sheet-configured matching (live Gemini)', () => {
  const client = new GeminiClient();

  test('alias → account and keyword → custom category', () => {
    const r = client.extractFromText('beli whiskas 45rb pakai kantong belanja', ctx);
    const t = r.transactions[0];
    assert.equal(t.amount, 45000);
    assert.equal(t.account_id, 'acc_jago');
    assert.equal(t.category_id, 'cat_pet');
  });

  test('category chosen from notes when no keyword matches', () => {
    const r = client.extractFromText('bayar spotify 55rb pakai m-bca', ctx);
    const t = r.transactions[0];
    assert.equal(t.account_id, 'acc_bca_debit');
    assert.equal(t.category_id, 'cat_subs');
  });

  test('no account mentioned → no account guessed', () => {
    const r = client.extractFromText('makan bakso 20rb', ctx);
    const t = r.transactions[0] || {};
    assert.ok(!t.account_id, `expected no account, got ${t.account_id}`);
    assert.equal(t.category_id, 'cat_food');
  });
});
