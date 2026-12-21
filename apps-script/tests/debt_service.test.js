const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const DebtService = require('../src/DebtService.js');
const { DashboardAuth } = require('../src/DashboardAuth.js');
const AuthSecurity = require('../src/AuthSecurity.js');

const PIN = '480913';
function useAuthDeps() {
  let secret = null;
  DashboardAuth.deps = {
    config: { get: (name) => (name === 'DASHBOARD_PIN' ? PIN : null) },
    auth: AuthSecurity,
    cache: null,
    getSecret: () => secret,
    setSecret: (v) => { secret = v; },
    setPin: () => {},
    randomHex: () => 'f'.repeat(64)
  };
}

describe('DebtService Tests (Utang & Piutang)', () => {
  let mockRepos;
  let token;
  let debts;
  let payments;
  let audits;
  let transactions;

  beforeEach(() => {
    useAuthDeps();
    token = DashboardAuth.login(PIN).token;
    debts = [];
    payments = [];
    audits = [];
    transactions = [];

    mockRepos = {
      Transactions: {
        list: () => [...transactions],
        insert: (t) => { transactions.push(t); return t; }
      },
      Debts: {
        listAll: () => debts.map(d => Object.assign({}, d)),
        findById: (id) => debts.find(d => d.debt_id === id) || null,
        insert: (d) => { debts.push(Object.assign({}, d)); return d; },
        update: (id, updates) => {
          const d = debts.find(x => x.debt_id === id);
          if (!d) throw new Error(`NOT_FOUND: ${id}`);
          Object.assign(d, updates);
          return Object.assign({}, d);
        }
      },
      DebtPayments: {
        listAll: () => payments.map(p => Object.assign({}, p)),
        listByDebtId: (id) => payments.filter(p => p.debt_id === id).map(p => Object.assign({}, p)),
        insert: (p) => { payments.push(Object.assign({}, p)); return p; }
      },
      AuditLogs: {
        log: (...args) => audits.push(args)
      }
    };
    DebtService.setRepositories(mockRepos);
  });

  test('creates receivable & payable without touching Transactions and computes net position', () => {
    const rec = DebtService.createDebt(token, {
      debt_type: 'receivable',
      counterparty: 'Budi',
      description: 'Talangin makan siang',
      principal_amount: 150000,
      due_date: '2099-12-31' // far future: must never become overdue as the calendar moves on
    });
    assert.equal(rec.debt_type, 'receivable');
    assert.equal(rec.remaining_amount, 150000);
    assert.equal(rec.status, 'open');

    const pay = DebtService.createDebt(token, {
      debt_type: 'payable',
      counterparty: 'Andi',
      principal_amount: '500rb',
      due_date: '2020-01-01' // overdue relative to today
    });
    assert.equal(pay.debt_type, 'payable');
    assert.equal(pay.principal_amount, 500000);
    assert.equal(pay.description, 'Utang ke Andi');

    const view = DebtService.listDebts(token);
    assert.equal(view.items.length, 2);
    assert.equal(view.summary.total_receivable_open, 150000);
    assert.equal(view.summary.total_payable_open, 500000);
    assert.equal(view.summary.net_position, -350000);
    assert.equal(view.summary.overdue_count, 1);
    assert.equal(transactions.length, 0); // strictly isolated from Transactions
    assert.equal(audits.length, 2);
  });

  test('rejects invalid input and missing fields', () => {
    assert.throws(() => DebtService.createDebt(token, { debt_type: 'other', counterparty: 'Budi', principal_amount: 1000 }), /VALIDATION_FAILED/);
    assert.throws(() => DebtService.createDebt(token, { debt_type: 'receivable', counterparty: '  ', principal_amount: 1000 }), /VALIDATION_FAILED/);
    assert.throws(() => DebtService.createDebt(token, { debt_type: 'receivable', counterparty: 'Budi', principal_amount: 0 }), /VALIDATION_FAILED/);
    assert.throws(() => DebtService.createDebt(token, { debt_type: 'receivable', counterparty: 'Budi', principal_amount: 100.5 }), /VALIDATION_FAILED/);
    assert.throws(() => DebtService.createDebt(token, { debt_type: 'receivable', counterparty: 'Budi', principal_amount: 50000, due_date: '20-12-2026' }), /VALIDATION_FAILED/);
  });

  test('records partial payment then full settlement, rejecting overpayment or settled payments', () => {
    const rec = DebtService.createDebt(token, {
      debt_type: 'receivable',
      counterparty: 'Budi',
      principal_amount: 200000
    });

    const p1 = DebtService.recordDebtPayment(token, {
      debt_id: rec.debt_id,
      amount: 75000,
      date: '2026-12-05',
      notes: 'Cicilan 1'
    });
    assert.equal(p1.debt.paid_amount, 75000);
    assert.equal(p1.debt.remaining_amount, 125000);
    assert.equal(p1.debt.status, 'partial');
    assert.equal(p1.debt.payments.length, 1);

    assert.throws(() => DebtService.recordDebtPayment(token, { debt_id: rec.debt_id, amount: 130000 }), /melebihi sisa/);

    const p2 = DebtService.recordDebtPayment(token, {
      debt_id: rec.debt_id,
      amount: 125000,
      date: '2026-12-06'
    });
    assert.equal(p2.debt.paid_amount, 200000);
    assert.equal(p2.debt.remaining_amount, 0);
    assert.equal(p2.debt.status, 'settled');
    assert.equal(p2.debt.payments.length, 2);

    assert.throws(() => DebtService.recordDebtPayment(token, { debt_id: rec.debt_id, amount: 1000 }), /sudah lunas/);
  });

  test('cancelDebt marks open debt cancelled with audit trail and rejects cancelling settled debts', () => {
    const d1 = DebtService.createDebt(token, { debt_type: 'payable', counterparty: 'Cici', principal_amount: 100000 });
    const cancelled = DebtService.cancelDebt(token, d1.debt_id, 'Salah catat');
    assert.equal(cancelled.status, 'cancelled');
    assert.match(cancelled.notes, /Salah catat/);
    assert.throws(() => DebtService.recordDebtPayment(token, { debt_id: d1.debt_id, amount: 10000 }), /dibatalkan/);
    assert.throws(() => DebtService.cancelDebt(token, d1.debt_id), /sudah dibatalkan/);

    const d2 = DebtService.createDebt(token, { debt_type: 'receivable', counterparty: 'Dodi', principal_amount: 50000 });
    DebtService.recordDebtPayment(token, { debt_id: d2.debt_id, amount: 50000 });
    assert.throws(() => DebtService.cancelDebt(token, d2.debt_id), /sudah lunas/);
  });

  test('every DebtService endpoint rejects missing or invalid session token', () => {
    assert.throws(() => DebtService.listDebts('bad.token'), /UNAUTHORIZED/);
    assert.throws(() => DebtService.createDebt('', { debt_type: 'payable', counterparty: 'X', principal_amount: 1000 }), /UNAUTHORIZED/);
    assert.throws(() => DebtService.recordDebtPayment(null, { debt_id: 'dbt_1', amount: 1000 }), /UNAUTHORIZED/);
    assert.throws(() => DebtService.cancelDebt('bad', 'dbt_1'), /UNAUTHORIZED/);
  });

  test('DebtService & SlashCommandService work in flat GAS global scope without require()', () => {
    const ctx = vm.createContext({
      Repositories: mockRepos,
      ReportService: { today: () => '2026-11-28', currentPeriod: () => '2026-11' },
      NotificationService: {},
      Utils: require('../src/Utils.js'),
      TransactionService: function () {}
    });
    const load = (file) => vm.runInContext(fs.readFileSync(path.join(__dirname, '../src', file), 'utf8'), ctx);
    load('DebtService.js');
    load('SlashCommandService.js');
    const out = vm.runInContext("SlashCommandService.handle({ text: 'utang' })", ctx);
    assert.match(out, /Belum ada utang\/piutang aktif/);
  });
});
