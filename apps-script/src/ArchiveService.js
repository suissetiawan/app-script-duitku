/**
 * Numi - Sheet size report and yearly log archive
 *
 * Why only the logs: ProcessedEvents is read in full several times for every chat
 * message (idempotency check, mark processing, mark completed) while the script lock is
 * held, and PendingClarifications is read in full for every text message, so both slow
 * down as they grow. AuditLogs only grows. None of them is financial data, and old rows
 * are never needed again (a platform retry arrives within minutes).
 *
 * Transactions, Debts, DebtPayments, Accounts, Categories and Budgets are NEVER moved:
 * reports, account/credit-card balances and the dashboard read the full history, so
 * archiving them would silently change financial results.
 *
 * Rows are MOVED, not deleted: copied to a yearly tab (`ProcessedEvents_2026`) in the same
 * spreadsheet, verified, and only then removed from the hot tab. A rerun after a crash
 * never duplicates (rows are matched by their id column).
 *
 * Run from the Apps Script editor: measureSheets, previewArchive, archiveOldLogs
 * (and installArchiveTrigger to run it monthly).
 */

const ARCHIVE_DEFAULT_KEEP_DAYS = 90;
const ARCHIVE_MIN_KEEP_DAYS = 30;
const ARCHIVE_CELL_LIMIT = 10000000; // Google Sheets: cells per spreadsheet

/** The tabs that may be archived, the column that identifies a row, and its timestamp. */
const ARCHIVE_TARGETS = [
  { tab: 'ProcessedEvents', key: 'event_key', timestamp: 'received_at' },
  { tab: 'AuditLogs', key: 'audit_id', timestamp: 'created_at' },
  // Only closed questions: an open one is still waiting for an answer.
  { tab: 'PendingClarifications', key: 'pending_id', timestamp: 'created_at', onlyWhen: (row) => row.status !== 'pending' }
];

/** Tabs whose growth is reported (read time and size) but which are never archived. */
const ARCHIVE_REPORT_ONLY = ['Transactions', 'Debts', 'DebtPayments'];

function _arConfig() {
  if (typeof Config !== 'undefined') return Config;
  return typeof require !== 'undefined' ? require('./Config.js').Config : null;
}

function _arSpreadsheet() {
  if (typeof getFinanceSpreadsheet === 'function') return getFinanceSpreadsheet();
  return require('./Repositories.js').getFinanceSpreadsheet();
}

function _arWithLock(fn) {
  if (typeof LockService === 'undefined') return fn();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('BUSY: Data sedang diubah, coba lagi sebentar lagi.');
  try { return fn(); } finally { lock.releaseLock(); }
}

function _arNowMs() { return Date.now(); }

/** Sheets hands back Date objects for ISO timestamps; strings stay strings. NaN = unknown. */
function _arTime(value) {
  if (value instanceof Date) return value.getTime();
  if (value === '' || value === null || value === undefined) return NaN;
  return new Date(String(value)).getTime();
}

function _arYear(ms) {
  // Calendar year in Asia/Jakarta (UTC+7, no DST).
  return new Date(ms + 7 * 3600 * 1000).getUTCFullYear();
}

const ArchiveService = {
  /** Overridable in tests: { spreadsheet, now, keepDays }. */
  deps: null,

  _d() {
    const d = ArchiveService.deps || {};
    return {
      ss: d.spreadsheet || _arSpreadsheet(),
      now: d.now || _arNowMs,
      keepDays: d.keepDays || ArchiveService.keepDays()
    };
  },

  /** Rows newer than this many days always stay in the hot tab. */
  keepDays() {
    const cfg = _arConfig();
    const n = cfg ? Number(cfg.get('ARCHIVE_KEEP_DAYS')) : NaN;
    return Number.isInteger(n) && n >= ARCHIVE_MIN_KEEP_DAYS ? n : ARCHIVE_DEFAULT_KEEP_DAYS;
  },

  _read(sheet) {
    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();
    if (lastRow < 1 || lastCol < 1) return { headers: [], rows: [] };
    const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
    return { headers: values[0].map(h => String(h).trim()), rows: values.slice(1) };
  },

  /**
   * Splits a tab into the rows that would move and the ones that stay.
   * A row moves only when its timestamp is valid, older than the cutoff, its id is
   * present and the tab's own rule (e.g. "not pending") allows it.
   */
  _plan(target, data, cutoffMs) {
    const col = (name) => data.headers.indexOf(name);
    const keyIdx = col(target.key);
    const tsIdx = col(target.timestamp);
    if (keyIdx === -1 || tsIdx === -1) return { move: [], skipped: 'missing_columns' };
    const statusIdx = col('status');
    const move = [];
    data.rows.forEach((values, i) => {
      const key = values[keyIdx];
      const ms = _arTime(values[tsIdx]);
      if (key === '' || key === null || key === undefined || isNaN(ms) || ms >= cutoffMs) return;
      if (target.onlyWhen) {
        const obj = {};
        if (statusIdx !== -1) obj.status = String(values[statusIdx]);
        if (!target.onlyWhen(obj)) return;
      }
      move.push({ sheetRow: i + 2, key: String(key), year: _arYear(ms), values });
    });
    return { move };
  },

  _archiveName(tab, year) {
    return `${tab}_${year}`;
  },

  /** Dry run: how many rows per tab and per year would move. Changes nothing. */
  preview() {
    const { ss, now, keepDays } = ArchiveService._d();
    const cutoffMs = now() - keepDays * 86400000;
    const result = { keep_days: keepDays, cutoff: new Date(cutoffMs).toISOString(), tabs: [] };
    ARCHIVE_TARGETS.forEach(target => {
      const sheet = ss.getSheetByName(target.tab);
      if (!sheet) { result.tabs.push({ tab: target.tab, exists: false, to_move: 0, by_year: {} }); return; }
      const data = ArchiveService._read(sheet);
      const plan = ArchiveService._plan(target, data, cutoffMs);
      const byYear = {};
      plan.move.forEach(m => { byYear[m.year] = (byYear[m.year] || 0) + 1; });
      result.tabs.push({ tab: target.tab, exists: true, rows: data.rows.length, to_move: plan.move.length, by_year: byYear, skipped: plan.skipped || null });
    });
    return result;
  },

  /**
   * Moves old log rows into yearly tabs. Safe to rerun.
   * @returns {{ moved: Object, keep_days: number }}
   */
  archive() {
    return _arWithLock(() => {
      const { ss, now, keepDays } = ArchiveService._d();
      const cutoffMs = now() - keepDays * 86400000;
      const out = { keep_days: keepDays, cutoff: new Date(cutoffMs).toISOString(), moved: {} };
      ARCHIVE_TARGETS.forEach(target => {
        const sheet = ss.getSheetByName(target.tab);
        if (!sheet) return;
        const data = ArchiveService._read(sheet);
        const plan = ArchiveService._plan(target, data, cutoffMs);
        if (!plan.move.length) { out.moved[target.tab] = 0; return; }

        const byYear = {};
        plan.move.forEach(m => { (byYear[m.year] = byYear[m.year] || []).push(m); });
        Object.keys(byYear).forEach(year => {
          ArchiveService._copyToYear(ss, target, data.headers, year, byYear[year]);
        });
        ArchiveService._removeRows(sheet, plan.move.map(m => m.sheetRow));
        out.moved[target.tab] = plan.move.length;
      });
      return out;
    });
  },

  /** Appends `items` to `<Tab>_<year>` (created on demand) unless already there, then verifies. */
  _copyToYear(ss, target, headers, year, items) {
    const name = ArchiveService._archiveName(target.tab, year);
    let sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      if (sheet.setFrozenRows) sheet.setFrozenRows(1);
    }
    let data = ArchiveService._read(sheet);
    const missing = headers.filter(h => data.headers.indexOf(h) === -1);
    if (missing.length) {
      sheet.getRange(1, data.headers.length + 1, 1, missing.length).setValues([missing]);
      data = ArchiveService._read(sheet);
    }
    const keyIdx = data.headers.indexOf(target.key);
    const have = new Set(data.rows.map(r => String(r[keyIdx])));

    const fresh = items.filter(m => !have.has(m.key));
    if (fresh.length) {
      const srcIdx = {};
      headers.forEach((h, i) => { srcIdx[h] = i; });
      const rows = fresh.map(m => data.headers.map(h => (srcIdx[h] === undefined ? '' : m.values[srcIdx[h]])));
      const startRow = sheet.getLastRow() + 1;
      sheet.getRange(startRow, 1, rows.length, data.headers.length).setValues(rows);
    }

    // Never remove from the hot tab unless every row is confirmed in the archive.
    const after = ArchiveService._read(sheet);
    const afterKeys = new Set(after.rows.map(r => String(r[after.headers.indexOf(target.key)])));
    const lost = items.filter(m => !afterKeys.has(m.key));
    if (lost.length) throw new Error(`ARCHIVE_VERIFY_FAILED: ${lost.length} baris belum ada di ${name}; tidak ada yang dihapus.`);
  },

  /** Deletes the given sheet rows, bottom-up in contiguous runs so numbers stay valid. */
  _removeRows(sheet, rowNumbers) {
    const sorted = rowNumbers.slice().sort((a, b) => b - a);
    let i = 0;
    while (i < sorted.length) {
      let j = i;
      while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] - 1) j++;
      const start = sorted[j];
      const count = sorted[i] - sorted[j] + 1;
      if (start >= 2) sheet.deleteRows(start, count); // row 1 is the header, never touched
      i = j + 1;
    }
  },

  /**
   * Size report: rows, cells, share of the 10M-cell limit and how long reading each tab
   * takes. `archivable` is what archive() would move right now.
   */
  measure() {
    const { ss, now, keepDays } = ArchiveService._d();
    const cutoffMs = now() - keepDays * 86400000;
    const hot = new Set(ARCHIVE_TARGETS.map(t => t.tab));
    const tabs = [];
    let totalCells = 0;
    ss.getSheets().forEach(sheet => {
      const name = sheet.getName();
      const lastRow = sheet.getLastRow();
      const lastCol = sheet.getLastColumn();
      const rows = Math.max(0, lastRow - 1);
      const cells = Math.max(0, lastRow) * lastCol;
      totalCells += cells;
      const t0 = Date.now();
      const data = lastRow > 0 && lastCol > 0 ? ArchiveService._read(sheet) : { headers: [], rows: [] };
      const readMs = Date.now() - t0;
      const entry = { tab: name, rows, cols: lastCol, cells, read_ms: readMs, role: hot.has(name) ? 'archivable' : (ARCHIVE_REPORT_ONLY.indexOf(name) !== -1 ? 'financial' : 'other') };
      const target = ARCHIVE_TARGETS.find(t => t.tab === name);
      if (target) entry.archivable = ArchiveService._plan(target, data, cutoffMs).move.length;
      tabs.push(entry);
    });
    return {
      keep_days: keepDays,
      total_cells: totalCells,
      pct_of_limit: Math.round((totalCells / ARCHIVE_CELL_LIMIT) * 10000) / 100,
      tabs: tabs.sort((a, b) => b.cells - a.cells)
    };
  },

  /** Human-readable version for the Apps Script log. */
  formatMeasure(report) {
    const lines = [`Ukuran spreadsheet: ${report.total_cells.toLocaleString('en-US')} sel (${report.pct_of_limit}% dari batas 10 juta)`];
    report.tabs.forEach(t => {
      const note = t.role === 'archivable'
        ? ` · bisa diarsipkan: ${t.archivable} baris (> ${report.keep_days} hari)`
        : (t.role === 'financial' ? ' · data keuangan, tidak diarsipkan' : '');
      lines.push(`- ${t.tab}: ${t.rows} baris × ${t.cols} kolom, baca ${t.read_ms} ms${note}`);
    });
    return lines.join('\n');
  }
};

// Editor entrypoints (must be top-level functions).
function measureSheets() {
  const report = ArchiveService.measure();
  console.log(ArchiveService.formatMeasure(report));
  return report;
}

function previewArchive() {
  const report = ArchiveService.preview();
  console.log(JSON.stringify(report, null, 2));
  return report;
}

/**
 * Optional: runs archiveOldLogs on the 1st of every month at 03:00 (script time zone).
 * Safe to run again: existing archive triggers are replaced, never stacked.
 */
function installArchiveTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'archiveOldLogs')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('archiveOldLogs').timeBased().onMonthDay(1).atHour(3).create();
  console.log('Trigger arsip bulanan terpasang (tanggal 1, jam 03:00).');
  return { installed: true };
}

function archiveOldLogs() {
  const report = ArchiveService.archive();
  console.log(`Diarsipkan: ${JSON.stringify(report.moved)} (simpan ${report.keep_days} hari terakhir)`);
  return report;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { ArchiveService, ARCHIVE_TARGETS, ARCHIVE_REPORT_ONLY, ARCHIVE_DEFAULT_KEEP_DAYS, ARCHIVE_MIN_KEEP_DAYS, measureSheets, previewArchive, archiveOldLogs, installArchiveTrigger };
}
