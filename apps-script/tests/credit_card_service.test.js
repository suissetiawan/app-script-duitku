/**
 * Credit-card bills: billing cycle, repayments as transfers, due dates, `/numi tagihan`,
 * the dashboard RPC and the card settings on an account. Real repositories over
 * in-memory sheets; synthetic data only.
 */
const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const Repos = require('../src/Repositories.js');
const FinancialCalculator = require('../src/FinancialCalculator.js');
const Utils = require('../src/Utils.js');
const AuthSecurity = require('../src/AuthSecurity.js');
const { DashboardAuth } = require('../src/DashboardAuth.js');
const { ReportService } = require('../src/ReportService.js');
const { NotificationService } = require('../src/NotificationService.js');
const { SlashCommandService, slashHelp } = require('../src/SlashCommandService.js');
const { CreditCardService, getCreditCardBills } = require('../src/CreditCardService.js');
const { SettingsService, saveAccount } = require('../src/SettingsService.js');

const PIN = '480913';
const TXN_HEADERS = ['transaction_id', 'date', 'type', 'category_id', 'amount', 'account_id', 'to_account_id', 'description', 'merchant_name', 'status', 'created_at'];
const ACC_HEADERS = ['account_id', 'account_name', 'account_type', 'institution', 'is_active', 'statement_day', 'due_day', 'opening_balance'];

/** In-memory sheet that supports cell-level getRange/setValues and growing headers. */
function sheet(headers, rows = []) {
  const data = [headers.slice(), ...rows.map(r => r.slice())];
  return {
    data,
    getDataRange: () => ({ getValues: () => data.map(r => r.slice()) }),
    getLastRow: () => data.length,
    getLastColumn: () => data[0].length,
    appendRow: (r) => data.push(r.slice()),
    getRange: (row, col, nr, nc) => ({
      getValues: () => data.slice(row - 1, row - 1 + nr).map(r => { const out = r.slice(col - 1, col - 1 + nc); while (out.length < nc) out.push(''); return out; }),
      setValues: (vals) => vals.forEach((v, i) => v.forEach((cell, j) => { data[row - 1 + i][col - 1 + j] = cell; })),
      setFontWeight: () => {}
    })
  };
}

let sheets, repos, token, today, audits;
let seq = 0;
const add = (date, type, amount, opts = {}) => {
  seq += 1;
  sheets.Transactions.data.push([`t${seq}`, date, type, 'cat_food', amount, opts.account || 'acc_cc', opts.to || '', opts.desc || `t${seq}`, '', opts.status || 'confirmed', `${date}T10:00:00Z`]);
};
const purchase = (date, amount, opts) => add(date, 'expense', amount, opts);
const repay = (date, amount) => add(date, 'transfer', amount, { account: 'acc_bca', to: 'acc_cc' });

function setup(cardRow) {
  seq = 0;
  sheets = {
    Transactions: sheet(TXN_HEADERS),
    Accounts: sheet(ACC_HEADERS, [
      ['acc_bca', 'BCA Debit', 'bank', 'BCA', true, '', '', ''],
      cardRow || ['acc_cc', 'Kartu BCA', 'credit_card', 'BCA', true, 4, 24, '']
    ])
  };
  const adapter = { getSheetByName: (n) => sheets[n] };
  audits = [];
  repos = {
    Transactions: new Repos.TransactionRepository({ sheetAdapter: adapter }),
    Accounts: new Repos.AccountRepository({ sheetAdapter: adapter }),
    AuditLogs: { log: (...args) => audits.push(args) }
  };
  ReportService.deps = { repos, calc: FinancialCalculator, utils: Utils, cache: null, dataVersion: () => '1', today: () => today, gemini: () => ({}) };
  CreditCardService.deps = {
    repos, utils: Utils, reports: ReportService,
    verify: (t) => DashboardAuth.verify(t)
  };
  SlashCommandService.deps = { repos, reports: ReportService, notifications: NotificationService, cards: CreditCardService, utils: Utils };
  SettingsService.repos = repos;
}

/** A standard month: statement on the 4th, due on the 24th, today = 18 Nov. */
function standardMonth() {
  purchase('2026-10-10', 500000);
  purchase('2026-10-20', 300000);
  purchase('2026-11-03', 200000);
  purchase('2026-11-04', 50000); // on the statement day: belongs to that statement
  purchase('2026-11-05', 120000); // after it: goes into the next bill
  repay('2026-11-10', 400000);
  purchase('2026-11-12', 999999, { status: 'reversed' }); // reversed: never counts
  purchase('2026-11-12', 77777, { account: 'acc_bca' }); // another account
  purchase('2026-11-20', 555555); // after "today"
}

const only = () => CreditCardService.stats().cards[0];

beforeEach(() => {
  let secret = null;
  DashboardAuth.deps = {
    config: { get: (n) => (n === 'DASHBOARD_PIN' ? PIN : null) }, auth: AuthSecurity, cache: null,
    getSecret: () => secret, setSecret: (v) => { secret = v; }, setPin: () => {}, randomHex: () => 'f'.repeat(64)
  };
  token = DashboardAuth.login(PIN).token;
  today = '2026-11-18';
  setup();
});

afterEach(() => {
  ReportService.deps = null;
  CreditCardService.deps = null;
  SlashCommandService.deps = null;
  SettingsService.repos = null;
  DashboardAuth.deps = null;
});

describe('CreditCardService billing cycle', () => {
  test('splits the printed bill, repayments and running purchases', () => {
    standardMonth();
    const c = only();
    assert.equal(c.last_statement_date, '2026-11-04');
    assert.equal(c.next_statement_date, '2026-12-04');
    assert.equal(c.statement_amount, 1050000);
    assert.equal(c.paid_since_statement, 400000);
    assert.equal(c.remaining_statement, 650000);
    assert.equal(c.running_amount, 120000);
    assert.equal(c.total_outstanding, 770000);
    assert.equal(c.due_date, '2026-11-24');
    assert.equal(c.days_to_due, 6);
    assert.equal(c.status, 'upcoming');
  });

  test('a repayment is a transfer: it lowers the bill and never counts as an expense', () => {
    standardMonth();
    const before = FinancialCalculator.calculateSummary(repos.Transactions.list({}));
    // Every purchase counts once (incl. the one dated 20 Nov); the repayment is only a transfer.
    assert.equal(before.total_expense, 500000 + 300000 + 200000 + 50000 + 120000 + 77777 + 555555);
    assert.equal(before.total_transfer, 400000);
  });

  test('due soon, overdue, and paid statuses follow the due date and the remaining bill', () => {
    standardMonth();
    today = '2026-11-22';
    assert.equal(only().status, 'due_soon');
    today = '2026-11-24';
    assert.equal(only().status, 'due_soon');
    assert.equal(only().days_to_due, 0);
    today = '2026-11-26';
    assert.equal(only().status, 'overdue');
    assert.equal(only().days_to_due, -2);
    repay('2026-11-25', 650000);
    const paid = only();
    assert.equal(paid.status, 'paid');
    assert.equal(paid.remaining_statement, 0);
    // By 26 Nov the 20 Nov purchase has happened too, so it is part of the running total.
    assert.equal(paid.running_amount, 120000 + 555555);
    assert.equal(paid.total_outstanding, 120000 + 555555);
  });

  test('paying more than the bill reduces the running purchases, never below zero', () => {
    standardMonth();
    repay('2026-11-15', 1100000); // total after the statement: 1.5M vs a 1.05M bill
    const c = only();
    assert.equal(c.paid_since_statement, 1050000);
    assert.equal(c.remaining_statement, 0);
    assert.equal(c.running_amount, 0);
    assert.equal(c.total_outstanding, 0);
    assert.equal(c.status, 'paid');
  });

  test('a refund (income on the card) and a cash advance (transfer out) move the bill', () => {
    standardMonth();
    add('2026-11-08', 'income', 30000);
    add('2026-11-09', 'transfer', 100000, { account: 'acc_cc', to: 'acc_bca' });
    const c = only();
    assert.equal(c.remaining_statement, 1050000 - 400000 - 30000);
    assert.equal(c.running_amount, 120000 + 100000);
  });

  test('opening balance is debt from before Numi and rolls into the statement', () => {
    setup(['acc_cc', 'Kartu BCA', 'credit_card', 'BCA', true, 4, 24, 200000]);
    standardMonth();
    assert.equal(only().statement_amount, 1250000);
    assert.equal(only().remaining_statement, 850000);
  });

  test('unpaid older bills carry over into the next statement', () => {
    purchase('2026-09-20', 400000);
    purchase('2026-10-20', 300000);
    today = '2026-11-18';
    const c = only();
    assert.equal(c.statement_amount, 700000); // nothing was repaid, so Oct and Sep both still owed
    assert.equal(c.remaining_statement, 700000);
  });

  test('the statement day itself closes the bill on that day', () => {
    purchase('2026-11-03', 100000);
    purchase('2026-11-04', 40000);
    today = '2026-11-04';
    const c = only();
    assert.equal(c.last_statement_date, '2026-11-04');
    assert.equal(c.statement_amount, 140000);
    assert.equal(c.running_amount, 0);
  });

  test('due date rolls into the next month when it is not after the statement day', () => {
    setup(['acc_cc', 'Kartu BCA', 'credit_card', 'BCA', true, 25, 15, '']);
    purchase('2026-11-01', 100000);
    today = '2026-11-28';
    const c = only();
    assert.equal(c.last_statement_date, '2026-11-25');
    assert.equal(c.due_date, '2026-12-15');
    assert.equal(c.days_to_due, 17);
  });

  test('day 31 clamps to the end of short months', () => {
    setup(['acc_cc', 'Kartu BCA', 'credit_card', 'BCA', true, 31, 10, '']);
    today = '2026-03-01';
    const c = only();
    assert.equal(c.last_statement_date, '2026-02-28');
    assert.equal(c.next_statement_date, '2026-03-31');
    assert.equal(c.due_date, '2026-03-10');
  });

  test('a card without a statement day only reports what it owes', () => {
    setup(['acc_cc', 'Kartu BCA', 'credit_card', 'BCA', true, '', '', '']);
    purchase('2026-11-03', 200000);
    repay('2026-11-10', 50000);
    const c = only();
    assert.equal(c.configured, false);
    assert.equal(c.status, 'unconfigured');
    assert.equal(c.total_outstanding, 150000);
    assert.equal(c.due_date, null);
  });

  test('invalid, zero, fractional, reversed, pending and future rows are ignored', () => {
    purchase('2026-11-03', 100000);
    purchase('2026-11-03', 0);
    purchase('2026-11-03', 12.5);
    purchase('2026-11-03', 55555, { status: 'pending' });
    purchase('2026-11-03', 44444, { status: 'reversed' });
    purchase('2026-12-30', 99999);
    assert.equal(only().statement_amount, 100000);
  });

  test('only active credit cards are listed, most urgent first', () => {
    setup(['acc_cc', 'Kartu BCA', 'credit_card', 'BCA', true, 4, 24, '']);
    sheets.Accounts.data.push(['acc_cc2', 'Kartu Jago', 'credit_card', 'Jago', true, 4, 20, '']);
    sheets.Accounts.data.push(['acc_cc3', 'Kartu Lama', 'credit_card', 'X', false, 4, 20, '']);
    purchase('2026-11-03', 100000);
    purchase('2026-11-03', 200000, { account: 'acc_cc2' });
    today = '2026-11-18';
    const s = CreditCardService.stats();
    assert.deepEqual(s.cards.map(c => c.account_id), ['acc_cc2', 'acc_cc']); // earlier due date first
    assert.equal(s.totals.total_outstanding, 300000);
  });

  test('no credit cards reports has_cards = false', () => {
    setup(['acc_x', 'Dompet', 'cash', '', true, '', '', '']);
    const s = CreditCardService.stats();
    assert.equal(s.has_cards, false);
    assert.deepEqual(s.cards, []);
  });
});

describe('getCreditCardBills RPC and /numi tagihan', () => {
  test('requires a valid dashboard session', () => {
    standardMonth();
    assert.throws(() => getCreditCardBills('bad-token'), /UNAUTHORIZED|LOGIN_NOT_CONFIGURED|session|token/i);
    assert.equal(getCreditCardBills(token).cards[0].remaining_statement, 650000);
  });

  test('Slack text shows the bill, the due date and the running total', () => {
    standardMonth();
    const out = SlashCommandService.handle({ text: 'tagihan' });
    assert.match(out, /Kartu BCA/);
    assert.match(out, /cetak tgl 4/);
    assert.match(out, /jatuh tempo 24 Nov \(6 hari lagi\)/);
    assert.match(out, /Rp650\.000/);
    assert.match(out, /Rp770\.000/);
    assert.match(slashHelp('/numi'), /\/numi tagihan/);
  });

  test('Slack text guides the owner when there is no card or no statement day', () => {
    setup(['acc_x', 'Dompet', 'cash', '', true, '', '', '']);
    assert.match(SlashCommandService.handle({ text: 'tagihan' }), /Belum ada kartu kredit/);
    setup(['acc_cc', 'Kartu BCA', 'credit_card', 'BCA', true, '', '', '']);
    assert.match(SlashCommandService.handle({ text: 'kartu' }), /belum ada tanggal cetak/);
  });

  test('breaks down cycle spending and early payments for the next statement', () => {
    today = '2026-12-21';
    setup();
    purchase('2026-12-10', 1860000);
    repay('2026-12-20', 1860000);
    const c = only();
    assert.equal(c.statement_amount, 0);
    assert.equal(c.running_amount, 0);
    assert.equal(c.total_outstanding, 0);
    assert.equal(c.cycle_start_date, '2026-12-05');
    assert.equal(c.cycle_charges, 1860000);
    assert.equal(c.paid_early, 1860000);
    assert.equal(c.prior_credit, 0);
    assert.equal(c.overpaid_amount, 0);

    const out = SlashCommandService.handle({ text: 'tagihan' });
    assert.match(out, /Est\. tagihan 4 Jan: \*Rp0\*/);
    assert.match(out, /5 Des–21 Des: belanja Rp1\.860\.000 · dibayar duluan −Rp1\.860\.000/);
  });

  test('computes net next bill when partially paid early and tracks overpayment', () => {
    today = '2026-12-21';
    setup();
    purchase('2026-12-10', 1860000);
    repay('2026-12-20', 1000000);
    const partial = only();
    assert.equal(partial.cycle_charges, 1860000);
    assert.equal(partial.paid_early, 1000000);
    assert.equal(partial.running_amount, 860000);
    assert.equal(partial.overpaid_amount, 0);

    repay('2026-12-21', 1000000); // total repaid 2,000,000 vs 1,860,000 spent
    const over = only();
    assert.equal(over.paid_early, 2000000);
    assert.equal(over.running_amount, 0);
    assert.equal(over.overpaid_amount, 140000);
    const out = SlashCommandService.handle({ text: 'tagihan' });
    assert.match(out, /lebih bayar Rp140\.000/);
  });

  test('carries prior credit balance into the cycle breakdown without double counting', () => {
    today = '2026-12-21';
    setup();
    repay('2026-12-02', 200000); // credit before Dec 4 statement
    purchase('2026-12-10', 500000);
    const c = only();
    assert.equal(c.statement_amount, 0);
    assert.equal(c.prior_credit, 200000);
    assert.equal(c.cycle_charges, 500000);
    assert.equal(c.paid_early, 0);
    assert.equal(c.running_amount, 300000);
    const out = SlashCommandService.handle({ text: 'tagihan' });
    assert.match(out, /saldo lebih lalu −Rp200\.000/);
  });

  test('unconfigured card and statement day leave cycle breakdown empty', () => {
    today = '2026-12-04'; // on statement day itself
    setup();
    purchase('2026-12-04', 100000);
    const onDay = only();
    assert.equal(onDay.cycle_start_date, null);
    assert.equal(onDay.cycle_charges, 0);
    assert.equal(onDay.statement_amount, 100000);

    setup(['acc_cc', 'Kartu BCA', 'credit_card', 'BCA', true, '', '', '']);
    const unconf = only();
    assert.equal(unconf.cycle_start_date, null);
    assert.equal(unconf.cycle_charges, 0);
    assert.equal(unconf.paid_early, 0);
    assert.equal(unconf.overpaid_amount, 0);
  });
});

describe('saveAccount card settings', () => {
  const save = (o) => saveAccount(token, Object.assign({ account_id: 'acc_cc', account_name: 'Kartu BCA', account_type: 'credit_card' }, o));
  const row = () => repos.Accounts.findById('acc_cc');

  test('reconciles a paid statement once and rolls the net estimate into January', () => {
    const statement_check = { date: '2025-12-04', amount: 900000, includePayments: true };
    purchase('2025-11-26', 110000);
    repay('2025-12-04', 900000);
    purchase('2025-12-25', 510000);
    repay('2025-12-09', 75000);
    repay('2025-12-13', 35000);
    save({ statement_check });
    save({ statement_check });
    today = '2026-01-01';
    const c = only();
    assert.equal(c.statement_amount, 900000);
    assert.equal(c.remaining_statement, 0);
    assert.equal(c.running_amount, 400000);
    today = '2026-01-04';
    assert.equal(only().statement_amount, 400000);
    save({ statement_check: '' });
    assert.equal(only().statement_amount, 0);
  });

  test('bills principal once per statement and preserves the purchase', () => {
    purchase('2026-12-10', 1000000);
    const plan = { transaction_id: 't1', first: '2027-01', months: 3, monthly: 333333 };
    save({ installments: [plan] });
    save({ installments: [plan] });
    today = '2027-01-01';
    assert.equal(only().running_amount, 333333);
    assert.equal(only().total_outstanding, 1000000);
    today = '2027-01-04';
    assert.equal(only().statement_amount, 333333);
    assert.equal(only().running_amount, 333333);
    today = '2027-02-04';
    assert.equal(only().running_amount, 333334);
    today = '2027-03-04';
    assert.equal(only().statement_amount, 1000000);
    assert.equal(only().running_amount, 0);
    assert.equal(repos.Transactions.list({})[0].amount, 1000000);
    for (const bad of [[plan, plan], [{ ...plan, months: 1 }], [{ ...plan, first: '2026-12' }], [{}]]) {
      assert.throws(() => save({ installments: bad }), /INVALID_SETTINGS/);
    }
    repos.Transactions.markReversed('t1', 'r1', 'test');
    assert.equal(only().total_outstanding, 0);
  });

  test('rejects incomplete and unauthorized reconciliations', () => {
    const statement_check = { date: '2026-11-04', amount: 10000, includePayments: false };
    for (const bad of [{}, { ...statement_check, amount: null }, { ...statement_check, date: '2026-11-05' }]) {
      assert.throws(() => save({ statement_check: bad }), /INVALID_SETTINGS/);
    }
    assert.throws(() => saveAccount('nope', { statement_check }), /UNAUTHORIZED|LOGIN_NOT_CONFIGURED|session|token/i);
  });

  for (const issuer of ['jago', 'blu']) {
    test(`saves the ${issuer} debit card design`, () => {
      const card_style = `auto:${issuer}:none:off`;
      saveAccount(token, { account_id: 'acc_bca', account_name: 'Debit', account_type: 'bank', card_style });
      assert.equal(repos.Accounts.findById('acc_bca').card_style, card_style);
    });
  }

  test('persists only supported card designs and preserves them across billing edits', () => {
    const card_style = 'auto:bca:visa:on';
    save({ card_style });
    save({ card_style });
    save({ statement_day: 5 });
    assert.equal(row().card_style, card_style);
    for (const invalid of [null, 12, 'sage:bca', 'sage:url:visa:on', 'sage:bca:fake:on']) {
      assert.throws(() => save({ card_style: invalid }), /INVALID_SETTINGS/);
    }
    assert.equal(row().statement_day, 5);
    save({ card_style: '' });
    assert.equal(row().card_style, '');
  });

  test('saves statement day, due day and opening balance, with an audit entry', () => {
    save({ statement_day: '4', due_day: 24, opening_balance: '250000' });
    assert.equal(row().statement_day, 4);
    assert.equal(row().due_day, 24);
    assert.equal(row().opening_balance, 250000);
    assert.equal(audits.length, 1);
    assert.equal(audits[0][0], 'account');
  });

  test('adds the new columns to an older sheet instead of silently dropping the values', () => {
    sheets.Accounts = sheet(['account_id', 'account_name', 'account_type', 'institution', 'is_active'], [
      ['acc_cc', 'Kartu BCA', 'credit_card', 'BCA', true]
    ]);
    repos.Accounts = new Repos.AccountRepository({ sheetAdapter: { getSheetByName: (n) => sheets[n] } });
    save({ statement_day: 4, due_day: 24 });
    assert.deepEqual(sheets.Accounts.data[0].slice(-3), ['statement_day', 'due_day', 'opening_balance']);
    assert.equal(repos.Accounts.findById('acc_cc').statement_day, 4);
    assert.equal(repos.Accounts.findById('acc_cc').due_day, 24);
  });

  test('leaves the card settings alone when the form does not send them', () => {
    save({ statement_day: 4, due_day: 24 });
    save({ aliases: 'kartu bca' });
    assert.equal(row().statement_day, 4);
    assert.equal(row().due_day, 24);
  });

  test('rejects bad days, a due day without a statement day, and bad money', () => {
    for (const bad of [0, 32, '4.5', 'abc', -1, '04a']) {
      assert.throws(() => save({ statement_day: bad }), /INVALID_SETTINGS.*Tanggal cetak/, `statement_day ${bad}`);
    }
    assert.throws(() => save({ due_day: 99 }), /INVALID_SETTINGS.*Tanggal jatuh tempo/);
    for (const bad of ['1.000', -5, '12e3', 'abc', 10000000001]) {
      assert.throws(() => save({ statement_day: 4, opening_balance: bad }), /INVALID_SETTINGS.*Utang awal/, `opening ${bad}`);
    }
    assert.equal(row().statement_day, 4); // nothing changed
  });

  test('a due day needs a statement day', () => {
    setup(['acc_cc', 'Kartu BCA', 'credit_card', 'BCA', true, '', '', '']);
    assert.throws(() => save({ due_day: 24 }), /INVALID_SETTINGS.*tanggal cetak tagihan dulu/);
    assert.equal(row().due_day, '');
  });

  test('changing a card to another type clears its bill settings', () => {
    save({ statement_day: 4, due_day: 24, opening_balance: 100000 });
    saveAccount(token, { account_id: 'acc_cc', account_name: 'Kartu BCA', account_type: 'bank' });
    assert.equal(row().statement_day, '');
    assert.equal(row().due_day, '');
    assert.equal(row().opening_balance, '');
  });

  test('a non-card account never gets the columns written', () => {
    saveAccount(token, { account_id: 'acc_bca', account_name: 'BCA Debit', account_type: 'bank', statement_day: 4 });
    assert.equal(repos.Accounts.findById('acc_bca').statement_day, '');
  });

  test('refuses an unauthorized caller', () => {
    assert.throws(() => saveAccount('nope', { account_id: 'acc_cc', account_name: 'Kartu BCA', account_type: 'credit_card', statement_day: 4 }), /UNAUTHORIZED|LOGIN_NOT_CONFIGURED|session|token/i);
    assert.equal(row().statement_day, 4); // the seeded value is untouched
  });
});
