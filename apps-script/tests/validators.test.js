const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const Utils = require('../src/Utils.js');
const Validators = require('../src/Validators.js');

const mockAccounts = [
  { account_id: 'acc_bca', account_name: 'BCA Debit', is_active: true },
  { account_id: 'acc_bri', account_name: 'BRI Debit', is_active: true },
  { account_id: 'acc_inactive', account_name: 'Old Bank', is_active: false }
];

const mockCategories = [
  { category_id: 'cat_food', category_name: 'Food & Beverage', category_type: 'expense', is_active: true },
  { category_id: 'cat_salary', category_name: 'Salary', category_type: 'income', is_active: true },
  { category_id: 'cat_old', category_name: 'Old Category', category_type: 'expense', is_active: false }
];

const mockContext = {
  accounts: mockAccounts,
  categories: mockCategories
};

describe('Validators.validateTransaction Tests', () => {
  test('TC001 / Happy path expense validation', () => {
    const input = {
      type: 'expense',
      amount: '35rb',
      description: 'Makan siang',
      category_id: 'cat_food',
      account_id: 'acc_bca',
      source_channel: 'slack'
    };
    const validated = Validators.validateTransaction(input, mockContext);
    assert.equal(validated.amount, 35000);
    assert.equal(validated.type, 'expense');
    assert.equal(validated.description, 'Makan siang');
    assert.equal(validated.category_id, 'cat_food');
    assert.equal(validated.account_id, 'acc_bca');
    assert.equal(validated.to_account_id, '');
    assert.equal(validated.status, 'confirmed');
    assert.match(validated.transaction_id, /^txn_/);
  });

  test('TC003 / Happy path income validation', () => {
    const input = {
      type: 'income',
      amount: '9,3 juta',
      description: 'Gaji bulanan',
      category_id: 'cat_salary',
      account_id: 'acc_bri',
      source_channel: 'telegram'
    };
    const validated = Validators.validateTransaction(input, mockContext);
    assert.equal(validated.amount, 9300000);
    assert.equal(validated.type, 'income');
  });

  test('TC007 / Transfer between two valid distinct accounts', () => {
    const input = {
      type: 'transfer',
      amount: 500000,
      description: 'Pindah dana ke BCA',
      account_id: 'acc_bri',
      to_account_id: 'acc_bca',
      source_channel: 'slack'
    };
    const validated = Validators.validateTransaction(input, mockContext);
    assert.equal(validated.type, 'transfer');
    assert.equal(validated.account_id, 'acc_bri');
    assert.equal(validated.to_account_id, 'acc_bca');
  });

  test('TC005 / Missing account throws ValidationError', () => {
    const input = {
      type: 'expense',
      amount: 35000,
      description: 'Makan siang',
      category_id: 'cat_food'
      // account_id missing!
    };
    assert.throws(
      () => Validators.validateTransaction(input, mockContext),
      (err) => {
        assert(err instanceof Validators.ValidationError);
        assert(err.message.includes('Account (account_id) is required'));
        return true;
      }
    );
  });

  test('TC006 / Unknown or inactive category throws ValidationError', () => {
    // Unknown category
    assert.throws(
      () => Validators.validateTransaction({
        type: 'expense',
        amount: 35000,
        description: 'Makan',
        account_id: 'acc_bca',
        category_id: 'cat_nonexistent'
      }, mockContext),
      /Category "cat_nonexistent" does not exist/
    );

    // Inactive category
    assert.throws(
      () => Validators.validateTransaction({
        type: 'expense',
        amount: 35000,
        description: 'Makan',
        account_id: 'acc_bca',
        category_id: 'cat_old'
      }, mockContext),
      /Category "cat_old" is inactive/
    );
  });

  test('Category type mismatch (expense with income category)', () => {
    assert.throws(
      () => Validators.validateTransaction({
        type: 'expense',
        amount: 35000,
        description: 'Makan',
        account_id: 'acc_bca',
        category_id: 'cat_salary' // Salary is income!
      }, mockContext),
      /Category "cat_salary" is for "income", but transaction is "expense"/
    );
  });

  test('Transfer with same source and destination accounts throws error', () => {
    assert.throws(
      () => Validators.validateTransaction({
        type: 'transfer',
        amount: 500000,
        description: 'Self transfer',
        account_id: 'acc_bca',
        to_account_id: 'acc_bca'
      }, mockContext),
      /Transfer source and destination accounts must be different/
    );
  });

  test('Transfer with inactive account throws error', () => {
    assert.throws(
      () => Validators.validateTransaction({
        type: 'transfer',
        amount: 500000,
        description: 'Transfer to inactive',
        account_id: 'acc_bca',
        to_account_id: 'acc_inactive'
      }, mockContext),
      /Destination account "acc_inactive" is inactive/
    );
  });
});
