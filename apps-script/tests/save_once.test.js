/**
 * A save happens exactly once: crashed attempts are retried, resent requests are
 * recognised, and a signed envelope is accepted only one time.
 */
const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const Repos = require('../src/Repositories.js');
const Utils = require('../src/Utils.js');
const AuthSecurity = require('../src/AuthSecurity.js');
const DashboardService = require('../src/DashboardService.js');
const DebtService = require('../src/DebtService.js');
const { DashboardAuth } = require('../src/DashboardAuth.js');
const { TransactionService } = require('../src/TransactionService.js');
const { ApiHandler } = require('../src/ApiHandler.js');

const TXN_HEADERS = ['transaction_id', 'date', 'type', 'category_id', 'amount', 'account_id', 'to_account_id', 'description', 'source_channel', 'source_event_id', 'source_message_id', 'status', 'created_at'];
const REQ = 'web_0b9c2f5e-1111-4222-8333-444455556666';

function sheet(headers, rows = []) {
  const data = [headers.slice(), ...rows];
  const s = {
    data, writes: 0, failWrites: 0, landThenFail: false, maxRows: 3,
    getDataRange: () => ({ getValues: () => data.map(r => r.slice()) }),
    getLastRow: () => data.length,
    getLastColumn: () => data[0].length,
    getMaxRows: () => s.maxRows,
    insertRowsAfter: (_at, n) => { s.maxRows += n; },
    write(fn) {
      s.writes += 1;
      if (s.failWrites > 0) { s.failWrites -= 1; if (s.landThenFail) fn(); throw new Error('Service Spreadsheets timed out'); }
      fn();
    },
    appendRow: (r) => s.write(() => data.push(r.slice())),
    getRange: (row, col, nr, nc) => ({
      getValues: () => data.slice(row - 1, row - 1 + nr).map(r => r.slice(col - 1, col - 1 + nc)),
      setValues: (vals) => {
        if (row === 1) { data[0] = data[0].concat(vals[0]); return; }
        s.write(() => vals.forEach((v, i) => { data[row - 1 + i] = v.slice(); }));
      }
    })
  };
  return s;
}

const ITEMS = [
  { type: 'expense', amount: 17000, description: 'Rujak', category_id: 'cat_food', account_id: 'acc_blu', date: '2026-11-28' },
  { type: 'expense', amount: 18000, description: 'Warteg', category_id: 'cat_food', account_id: 'acc_blu', date: '2026-11-28' }
];
let sheets, repos, handler, token;
const rows = () => sheets.Transactions.data.length - 1;
const event = { channel: 'slack', event_id: 'Ev1', text: 'rujak 17rb, warteg 18rb pakai blu' };

beforeEach(() => {
  sheets = {
    Transactions: sheet(TXN_HEADERS),
    Accounts: sheet(['account_id', 'account_name', 'is_active'], [['acc_blu', 'Blu', true]]),
    Categories: sheet(['category_id', 'category_name', 'category_type', 'is_active'], [['cat_food', 'Makan', 'expense', true]]),
    ProcessedEvents: sheet(['event_key', 'status', 'transaction_ids', 'last_error_code', 'processed_at']),
    AuditLogs: sheet(['audit_id', 'entity_type', 'entity_id', 'action']),
    Debts: sheet(['debt_id', 'debt_type', 'counterparty', 'description', 'principal_amount', 'paid_amount', 'remaining_amount', 'due_date', 'status', 'notes', 'created_at', 'updated_at']),
    DebtPayments: sheet(['payment_id', 'debt_id', 'date', 'amount', 'notes', 'status', 'created_at'])
  };
  const adapter = { sheetAdapter: { getSheetByName: (n) => sheets[n] } };
  repos = {
    Transactions: new Repos.TransactionRepository(adapter),
    Accounts: new Repos.AccountRepository(adapter),
    Categories: new Repos.CategoryRepository(adapter),
    ProcessedEvents: new Repos.ProcessedEventRepository(adapter),
    AuditLogs: new Repos.AuditLogRepository(adapter),
    Debts: new Repos.DebtRepository(adapter),
    DebtPayments: new Repos.DebtPaymentRepository(adapter)
  };
  handler = new ApiHandler({
    repositories: repos, notifications: null, clarifications: null, debtService: DebtService, utils: Utils,
    transactionService: new TransactionService(repos),
    gemini: { extractFromText: () => ({ intent: 'create_transaction', needs_clarification: false, transactions: ITEMS }) }
  });
  let secret = null;
  DashboardAuth.deps = {
    config: { get: (n) => (n === 'DASHBOARD_PIN' ? '480913' : null) }, auth: AuthSecurity, cache: null,
    getSecret: () => secret, setSecret: (v) => { secret = v; }, setPin: () => {}, randomHex: () => 'a'.repeat(64)
  };
  token = DashboardAuth.login('480913').token;
  DashboardService.setRepositories(repos);
  DebtService.setRepositories(repos);
});
afterEach(() => {
  DashboardAuth.deps = null;
  DashboardService.setRepositories(null);
  DebtService.setRepositories(null);
});

describe('chat message whose save failed half-way (K1)', () => {
  test('nothing written: says so, and the same message processed again is saved', () => {
    sheets.Transactions.failWrites = 1;
    const first = handler.processEvent(event, 'c1');
    assert.equal(first.success, false);
    assert.equal(first.error.code, 'SAVE_FAILED');
    assert.match(first.error.message, /^Transaksinya belum tersimpan/);
    assert.equal(rows(), 0);

    const retry = handler.processEvent(event, 'c2');
    assert.equal(retry.data.status, 'saved');
    assert.equal(rows(), 2);
    assert.equal(handler.processEvent(event, 'c3').data.status, 'duplicate');
    assert.equal(rows(), 2);
  });

  test('execution killed after "processing" was noted: the retry saves instead of claiming a duplicate', () => {
    repos.ProcessedEvents.markEvent({ event_key: 'slack:Ev1', status: 'processing' });
    assert.equal(handler.processEvent(event, 'c1').data.status, 'saved');
    assert.equal(rows(), 2);
  });

  test('execution killed after the rows were written: the retry is a duplicate', () => {
    handler.processEvent(event, 'c1');
    repos.ProcessedEvents.markEvent({ event_key: 'slack:Ev1', status: 'processing' });
    assert.equal(handler.processEvent(event, 'c2').data.status, 'duplicate');
    const res = new TransactionService(repos).processTransactionBatch(
      ITEMS.map(i => Object.assign({ source_channel: 'slack', source_event_id: 'Ev1' }, i)), { event_key: 'slack:Ev1' });
    assert.equal(res.status, 'duplicate');
    assert.equal(res.transaction_ids.length, 2);
    assert.equal(repos.ProcessedEvents.getEvent('slack:Ev1').status, 'completed', 'ledger repaired');
    assert.equal(rows(), 2);
  });

  test('the write landed although the call failed: reported as saved', () => {
    sheets.Transactions.failWrites = 1;
    sheets.Transactions.landThenFail = true;
    assert.equal(handler.processEvent(event, 'c1').data.status, 'saved');
    assert.equal(rows(), 2);
  });

  test('a message with several items is one write, growing the sheet when it is full', () => {
    sheets.Transactions.maxRows = 1;
    handler.processEvent(event, 'c1');
    assert.equal(sheets.Transactions.writes, 1);
    assert.equal(sheets.Transactions.maxRows, 3);
    assert.deepEqual(repos.Transactions.list().map(t => t.amount), [17000, 18000]);
  });

  test('audit log or ledger trouble after the commit never turns into "not saved"', () => {
    sheets.AuditLogs.failWrites = 2;
    assert.equal(handler.processEvent(event, 'c1').data.status, 'saved');
    assert.equal(rows(), 2);
  });
});

describe('dashboard save sent twice (K2)', () => {
  const input = { type: 'expense', date: '2026-11-28', amount: 45000, description: 'Makan', category_id: 'cat_food', account_id: 'acc_blu' };

  test('same request ID saves once and returns the saved transaction', () => {
    const a = DashboardService.createTransaction(token, Object.assign({ request_id: REQ }, input));
    const b = DashboardService.createTransaction(token, Object.assign({ request_id: REQ }, input));
    assert.equal(rows(), 1);
    assert.equal(b.transaction.transaction_id, a.transaction.transaction_id);
    assert.equal(b.transaction.amount, 45000);
    assert.equal('_rowNumber' in b.transaction, false);
  });

  test('new ID or no ID is a new transaction; a malformed ID is rejected', () => {
    DashboardService.createTransaction(token, Object.assign({ request_id: REQ }, input));
    DashboardService.createTransaction(token, Object.assign({ request_id: `${REQ}x` }, input));
    DashboardService.createTransaction(token, input);
    DashboardService.createTransaction(token, input);
    assert.equal(rows(), 4);
    assert.throws(() => DashboardService.createTransaction(token, Object.assign({ request_id: '=1+1' }, input)), /VALIDATION_FAILED/);
    assert.throws(() => DashboardService.createTransaction('nope', Object.assign({ request_id: REQ }, input)), /UNAUTHORIZED/);
    assert.equal(rows(), 4);
  });

  test('a failed first attempt can be resent with the same ID', () => {
    sheets.Transactions.failWrites = 1;
    assert.throws(() => DashboardService.createTransaction(token, Object.assign({ request_id: REQ }, input)), /SAVE_FAILED/);
    DashboardService.createTransaction(token, Object.assign({ request_id: REQ }, input));
    assert.equal(rows(), 1);
  });

  test('debts and payments: resent requests record once; older sheets get the column', () => {
    const debt = { debt_type: 'receivable', counterparty: 'Budi', principal_amount: 100000, request_id: REQ };
    const a = DebtService.createDebt(token, debt);
    assert.equal(DebtService.createDebt(token, debt).debt_id, a.debt_id);
    assert.equal(sheets.Debts.data.length, 2);
    assert.ok(sheets.Debts.data[0].includes('request_id'));

    const pay = { debt_id: a.debt_id, amount: 60000, request_id: `${REQ}p` };
    DebtService.recordDebtPayment(token, pay);
    const again = DebtService.recordDebtPayment(token, pay);
    assert.equal(sheets.DebtPayments.data.length, 2);
    assert.deepEqual([again.debt.paid_amount, again.debt.remaining_amount, again.debt.status], [60000, 40000, 'partial']);

    const settle = { debt_id: a.debt_id, amount: 40000, request_id: `${REQ}q` };
    DebtService.recordDebtPayment(token, settle);
    assert.equal(DebtService.recordDebtPayment(token, settle).debt.status, 'settled', 'resend after settling is not an error');
  });

  test('payment written but the debt update failed: the resend finishes the job', () => {
    const a = DebtService.createDebt(token, { debt_type: 'payable', counterparty: 'Andi', principal_amount: 100000 });
    const pay = { debt_id: a.debt_id, amount: 30000, request_id: REQ };
    sheets.Debts.failWrites = 1;
    assert.throws(() => DebtService.recordDebtPayment(token, pay));
    const res = DebtService.recordDebtPayment(token, pay);
    assert.equal(sheets.DebtPayments.data.length, 2);
    assert.deepEqual([res.debt.paid_amount, res.debt.remaining_amount], [30000, 70000]);
  });

  test('a chat debt processed again is recorded once', () => {
    handler.gemini = { extractFromText: () => ({ intent: 'create_debt', needs_clarification: false, transactions: [], debts: [{ action: 'create', debt_type: 'receivable', counterparty: 'Budi', amount: 50000, confidence: 0.9 }] }) };
    assert.equal(handler.processEvent(event, 'c1').data.status, 'saved');
    repos.ProcessedEvents.markEvent({ event_key: 'slack:Ev1', status: 'processing' });
    handler.processEvent(event, 'c2');
    assert.equal(sheets.Debts.data.length, 2);
  });
});

describe('signed envelope replay (K3)', () => {
  const secret = 'gw-secret';
  const post = (h, env) => h.handlePost({ postData: { contents: JSON.stringify(env) } });
  let store, calls, h;
  beforeEach(() => {
    store = new Map();
    calls = 0;
    h = new ApiHandler({
      repositories: repos, notifications: null, clarifications: null,
      nonceCache: { get: (k) => store.get(k) || null, put: (k, v, ttl) => { store.set(k, v); store.ttl = ttl; } },
      dashboardFns: { getAppInfo: () => { calls += 1; return { env: 'staging' }; } }
    });
    h.getSharedSecret = () => secret;
  });
  const envelope = () => AuthSecurity.signEnvelope({ action: 'dashboardCall', fn: 'getAppInfo', args: [] }, secret);

  test('the same envelope runs once; a new nonce runs again', () => {
    const env = envelope();
    assert.equal(post(h, env).success, true);
    const replay = post(h, env);
    assert.equal(replay.error.code, 'REPLAYED_NONCE');
    assert.equal(calls, 1);
    assert.equal(post(h, envelope()).success, true);
    assert.ok(store.ttl > 600, 'remembered longer than the whole timestamp window');
  });

  test('an unsigned request cannot burn a nonce, and a malformed nonce is refused', () => {
    const env = envelope();
    assert.equal(post(h, Object.assign({}, env, { signature: '0'.repeat(64) })).error.code, 'INVALID_SIGNATURE');
    assert.equal(store.size, 0);
    assert.equal(post(h, env).success, true);
    const ts = Math.floor(Date.now() / 1000);
    const payload = { action: 'dashboardCall', fn: 'getAppInfo', args: [] };
    const signature = AuthSecurity.computeHmacSha256(AuthSecurity.buildSignatureString('1', ts, 'a b', payload), secret);
    assert.equal(post(h, { version: '1', timestamp: ts, nonce: 'a b', payload, signature }).error.code, 'REPLAYED_NONCE');
  });

  test('a cache outage does not take the app down', () => {
    h.nonceCache = { get: () => { throw new Error('cache down'); }, put: () => {} };
    assert.equal(post(h, envelope()).success, true);
  });
});
