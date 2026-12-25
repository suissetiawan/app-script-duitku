/**
 * Numi - Google Sheets Repositories
 * Dynamic header mapping, batch operations, stable ID lookups, and mock adapter support for unit tests.
 */

/**
 * Resolves the finance spreadsheet. Web App executions have no "active" spreadsheet,
 * so the ID comes from Script Property SPREADSHEET_ID (never hardcoded in source).
 */
let _cachedFinanceSpreadsheet = null; // per execution: openById is slow

function getFinanceSpreadsheet() {
  if (_cachedFinanceSpreadsheet) return _cachedFinanceSpreadsheet;
  const config = (typeof Config !== 'undefined') ? Config : require('./Config.js').Config;
  const id = config.get('SPREADSHEET_ID');
  if (id) return (_cachedFinanceSpreadsheet = SpreadsheetApp.openById(id));
  let ss = null;
  try {
    ss = SpreadsheetApp.getActiveSpreadsheet();
  } catch (e) {}
  if (!ss) {
    throw new Error('Spreadsheet tidak ditemukan. Set Script Property SPREADSHEET_ID di Apps Script > Project Settings.');
  }
  return ss;
}

/**
 * Sheets auto-converts strings like "2026-11-27" or "2026-11" into Date cells.
 * Convert them back so comparisons stay string-based and google.script.run
 * (which cannot return Date objects) keeps working.
 */
function normalizeCellValue(header, value) {
  if (!(value instanceof Date)) return value;
  if (isNaN(value.getTime())) return '';
  const fmt = (pattern) => {
    if (typeof Utilities !== 'undefined' && Utilities.formatDate) {
      return Utilities.formatDate(value, 'Asia/Jakarta', pattern);
    }
    const ymd = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(value);
    if (pattern === 'HH:mm') {
      return new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
      }).format(value);
    }
    return pattern === 'yyyy-MM' ? ymd.substring(0, 7) : ymd;
  };
  // Time-only cells ("21:30" typed or written as text) come back as Dates on
  // Sheets' epoch day 1899-12-30. Turn them back into "HH:mm".
  if (value.getUTCFullYear() < 1900) return fmt('HH:mm');
  if (header === 'date' || /_date$/.test(header)) return fmt('yyyy-MM-dd');
  if (header === 'month') return fmt('yyyy-MM');
  return value.toISOString();
}

/**
 * Version stamp for cached read models (e.g. the dashboard overview). Every write
 * through a repository bumps it, so caches keyed by the version never serve stale
 * data after a chat message, dashboard edit or settings change.
 */
const DataVersion = {
  KEY: 'finance_data_version',
  TTL_SECONDS: 6 * 60 * 60,
  _cache() {
    return (typeof CacheService !== 'undefined') ? CacheService.getScriptCache() : null;
  },
  get() {
    const cache = DataVersion._cache();
    if (!cache) return '0';
    let v = cache.get(DataVersion.KEY);
    if (!v) {
      v = String(Date.now());
      cache.put(DataVersion.KEY, v, DataVersion.TTL_SECONDS);
    }
    return v;
  },
  bump() {
    const cache = DataVersion._cache();
    if (cache) cache.put(DataVersion.KEY, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, DataVersion.TTL_SECONDS);
  }
};

class BaseRepository {
  constructor(sheetName, options = {}) {
    this.sheetName = sheetName;
    this.adapter = options.sheetAdapter || null;
    this.autoHeaders = Array.isArray(options.autoHeaders) ? options.autoHeaders : null;
  }

  getSheet() {
    if (this.adapter) {
      const sheet = this.adapter.getSheetByName(this.sheetName);
      if (!sheet) {
        throw new Error(`Sheet tab "${this.sheetName}" not found in adapter`);
      }
      return sheet;
    }
    const ss = getFinanceSpreadsheet();
    let sheet = ss.getSheetByName(this.sheetName);
    if (!sheet && this.autoHeaders && typeof ss.insertSheet === 'function') {
      sheet = ss.insertSheet(this.sheetName);
      sheet.appendRow(this.autoHeaders);
      sheet.getRange(1, 1, 1, this.autoHeaders.length).setFontWeight('bold');
      if (typeof sheet.setFrozenRows === 'function') sheet.setFrozenRows(1);
    }
    if (!sheet) {
      throw new Error(`Sheet tab "${this.sheetName}" not found`);
    }
    return sheet;
  }

  /**
   * Reads header row and returns a map of headerName -> columnIndex (0-based)
   */
  getHeaderMap() {
    const sheet = this.getSheet();
    // Cached per sheet object for one execution: headers only change via setupDatabaseSchema.
    if (this._headerCache && this._headerCache.sheet === sheet) return this._headerCache.map;
    let headers;
    if (typeof sheet.getRange === 'function' && typeof sheet.getLastColumn === 'function') {
      // Read row 1 only. getDataRange() would read every row of an ever-growing
      // sheet (AuditLogs, ProcessedEvents) just to get the column names.
      const lastCol = sheet.getLastColumn();
      if (lastCol === 0) return new Map();
      headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    } else {
      headers = sheet.getDataRange().getValues()[0];
    }
    const map = new Map();
    headers.forEach((h, idx) => {
      if (h) map.set(String(h).trim(), idx);
    });
    this._headerCache = { sheet, map };
    return map;
  }


  /**
   * Appends any of `names` that are missing from row 1 (at the end, data untouched).
   * Needed because updateRow/appendRow silently skip fields without a column, so a
   * new field must have its column before it is written.
   * @returns {string[]} the columns that were added
   */
  ensureColumns(names) {
    const have = this.getHeaderMap();
    const missing = names.filter(n => !have.has(n));
    if (!missing.length) return [];
    const sheet = this.getSheet();
    const lastCol = sheet.getLastColumn();
    const range = sheet.getRange(1, lastCol + 1, 1, missing.length);
    range.setValues([missing]);
    if (range.setFontWeight) range.setFontWeight('bold');
    this._headerCache = null;
    return missing;
  }

  /**
   * Reads all data rows as an array of objects mapped by header names.
   */
  getAllRows() {
    const sheet = this.getSheet();
    let values;
    if (typeof sheet.getDataRange === 'function') {
      values = sheet.getDataRange().getValues();
    } else {
      const lastRow = sheet.getLastRow();
      const lastCol = sheet.getLastColumn();
      if (lastRow <= 1 || lastCol === 0) return [];
      values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
    }
    if (!values || values.length <= 1) return [];

    const headers = values[0].map(h => String(h).trim());
    const rows = [];

    for (let r = 1; r < values.length; r++) {
      const rowData = values[r];
      const rowObj = { _rowNumber: r + 1 };
      headers.forEach((h, c) => {
        if (h) rowObj[h] = normalizeCellValue(h, rowData[c]);
      });
      rows.push(rowObj);
    }
    return rows;
  }

  getAll() {
    return this.getAllRows();
  }

  /**
   * Appends an entity object to the sheet according to header order.
   */
  appendRow(entity) {
    const sheet = this.getSheet();
    const headerMap = this.getHeaderMap();
    const numCols = headerMap.size;
    const rowValues = new Array(numCols).fill('');

    headerMap.forEach((colIdx, headerName) => {
      if (entity[headerName] !== undefined && entity[headerName] !== null) {
        rowValues[colIdx] = entity[headerName];
      }
    });

    if (typeof sheet.appendRow === 'function') {
      sheet.appendRow(rowValues);
    } else if (typeof sheet.getRange === 'function') {
      const nextRow = sheet.getLastRow ? sheet.getLastRow() + 1 : 2;
      sheet.getRange(nextRow, 1, 1, numCols).setValues([rowValues]);
    }
    DataVersion.bump(); // after the write, so a concurrent reader can't cache pre-write data under the new version
    return entity;
  }

  /**
   * Appends several entities with ONE write, so they land together or not at all.
   */
  appendRows(entities) {
    if (entities.length === 1) return [this.appendRow(entities[0])];
    const sheet = this.getSheet();
    const headerMap = this.getHeaderMap();
    const values = entities.map(entity => {
      const row = new Array(headerMap.size).fill('');
      headerMap.forEach((colIdx, name) => {
        if (entity[name] !== undefined && entity[name] !== null) row[colIdx] = entity[name];
      });
      return row;
    });
    const last = sheet.getLastRow();
    if (typeof sheet.getMaxRows === 'function') {
      const missing = last + values.length - sheet.getMaxRows();
      if (missing > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missing);
    }
    sheet.getRange(last + 1, 1, values.length, headerMap.size).setValues(values);
    DataVersion.bump();
    return entities;
  }

  /**
   * Inserts or updates the row whose `idField` equals entity[idField].
   * Rows are located by stable ID, never by a caller-supplied row number.
   * @returns {{ entity: Object, created: boolean, before: Object|null }}
   */
  upsertById(idField, entity) {
    const existing = this.getAllRows().find(r => String(r[idField]) === String(entity[idField])) || null;
    if (existing) {
      this.updateRow(existing._rowNumber, entity);
      const merged = Object.assign({}, existing, entity);
      delete merged._rowNumber;
      const before = Object.assign({}, existing);
      delete before._rowNumber;
      return { entity: merged, created: false, before };
    }
    this.appendRow(entity);
    return { entity, created: true, before: null };
  }

  /**
   * Updates an existing row by row number.
   */
  updateRow(rowNumber, entity) {
    const sheet = this.getSheet();
    const headerMap = this.getHeaderMap();
    const numCols = headerMap.size;
    const rowRange = sheet.getRange(rowNumber, 1, 1, numCols);
    let existing;
    if (typeof rowRange.getValues === 'function') {
      existing = rowRange.getValues()[0];
    } else {
      existing = new Array(numCols).fill('');
    }

    headerMap.forEach((colIdx, headerName) => {
      if (entity[headerName] !== undefined && entity[headerName] !== null) {
        existing[colIdx] = entity[headerName];
      }
    });

    rowRange.setValues([existing]);
    DataVersion.bump();
  }
}

class TransactionRepository extends BaseRepository {
  constructor(options = {}) {
    super('Transactions', options);
  }

  insert(transaction) {
    return this.appendRow(transaction);
  }

  create(transaction) {
    return this.appendRow(transaction);
  }

  insertMany(transactions) {
    return this.appendRows(transactions);
  }

  findById(fieldOrId, maybeId) {
    const id = maybeId !== undefined ? maybeId : fieldOrId;
    const field = maybeId !== undefined ? fieldOrId : 'transaction_id';
    const rows = this.getAllRows();
    return rows.find(r => r[field] === id) || null;
  }

  update(transactionId, updates) {
    const rows = this.getAllRows();
    const target = rows.find(r => r.transaction_id === transactionId);
    if (!target) {
      throw new Error(`Transaction "${transactionId}" not found for update`);
    }
    const updated = Object.assign({}, target, updates, { updated_at: new Date().toISOString() });
    this.updateRow(target._rowNumber, updated);
    return updated;
  }

  markReversed(transactionId, reversalTxnId, reason = '') {
    const target = this.findById(transactionId);
    if (!target) {
      throw new Error(`Transaction "${transactionId}" not found for reversal`);
    }
    if (target.status === 'reversed') {
      throw new Error(`Transaction "${transactionId}" is already reversed`);
    }

    const updates = {
      status: 'reversed',
      reversed_by_transaction_id: reversalTxnId || '',
      notes: target.notes ? `${target.notes} | Reversed: ${reason}` : `Reversed: ${reason}`,
      updated_at: new Date().toISOString()
    };
    return this.update(transactionId, updates);
  }

  list(filters = {}) {
    let rows = this.getAllRows();
    if (filters.status) {
      rows = rows.filter(r => r.status === filters.status);
    }
    if (filters.type) {
      rows = rows.filter(r => r.type === filters.type);
    }
    if (filters.category_id) {
      rows = rows.filter(r => r.category_id === filters.category_id);
    }
    if (filters.account_id) {
      rows = rows.filter(r => r.account_id === filters.account_id || r.to_account_id === filters.account_id);
    }
    if (filters.from_date) {
      rows = rows.filter(r => r.date >= filters.from_date);
    }
    if (filters.to_date) {
      rows = rows.filter(r => r.date <= filters.to_date);
    }
    return rows;
  }
}

class AccountRepository extends BaseRepository {
  constructor(options = {}) {
    super('Accounts', options);
  }

  listAll() {
    return this.getAllRows();
  }

  listActive() {
    return this.getAllRows().filter(a => a.is_active === true || String(a.is_active).toUpperCase() === 'TRUE');
  }

  getActiveAccounts() {
    return this.listActive();
  }

  findById(accountId) {
    return this.getAllRows().find(a => a.account_id === accountId) || null;
  }
}

class CategoryRepository extends BaseRepository {
  constructor(options = {}) {
    super('Categories', options);
  }

  listAll() {
    return this.getAllRows();
  }

  listActive() {
    return this.getAllRows().filter(c => c.is_active === true || String(c.is_active).toUpperCase() === 'TRUE');
  }

  getActiveCategories() {
    return this.listActive();
  }

  findById(categoryId) {
    return this.getAllRows().find(c => c.category_id === categoryId) || null;
  }
}

class BudgetRepository extends BaseRepository {
  constructor(options = {}) {
    super('Budgets', options);
  }

  listByMonth(month) {
    return this.getAllRows().filter(b => b.month === month);
  }

  getBudget(month, categoryId) {
    return this.getAllRows().find(b => b.month === month && b.category_id === categoryId) || null;
  }

  saveBudget(month, categoryId, plannedAmount) {
    const existing = this.getBudget(month, categoryId);
    const now = new Date().toISOString();
    if (existing) {
      this.updateRow(existing._rowNumber, {
        planned_amount: plannedAmount,
        updated_at: now
      });
      return Object.assign({}, existing, { planned_amount: plannedAmount, updated_at: now });
    } else {
      const newBudget = {
        budget_id: `bgt_${month}_${categoryId}`,
        month,
        category_id: categoryId,
        planned_amount: plannedAmount,
        created_at: now,
        updated_at: now
      };
      this.appendRow(newBudget);
      return newBudget;
    }
  }
}

class ProcessedEventRepository extends BaseRepository {
  constructor(options = {}) {
    super('ProcessedEvents', options);
  }

  getEvent(eventKey) {
    return this.getAllRows().find(e => e.event_key === eventKey) || null;
  }

  findByEventKey(eventKey) {
    return this.getEvent(eventKey);
  }

  markEvent(record) {
    const existing = this.getEvent(record.event_key);
    if (existing) {
      return this.updateEventStatus(
        record.event_key,
        record.status,
        record.transaction_ids || [],
        record.last_error_code || ''
      );
    }
    this.appendRow(record);
    return record;
  }

  findByEventKey(eventKey) {
    return this.getEvent(eventKey);
  }

  markEvent(recordOrEventKey, status, transactionIds = [], errorCode = '') {
    if (typeof recordOrEventKey === 'object') {
      const existing = this.getEvent(recordOrEventKey.event_key);
      if (existing) {
        return this.updateEventStatus(recordOrEventKey.event_key, recordOrEventKey.status, recordOrEventKey.transaction_ids, recordOrEventKey.last_error_code);
      }
      this.appendRow(recordOrEventKey);
      return recordOrEventKey;
    }
    return this.updateEventStatus(recordOrEventKey, status, transactionIds, errorCode);
  }

  recordEvent(eventKey, eventId, channel, userId, correlationId) {
    const record = {
      event_key: eventKey,
      event_id: eventId,
      channel: channel,
      user_id: userId,
      status: 'processing',
      transaction_ids: '',
      correlation_id: correlationId,
      retry_count: 0,
      last_error_code: '',
      received_at: new Date().toISOString(),
      processed_at: ''
    };
    this.appendRow(record);
    return record;
  }

  updateEventStatus(eventKey, status, transactionIds = [], errorCode = '') {
    const existing = this.getEvent(eventKey);
    if (!existing) return null;
    const updates = {
      status,
      transaction_ids: Array.isArray(transactionIds) ? transactionIds.join(',') : transactionIds,
      last_error_code: errorCode || '',
      processed_at: new Date().toISOString()
    };
    this.updateRow(existing._rowNumber, updates);
    return Object.assign({}, existing, updates);
  }
}

const PENDING_CLARIFICATION_HEADERS = [
  'pending_id', 'event_key', 'channel', 'user_id', 'conversation_id',
  'candidate_json', 'question', 'status', 'expires_at', 'created_at', 'updated_at'
];

/**
 * Open questions Numi asked and is waiting on (multi-turn clarification).
 * The tab is created on first use, so no manual setup run is needed.
 */
class PendingClarificationRepository extends BaseRepository {
  constructor(options = {}) {
    super('PendingClarifications', Object.assign({ autoHeaders: PENDING_CLARIFICATION_HEADERS }, options));
  }

  /** Newest still-pending row for this person in this conversation, or null. */
  findActive(channel, userId, conversationId) {
    const rows = this.getAllRows().filter(r =>
      r.status === 'pending' &&
      String(r.channel) === String(channel) &&
      String(r.user_id) === String(userId) &&
      String(r.conversation_id) === String(conversationId));
    return rows.length ? rows[rows.length - 1] : null;
  }

  /** Every still-pending row for this person in this conversation (oldest first). */
  listActive(channel, userId, conversationId) {
    return this.getAllRows().filter(r =>
      r.status === 'pending' &&
      String(r.channel) === String(channel) &&
      String(r.user_id) === String(userId) &&
      String(r.conversation_id) === String(conversationId));
  }

  /** Still-pending rows of any conversation whose expiry has passed (oldest first). */
  listExpired(nowMs) {
    return this.getAllRows().filter(r => r.status === 'pending' && new Date(r.expires_at).getTime() <= nowMs);
  }

  create(entity) {
    this.appendRow(entity);
    return entity;
  }

  /** Updates by stable pending_id. Returns the merged row or null when missing. */
  update(pendingId, patch) {
    const row = this.getAllRows().find(r => r.pending_id === pendingId);
    if (!row) return null;
    this.updateRow(row._rowNumber, patch);
    const merged = Object.assign({}, row, patch);
    delete merged._rowNumber;
    return merged;
  }
}

/**
 * Saved AI reviews, one row per month and scope ("2026-11:mtd" = month-to-date,
 * "2026-11:full" = complete month). Reused until the owner asks to regenerate,
 * so Gemini is not called again for the same month.
 */
class AiReviewRepository extends BaseRepository {
  constructor(options = {}) {
    super('AiReviews', options);
  }

  get(reviewId) {
    const row = this.getAllRows().find(r => String(r.review_id) === String(reviewId));
    if (!row) return null;
    const parse = (v) => {
      try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a.map(String) : []; } catch (e) { return []; }
    };
    return {
      review_id: row.review_id,
      month: String(row.month),
      scope: row.scope,
      days_counted: Number(row.days_counted) || null,
      summary: String(row.summary || ''),
      highlights: parse(row.highlights_json),
      suggestions: parse(row.suggestions_json),
      source: row.source || '',
      generated_at: String(row.generated_at || '')
    };
  }

  save(review) {
    // Leading apostrophe keeps "2026-11" as text (Sheets would turn it into a date).
    return this.upsertById('review_id', {
      review_id: review.review_id,
      month: `'${review.month}`,
      scope: review.scope,
      days_counted: review.days_counted || '',
      summary: review.summary,
      highlights_json: JSON.stringify(review.highlights || []),
      suggestions_json: JSON.stringify(review.suggestions || []),
      source: review.source || '',
      generated_at: review.generated_at
    });
  }
}

class AuditLogRepository extends BaseRepository {
  constructor(options = {}) {
    super('AuditLogs', options);
  }

  log(entityTypeOrObj, entityId, action, actorType = 'owner', actorId = '', before = null, after = null, correlationId = '') {
    let entry;
    if (typeof entityTypeOrObj === 'object') {
      entry = entityTypeOrObj;
    } else {
      entry = {
        entityType: entityTypeOrObj,
        entityId,
        action,
        actorType,
        actorId,
        before,
        after,
        correlationId
      };
    }
    return this.appendRow({
      audit_id: `audit_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 6)}`,
      entity_type: entry.entityType || entry.entity_type,
      entity_id: entry.entityId || entry.entity_id,
      action: entry.action,
      actor_type: entry.actorType || entry.actor_type || 'owner',
      actor_id: entry.actorId || entry.actor_id || '',
      before_json: entry.before ? JSON.stringify(entry.before) : (entry.before_json || ''),
      after_json: entry.after ? JSON.stringify(entry.after) : (entry.after_json || ''),
      correlation_id: entry.correlationId || entry.correlation_id || '',
      created_at: new Date().toISOString()
    });
  }
}

/**
 * Key/value settings tab. Holds non-secret configuration only (secrets live in Script Properties).
 */
class SettingsRepository extends BaseRepository {
  constructor(options = {}) {
    super('Settings', options);
  }

  /** @returns {Object<string,string>} setting_key → setting_value (as text) */
  getMap() {
    const map = {};
    this.getAllRows().forEach(r => {
      const key = String(r.setting_key || '').trim();
      if (key) map[key] = r.setting_value === undefined || r.setting_value === null ? '' : String(r.setting_value).replace(/^'/, '');
    });
    return map;
  }

  /** Upserts several keys at once. */
  setValues(values, descriptions = {}) {
    const now = new Date().toISOString();
    Object.keys(values).forEach(key => {
      // Leading apostrophe = store as plain text, so Sheets does not turn
      // "21:30" into a time or "TRUE" into a checkbox boolean.
      const entity = { setting_key: key, setting_value: `'${String(values[key])}`, updated_at: now };
      if (descriptions[key]) entity.description = descriptions[key];
      this.upsertById('setting_key', entity);
    });
  }
}

const DEBT_HEADERS = [
  'debt_id', 'debt_type', 'counterparty', 'description',
  'principal_amount', 'paid_amount', 'remaining_amount',
  'due_date', 'status', 'notes', 'created_at', 'updated_at', 'request_id'
];

const DEBT_PAYMENT_HEADERS = [
  'payment_id', 'debt_id', 'date', 'amount', 'notes', 'status', 'created_at', 'request_id'
];

class DebtRepository extends BaseRepository {
  constructor(options = {}) {
    super('Debts', Object.assign({ autoHeaders: DEBT_HEADERS }, options));
  }

  listAll() {
    return this.getAllRows();
  }

  findById(debtId) {
    return this.getAllRows().find(r => String(r.debt_id) === String(debtId)) || null;
  }

  insert(debt) {
    return this.appendRow(debt);
  }

  update(debtId, updates) {
    const target = this.findById(debtId);
    if (!target) throw new Error(`NOT_FOUND: Catatan utang/piutang ${debtId} tidak ditemukan.`);
    const merged = Object.assign({}, target, updates, { updated_at: updates.updated_at || new Date().toISOString() });
    this.updateRow(target._rowNumber, merged);
    delete merged._rowNumber;
    return merged;
  }
}

class DebtPaymentRepository extends BaseRepository {
  constructor(options = {}) {
    super('DebtPayments', Object.assign({ autoHeaders: DEBT_PAYMENT_HEADERS }, options));
  }

  listAll() {
    return this.getAllRows();
  }

  listByDebtId(debtId) {
    return this.getAllRows().filter(r => String(r.debt_id) === String(debtId));
  }

  insert(payment) {
    return this.appendRow(payment);
  }
}

const Repositories = {
  Transactions: new TransactionRepository(),
  Accounts: new AccountRepository(),
  Categories: new CategoryRepository(),
  Budgets: new BudgetRepository(),
  Debts: new DebtRepository(),
  DebtPayments: new DebtPaymentRepository(),
  ProcessedEvents: new ProcessedEventRepository(),
  PendingClarifications: new PendingClarificationRepository(),
  AuditLogs: new AuditLogRepository(),
  AiReviews: new AiReviewRepository(),
  Settings: new SettingsRepository()
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    normalizeCellValue,
    DataVersion,
    BaseRepository,
    TransactionRepository,
    AccountRepository,
    CategoryRepository,
    BudgetRepository,
    DebtRepository,
    DebtPaymentRepository,
    ProcessedEventRepository,
    PendingClarificationRepository,
    PENDING_CLARIFICATION_HEADERS,
    AuditLogRepository,
    AiReviewRepository,
    SettingsRepository,
    Repositories
  };
}
