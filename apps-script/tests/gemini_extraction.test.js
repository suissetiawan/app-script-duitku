const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const GeminiClient = require('../src/GeminiClient.js');

const mockAccounts = [
  { account_id: 'acc_bca_debit', account_name: 'BCA Debit', is_active: true },
  { account_id: 'acc_bri_debit', account_name: 'BRI Debit', is_active: true },
  { account_id: 'acc_cc_bca', account_name: 'BCA Credit Card', is_active: true }
];

const mockCategories = [
  { category_id: 'cat_food', category_name: 'Food & Beverage', category_type: 'expense', is_active: true },
  { category_id: 'cat_transport', category_name: 'Transportation', category_type: 'expense', is_active: true },
  { category_id: 'cat_salary', category_name: 'Salary', category_type: 'income', is_active: true }
];

const context = {
  accounts: mockAccounts,
  categories: mockCategories,
  received_at: '2026-11-26T12:00:00+07:00'
};

describe('Gemini AI Extraction Tests', () => {
  const client = new GeminiClient();

  test('Example A: Single expense "Makan siang 35rb pakai BCA debit"', { timeout: 15000 }, () => {
    const res = client.extractFromText('Makan siang 35rb pakai BCA debit', context);
    assert.equal(res.intent, 'create_transaction');
    assert.equal(res.transactions.length, 1);

    const txn = res.transactions[0];
    assert.equal(txn.type, 'expense');
    assert.equal(txn.amount, 35000);
    assert.equal(txn.category_id, 'cat_food');
    assert.equal(txn.account_id, 'acc_bca_debit');
    assert.ok(txn.confidence >= 0.85);
  });

  test('Example C: Income "Gaji masuk 9,3 juta ke BRI"', { timeout: 15000 }, () => {
    const res = client.extractFromText('Gaji masuk 9,3 juta ke BRI', context);
    assert.equal(res.intent, 'create_transaction');
    assert.equal(res.transactions.length, 1);

    const txn = res.transactions[0];
    assert.equal(txn.type, 'income');
    assert.equal(txn.amount, 9300000);
    assert.equal(txn.category_id, 'cat_salary');
    assert.equal(txn.account_id, 'acc_bri_debit');
  });

  test('Example D: Transfer "Pindah 500rb dari BRI ke BCA"', { timeout: 15000 }, () => {
    const res = client.extractFromText('Pindah 500rb dari BRI ke BCA', context);
    assert.equal(res.intent, 'create_transaction');
    assert.equal(res.transactions.length, 1);

    const txn = res.transactions[0];
    assert.equal(txn.type, 'transfer');
    assert.equal(txn.amount, 500000);
    assert.equal(txn.account_id, 'acc_bri_debit');
    assert.equal(txn.to_account_id, 'acc_bca_debit');
  });

  test('Example E: Credit-card repayment "Bayar tagihan CC BCA 1 juta dari BRI"', { timeout: 15000 }, () => {
    const res = client.extractFromText('Bayar tagihan CC BCA 1 juta dari BRI', context);
    assert.equal(res.intent, 'create_transaction');
    assert.equal(res.transactions.length, 1);

    const txn = res.transactions[0];
    // Repayment is a settlement/transfer, never an expense
    assert.equal(txn.type, 'transfer');
    assert.equal(txn.amount, 1000000);
    assert.equal(txn.account_id, 'acc_bri_debit');
    assert.equal(txn.to_account_id, 'acc_cc_bca');
  });

  test('Example B: Multiple transactions "Parkir 5rb, makan 25rb, kopi 18rb"', { timeout: 15000 }, () => {
    const res = client.extractFromText('Parkir 5rb, makan 25rb, kopi 18rb', context);
    assert.equal(res.intent, 'create_transaction');
    assert.equal(res.transactions.length, 3);

    const amounts = res.transactions.map(t => t.amount).sort((a, b) => a - b);
    assert.deepEqual(amounts, [5000, 18000, 25000]);
  });
});
