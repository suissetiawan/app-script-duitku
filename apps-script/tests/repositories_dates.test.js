/**
 * Sheets turns "2026-11-27" / "2026-11" strings into Date cells. Repositories must
 * hand them back as strings, otherwise month filters drop every row and the
 * dashboard renders empty.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const Repositories = require('../src/Repositories.js');

function adapterWith(sheetName, headers, rows) {
  const sheet = {
    getDataRange: () => ({ getValues: () => [headers, ...rows] }),
    getLastRow: () => rows.length + 1,
    getLastColumn: () => headers.length
  };
  return { getSheetByName: (n) => (n === sheetName ? sheet : null) };
}

// 2026-11-27 00:00 in Asia/Jakarta == 2026-11-26T17:00:00Z
const jakartaMidnight = new Date('2026-11-26T17:00:00Z');

describe('Repository date normalization', () => {
  const headers = ['transaction_id', 'date', 'type', 'amount', 'status', 'created_at'];
  const rows = [
    ['txn_1', jakartaMidnight, 'expense', 45000, 'confirmed', new Date('2026-11-27T05:00:00Z')],
    ['txn_2', '2026-10-31', 'expense', 10000, 'confirmed', '2026-10-31T01:00:00.000Z']
  ];
  const repo = new Repositories.TransactionRepository({ sheetAdapter: adapterWith('Transactions', headers, rows) });

  test('Date cell in `date` column becomes YYYY-MM-DD in Asia/Jakarta', () => {
    const [first] = repo.getAllRows();
    assert.equal(first.date, '2026-11-27');
  });

  test('timestamp Date cells become ISO strings (serializable for google.script.run)', () => {
    const [first] = repo.getAllRows();
    assert.equal(first.created_at, '2026-11-27T05:00:00.000Z');
  });

  test('month range filter keeps Date-typed rows and excludes other months', () => {
    const items = repo.list({ from_date: '2026-11-01', to_date: '2026-11-31' });
    assert.deepEqual(items.map(t => t.transaction_id), ['txn_1']);
    assert.equal(items[0].amount, 45000);
  });

  test('`month` column Date becomes YYYY-MM', () => {
    assert.equal(Repositories.normalizeCellValue('month', new Date('2026-10-31T17:00:00Z')), '2026-11');
  });

  test('non-Date values pass through unchanged; invalid Date becomes empty', () => {
    assert.equal(Repositories.normalizeCellValue('amount', 45000), 45000);
    assert.equal(Repositories.normalizeCellValue('date', '2026-11-27'), '2026-11-27');
    assert.equal(Repositories.normalizeCellValue('date', new Date('x')), '');
  });
});
