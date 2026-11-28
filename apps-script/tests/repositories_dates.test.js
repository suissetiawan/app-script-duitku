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

describe('Time-only cells (Settings.report_time)', () => {
  test('a "21:30" cell read back as an 1899 Date becomes "21:30" again', () => {
    // Exactly what Sheets returned for 21:30 WIB (Jakarta used LMT +07:07:12 in 1899).
    assert.equal(Repositories.normalizeCellValue('setting_value', new Date('1899-12-30T14:22:48.000Z')), '21:30');
    assert.equal(Repositories.normalizeCellValue('setting_value', new Date('1899-12-29T16:52:48.000Z')), '00:00');
  });

  test('Settings writes values as text and getMap strips the text marker', () => {
    const written = [];
    const headers = ['setting_key', 'setting_value', 'description', 'updated_at'];
    const rows = [];
    const sheet = {
      getDataRange: () => ({ getValues: () => [headers, ...rows] }),
      getLastRow: () => rows.length + 1,
      getLastColumn: () => headers.length,
      appendRow: (r) => { written.push(r); rows.push(r); }
    };
    const repo = new Repositories.SettingsRepository({ sheetAdapter: { getSheetByName: () => sheet } });
    repo.setValues({ report_time: '21:30', alerts_enabled: true });
    assert.equal(written[0][1], "'21:30");
    assert.equal(written[1][1], "'true");
    assert.deepEqual(repo.getMap(), { report_time: '21:30', alerts_enabled: 'true' });
  });

  test('an unreadable stored report_time falls back to the default instead of reaching the UI', () => {
    const NotificationService = require('../src/NotificationService.js').NotificationService;
    const prev = NotificationService.deps;
    NotificationService.deps = { repos: { Settings: { getMap: () => ({ report_time: '1899-12-30T14:22:48.000Z' }) } } };
    try {
      assert.equal(NotificationService.getSettings().report_time, '21:00');
    } finally {
      NotificationService.deps = prev;
    }
  });
});

describe('Header lookup performance', () => {
  test('appending reads only the header row, once per execution — never the whole sheet', () => {
    const headers = ['audit_id', 'entity_type', 'created_at'];
    const rows = Array.from({ length: 5000 }, (_, i) => [`a${i}`, 'transaction', '2026-11-28']);
    let fullReads = 0, headerReads = 0;
    const sheet = {
      getDataRange: () => { fullReads++; return { getValues: () => [headers, ...rows] }; },
      getLastColumn: () => headers.length,
      getLastRow: () => rows.length + 1,
      getRange: (r, c, nr, nc) => ({ getValues: () => { if (r === 1 && nr === 1) headerReads++; return [headers.slice(c - 1, c - 1 + nc)]; } }),
      appendRow: (row) => rows.push(row)
    };
    const repo = new Repositories.BaseRepository('AuditLogs', { sheetAdapter: { getSheetByName: () => sheet } });
    for (let i = 0; i < 3; i++) repo.appendRow({ audit_id: `n${i}`, entity_type: 'transaction', created_at: 'x' });
    assert.equal(fullReads, 0, 'no full-sheet read for appends');
    assert.equal(headerReads, 1, 'header row read once and cached');
    assert.deepEqual(rows[rows.length - 1], ['n2', 'transaction', 'x']);
  });
});
