/**
 * Yearly log archive: only non-financial logs move, rows are verified in the archive
 * before they leave the hot tab, and a rerun never duplicates.
 */
const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { ArchiveService, installArchiveTrigger } = require('../src/ArchiveService.js');

class FakeSheet {
  constructor(name, values = []) { this.name = name; this.values = values.map(r => [...r]); this.frozen = 0; this.dropWrites = false; }
  getName() { return this.name; }
  getLastRow() { return this.values.length; }
  getLastColumn() { return this.values.reduce((m, r) => Math.max(m, r.length), 0); }
  setFrozenRows(n) { this.frozen = n; }
  getRange(row, col, numRows, numCols) {
    const sheet = this;
    return {
      getValues: () => Array.from({ length: numRows }, (_, i) =>
        Array.from({ length: numCols }, (_, j) => { const v = (sheet.values[row - 1 + i] || [])[col - 1 + j]; return v === undefined ? '' : v; })),
      setValues: (vals) => {
        if (sheet.dropWrites) return;
        vals.forEach((r, i) => {
          while (sheet.values.length < row + i) sheet.values.push([]);
          const target = sheet.values[row - 1 + i];
          r.forEach((v, j) => { target[col - 1 + j] = v; });
        });
      }
    };
  }
  deleteRows(start, count) { this.values.splice(start - 1, count); }
}
class FakeSpreadsheet {
  constructor() { this.sheets = new Map(); }
  add(name, values) { const s = new FakeSheet(name, values); this.sheets.set(name, s); return s; }
  getSheetByName(n) { return this.sheets.get(n) || null; }
  insertSheet(n) { return this.add(n, []); }
  getSheets() { return [...this.sheets.values()]; }
}

const NOW = Date.parse('2026-12-21T03:00:00.000Z');
const daysAgo = (n) => new Date(NOW - n * 86400000).toISOString();
const EV_HEAD = ['event_key', 'event_id', 'channel', 'status', 'received_at'];
const AUD_HEAD = ['audit_id', 'entity_type', 'action', 'created_at'];
const PEND_HEAD = ['pending_id', 'event_key', 'status', 'created_at'];
const TX_HEAD = ['transaction_id', 'date', 'amount', 'created_at'];

describe('ArchiveService', () => {
  let ss;
  beforeEach(() => {
    ss = new FakeSpreadsheet();
    ArchiveService.deps = { spreadsheet: ss, now: () => NOW, keepDays: 90 };
  });

  const keys = (sheet, col = 0) => sheet.values.slice(1).map(r => r[col]);

  test('old events and audit rows move to a tab per year; recent rows stay', () => {
    ss.add('ProcessedEvents', [EV_HEAD,
      ['slack:old25', 'old25', 'slack', 'completed', '2025-11-02T01:00:00.000Z'],
      ['slack:old26', 'old26', 'slack', 'completed', daysAgo(120)],
      ['slack:new', 'new', 'slack', 'completed', daysAgo(2)]]);
    ss.add('AuditLogs', [AUD_HEAD, ['a1', 'budget', 'update', daysAgo(200)], ['a2', 'budget', 'update', daysAgo(1)]]);

    const res = ArchiveService.archive();
    assert.deepEqual(res.moved, { ProcessedEvents: 2, AuditLogs: 1 });
    assert.deepEqual(keys(ss.getSheetByName('ProcessedEvents')), ['slack:new']);
    assert.deepEqual(keys(ss.getSheetByName('ProcessedEvents_2025')), ['slack:old25']);
    assert.deepEqual(keys(ss.getSheetByName('ProcessedEvents_2026')), ['slack:old26']);
    assert.deepEqual(ss.getSheetByName('ProcessedEvents_2026').values[0], EV_HEAD);
    assert.equal(ss.getSheetByName('ProcessedEvents_2026').frozen, 1);
    assert.deepEqual(keys(ss.getSheetByName('AuditLogs')), ['a2']);
    assert.deepEqual(keys(ss.getSheetByName('AuditLogs_2026')), ['a1']);
  });

  test('financial tabs are never touched, however old', () => {
    const tx = ss.add('Transactions', [TX_HEAD, ['t1', '2023-01-01', 10000, '2023-01-01T00:00:00.000Z']]);
    const debts = ss.add('Debts', [['debt_id', 'created_at'], ['d1', '2023-01-01T00:00:00.000Z']]);
    ss.add('ProcessedEvents', [EV_HEAD]);
    const before = JSON.stringify([tx.values, debts.values]);
    ArchiveService.archive();
    assert.equal(JSON.stringify([tx.values, debts.values]), before);
    assert.equal(ss.getSheetByName('Transactions_2023'), null);
  });

  test('an open clarification is never archived, a closed old one is', () => {
    ss.add('PendingClarifications', [PEND_HEAD,
      ['p1', 'e1', 'pending', daysAgo(400)],
      ['p2', 'e2', 'resolved', daysAgo(400)],
      ['p3', 'e3', 'expired', daysAgo(10)]]);
    ArchiveService.archive();
    assert.deepEqual(keys(ss.getSheetByName('PendingClarifications')), ['p1', 'p3']);
    assert.deepEqual(keys(ss.getSheetByName('PendingClarifications_2025')), ['p2']);
  });

  test('rows with a missing id or unreadable timestamp stay; Date cells are understood', () => {
    ss.add('AuditLogs', [AUD_HEAD,
      ['', 'x', 'y', daysAgo(300)],
      ['a_bad', 'x', 'y', 'bukan tanggal'],
      ['a_blank', 'x', 'y', ''],
      ['a_date', 'x', 'y', new Date(NOW - 300 * 86400000)]]);
    ArchiveService.archive();
    assert.deepEqual(keys(ss.getSheetByName('AuditLogs')), ['', 'a_bad', 'a_blank']);
    assert.deepEqual(keys(ss.getSheetByName('AuditLogs_2026')), ['a_date']);
  });

  test('interleaved old and new rows are removed correctly and the header survives', () => {
    ss.add('AuditLogs', [AUD_HEAD,
      ['o1', 'x', 'y', daysAgo(300)], ['n1', 'x', 'y', daysAgo(1)],
      ['o2', 'x', 'y', daysAgo(301)], ['o3', 'x', 'y', daysAgo(302)],
      ['n2', 'x', 'y', daysAgo(2)], ['o4', 'x', 'y', daysAgo(303)]]);
    ArchiveService.archive();
    const hot = ss.getSheetByName('AuditLogs');
    assert.deepEqual(hot.values[0], AUD_HEAD);
    assert.deepEqual(keys(hot), ['n1', 'n2']);
    assert.deepEqual(keys(ss.getSheetByName('AuditLogs_2026')).sort(), ['o1', 'o2', 'o3', 'o4']);
  });

  test('a rerun after a crash (copied but not removed) does not duplicate the archive', () => {
    ss.add('AuditLogs', [AUD_HEAD, ['o1', 'x', 'y', daysAgo(300)], ['o2', 'x', 'y', daysAgo(301)]]);
    ss.add('AuditLogs_2026', [AUD_HEAD, ['o1', 'x', 'y', daysAgo(300)]]);
    ArchiveService.archive();
    assert.deepEqual(keys(ss.getSheetByName('AuditLogs_2026')), ['o1', 'o2']);
    assert.deepEqual(keys(ss.getSheetByName('AuditLogs')), []);
    ArchiveService.archive();
    assert.deepEqual(keys(ss.getSheetByName('AuditLogs_2026')), ['o1', 'o2']);
  });

  test('if the archive write does not stick, nothing is removed from the hot tab', () => {
    const hot = ss.add('AuditLogs', [AUD_HEAD, ['o1', 'x', 'y', daysAgo(300)]]);
    const orig = ss.insertSheet.bind(ss);
    ss.insertSheet = (n) => { const s = orig(n); s.dropWrites = false; const set = s.getRange.bind(s); s.getRange = (...a) => { const r = set(...a); const sv = r.setValues; r.setValues = (v) => { if (a[0] > 1) return; sv(v); }; return r; }; return s; };
    assert.throws(() => ArchiveService.archive(), /ARCHIVE_VERIFY_FAILED/);
    assert.deepEqual(keys(hot), ['o1']);
  });

  test('columns added later to the hot tab are added to the archive tab; extra archive columns stay empty', () => {
    ss.add('AuditLogs', [[...AUD_HEAD, 'note'], ['o1', 'x', 'y', daysAgo(300), 'halo']]);
    ss.add('AuditLogs_2026', [['created_at', 'audit_id', 'legacy'], [daysAgo(310), 'old', 'z']]);
    ArchiveService.archive();
    const arch = ss.getSheetByName('AuditLogs_2026');
    assert.deepEqual(arch.values[0], ['created_at', 'audit_id', 'legacy', 'entity_type', 'action', 'note']);
    const row = arch.values[2];
    assert.equal(row[1], 'o1');
    assert.equal(row[2], '');
    assert.equal(row[5], 'halo');
  });

  test('preview reports the plan and changes nothing', () => {
    const hot = ss.add('ProcessedEvents', [EV_HEAD, ['k1', 'a', 'slack', 'completed', daysAgo(200)], ['k2', 'b', 'slack', 'completed', daysAgo(1)]]);
    const before = JSON.stringify(hot.values);
    const p = ArchiveService.preview();
    const tab = p.tabs.find(t => t.tab === 'ProcessedEvents');
    assert.equal(tab.to_move, 1);
    assert.deepEqual(tab.by_year, { 2026: 1 });
    assert.equal(p.tabs.find(t => t.tab === 'AuditLogs').exists, false);
    assert.equal(JSON.stringify(hot.values), before);
    assert.equal(ss.getSheetByName('ProcessedEvents_2026'), null);
  });

  test('measure lists size, share of the cell limit, what can move, and marks financial tabs', () => {
    ss.add('ProcessedEvents', [EV_HEAD, ['k1', 'a', 'slack', 'completed', daysAgo(200)], ['k2', 'b', 'slack', 'completed', daysAgo(1)]]);
    ss.add('Transactions', [TX_HEAD, ['t1', '2026-01-01', 1, daysAgo(300)]]);
    const r = ArchiveService.measure();
    const pe = r.tabs.find(t => t.tab === 'ProcessedEvents');
    assert.equal(pe.rows, 2);
    assert.equal(pe.cells, 15);
    assert.equal(pe.archivable, 1);
    assert.equal(pe.role, 'archivable');
    const tx = r.tabs.find(t => t.tab === 'Transactions');
    assert.equal(tx.role, 'financial');
    assert.equal(tx.archivable, undefined);
    assert.equal(r.total_cells, 15 + 8);
    assert.ok(r.pct_of_limit < 0.01);
    const text = ArchiveService.formatMeasure(r);
    assert.match(text, /ProcessedEvents: 2 baris × 5 kolom/);
    assert.match(text, /data keuangan, tidak diarsipkan/);
  });

  test('keepDays: Script Property is honoured, below 30 or invalid falls back to 90', () => {
    ArchiveService.deps = { spreadsheet: ss, now: () => NOW };
    const old = process.env.ARCHIVE_KEEP_DAYS;
    try {
      process.env.ARCHIVE_KEEP_DAYS = '45';
      assert.equal(ArchiveService.keepDays(), 45);
      process.env.ARCHIVE_KEEP_DAYS = '7';
      assert.equal(ArchiveService.keepDays(), 90);
      process.env.ARCHIVE_KEEP_DAYS = 'abc';
      assert.equal(ArchiveService.keepDays(), 90);
    } finally {
      if (old === undefined) delete process.env.ARCHIVE_KEEP_DAYS; else process.env.ARCHIVE_KEEP_DAYS = old;
    }
  });

  test('an event inside the retention window is still found after archiving (retries stay idempotent)', () => {
    ss.add('ProcessedEvents', [EV_HEAD, ['slack:Ev1', 'Ev1', 'slack', 'completed', daysAgo(1)], ['slack:Ev0', 'Ev0', 'slack', 'completed', daysAgo(95)]]);
    ArchiveService.archive();
    assert.deepEqual(keys(ss.getSheetByName('ProcessedEvents')), ['slack:Ev1']);
  });
});

describe('installArchiveTrigger', () => {
  test('replaces any existing archive trigger with one monthly trigger and leaves others alone', () => {
    const deleted = [];
    const created = [];
    const mk = (fn) => ({ getHandlerFunction: () => fn });
    const existing = [mk('archiveOldLogs'), mk('runDailyReport'), mk('archiveOldLogs')];
    globalThis.ScriptApp = {
      getProjectTriggers: () => existing,
      deleteTrigger: (t) => deleted.push(t.getHandlerFunction()),
      newTrigger: (fn) => {
        const rec = { fn };
        const b = { timeBased: () => b, onMonthDay: (d) => { rec.day = d; return b; }, atHour: (h) => { rec.hour = h; return b; }, create: () => { created.push(rec); } };
        return b;
      }
    };
    try {
      assert.deepEqual(installArchiveTrigger(), { installed: true });
      assert.deepEqual(deleted, ['archiveOldLogs', 'archiveOldLogs']);
      assert.deepEqual(created, [{ fn: 'archiveOldLogs', day: 1, hour: 3 }]);
    } finally { delete globalThis.ScriptApp; }
  });
});
