const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const Utils = require('../src/Utils.js');

describe('Utils.Money Tests', () => {
  test('TC001: Expense 35rb parsed to integer 35000', () => {
    assert.equal(Utils.Money.toIntegerIdr('35rb'), 35000);
    assert.equal(Utils.Money.toIntegerIdr('35 rb'), 35000);
    assert.equal(Utils.Money.toIntegerIdr('35k'), 35000);
    assert.equal(Utils.Money.toIntegerIdr('35 ribu'), 35000);
  });

  test('TC002: Amount 1,5 juta parsed to integer 1500000', () => {
    assert.equal(Utils.Money.toIntegerIdr('1,5 juta'), 1500000);
    assert.equal(Utils.Money.toIntegerIdr('1.5jt'), 1500000);
    assert.equal(Utils.Money.toIntegerIdr('1,5jt'), 1500000);
  });

  test('TC003: Amount 9,3 juta parsed to integer 9300000', () => {
    assert.equal(Utils.Money.toIntegerIdr('9,3 juta'), 9300000);
    assert.equal(Utils.Money.toIntegerIdr('9.3jt'), 9300000);
  });

  test('Standard formatted numbers and integers', () => {
    assert.equal(Utils.Money.toIntegerIdr('Rp 35.000'), 35000);
    assert.equal(Utils.Money.toIntegerIdr('35.000'), 35000);
    assert.equal(Utils.Money.toIntegerIdr(35000), 35000);
  });

  test('Rejects invalid, zero, and negative amounts', () => {
    assert.throws(() => Utils.Money.toIntegerIdr(0), /positive integer/);
    assert.throws(() => Utils.Money.toIntegerIdr(-5000), /positive integer/);
    assert.throws(() => Utils.Money.toIntegerIdr(1500.5), /must be an integer/);
    assert.throws(() => Utils.Money.toIntegerIdr('gratis'), /Invalid money/);
  });

  test('Formats IDR cleanly', () => {
    const formatted = Utils.Money.formatIdr(35000);
    assert.match(formatted, /Rp\s?35\.000/);
  });
});

describe('Utils.Dates Tests (Asia/Jakarta)', () => {
  test('Validates date string format YYYY-MM-DD', () => {
    assert.equal(Utils.Dates.isValidDateString('2026-11-26'), true);
    assert.equal(Utils.Dates.isValidDateString('2026-02-30'), false);
    assert.equal(Utils.Dates.isValidDateString('26-11-2026'), false);
    assert.equal(Utils.Dates.isValidDateString('invalid'), false);
  });

  test('Extracts month YYYY-MM', () => {
    assert.equal(Utils.Dates.toMonthString('2026-11-26'), '2026-11');
  });

  test('Timezone is explicitly Asia/Jakarta', () => {
    assert.equal(Utils.Dates.getTimezone(), 'Asia/Jakarta');
  });
});

describe('Utils.Ids Tests', () => {
  test('Generates stable non-empty string IDs', () => {
    const txnId1 = Utils.Ids.transactionId();
    const txnId2 = Utils.Ids.transactionId();
    assert.match(txnId1, /^txn_/);
    assert.match(txnId2, /^txn_/);
    assert.notEqual(txnId1, txnId2);
  });

  test('Generates budget ID with unique constraint pattern (month_category)', () => {
    assert.equal(Utils.Ids.budgetId('2026-11', 'cat_food'), 'bgt_2026-11_cat_food');
  });
});
