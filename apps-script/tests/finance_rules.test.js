const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const Utils = require('../src/Utils.js');
const Validators = require('../src/Validators.js');
const Repositories = require('../src/Repositories.js');
const TransactionService = require('../src/TransactionService.js');

/**
 * In-memory Mock Sheet Adapter to simulate Google Sheets API
 */
class MockSheet {
  constructor(name, headers) {
    this.name = name;
    this.headers = headers;
    this.rows = []; // 2D array of data (excluding headers)
  }

  getDataRange() {
    const values = [this.headers, ...this.rows];
    return {
      getValues: () => values
    };
  }

  getLastRow() {
    return this.rows.length + 1; // 1-based index including header
  }

  getRange(startRow, startCol, numRows, numCols) {
    const sheet = this;
    return {
      getValues: () => {
        const result = [];
        for (let r = 0; r < numRows; r++) {
          const targetIndex = (startRow - 2) + r;
          if (targetIndex >= 0 && targetIndex < sheet.rows.length) {
            result.push([...sheet.rows[targetIndex]]);
          } else {
            result.push(new Array(sheet.headers.length).fill(''));
          }
        }
        return result;
      },
      setValues: (newValues) => {
        // startRow is 1-based. If startRow > headers row (1), row in this.rows is startRow - 2
        for (let r = 0; r < numRows; r++) {
          const targetIndex = (startRow - 2) + r;
          if (targetIndex >= 0 && targetIndex < sheet.rows.length) {
            sheet.rows[targetIndex] = [...newValues[r]];
          } else {
            sheet.rows.push([...newValues[r]]);
          }
        }
      }
    };
  }
}

class MockSheetAdapter {
  constructor() {
    this.sheets = new Map();
  }

  createSheet(name, headers) {
    const s = new MockSheet(name, headers);
    this.sheets.set(name, s);
    return s;
  }

  getSheetByName(name) {
    return this.sheets.get(name) || null;
  }
}

describe('TransactionService & Financial Correctness Tests', () => {
  let adapter;
  let repos;
  let service;
  let context;

  beforeEach(() => {
    adapter = new MockSheetAdapter();
    adapter.createSheet('Transactions', [
      'transaction_id', 'date', 'type', 'category_id', 'amount',
      'account_id', 'to_account_id', 'description', 'merchant_name',
      'source_channel', 'source_event_id', 'source_message_id',
      'receipt_file_id', 'status', 'confidence', 'created_at',
      'updated_at', 'reversed_by_transaction_id', 'notes'
    ]);
    adapter.createSheet('Accounts', [
      'account_id', 'account_name', 'account_type', 'account_group',
      'institution', 'is_active', 'display_order', 'created_at', 'updated_at'
    ]);
    adapter.createSheet('Categories', [
      'category_id', 'category_name', 'category_type', 'parent_category_id',
      'monthly_budget_default', 'keywords', 'is_active', 'created_at', 'updated_at'
    ]);
    adapter.createSheet('Budgets', [
      'budget_id', 'month', 'category_id', 'planned_amount', 'created_at', 'updated_at'
    ]);
    adapter.createSheet('ProcessedEvents', [
      'event_key', 'event_id', 'channel', 'user_id', 'status',
      'transaction_ids', 'correlation_id', 'retry_count',
      'last_error_code', 'received_at', 'processed_at'
    ]);
    adapter.createSheet('AuditLogs', [
      'audit_id', 'entity_type', 'entity_id', 'action', 'actor_type',
      'actor_id', 'before_json', 'after_json', 'correlation_id', 'created_at'
    ]);

    const opts = { sheetAdapter: adapter };
    repos = {
      transactions: new Repositories.TransactionRepository(opts),
      accounts: new Repositories.AccountRepository(opts),
      categories: new Repositories.CategoryRepository(opts),
      budgets: new Repositories.BudgetRepository(opts),
      events: new Repositories.ProcessedEventRepository(opts),
      audit: new Repositories.AuditLogRepository(opts)
    };

    context = {
      accounts: [
        { account_id: 'acc_bca', account_name: 'BCA Debit', is_active: true },
        { account_id: 'acc_bri', account_name: 'BRI Debit', is_active: true },
        { account_id: 'acc_cc_bca', account_name: 'BCA Credit Card', is_active: true }
      ],
      categories: [
        { category_id: 'cat_food', category_name: 'Food & Beverage', category_type: 'expense', is_active: true },
        { category_id: 'cat_salary', category_name: 'Salary', category_type: 'income', is_active: true }
      ]
    };

    service = new TransactionService(repos);
  });

  test('TC001: Expense 35rb creates transaction and logs audit', () => {
    const res = service.createTransaction({
      type: 'expense',
      amount: '35rb',
      description: 'Makan siang',
      category_id: 'cat_food',
      account_id: 'acc_bca',
      source_channel: 'slack'
    }, context);

    assert.equal(res.status, 'saved');
    assert.equal(res.transaction.amount, 35000);
    assert.equal(res.transaction.type, 'expense');

    // Verify stored in repository
    const stored = repos.transactions.findById('transaction_id', res.transaction.transaction_id);
    assert.ok(stored);
    assert.equal(stored.amount, 35000);

    // Verify audit log
    const audits = repos.audit.getAll();
    assert.equal(audits.length, 1);
    assert.equal(audits[0].entity_id, res.transaction.transaction_id);
    assert.equal(audits[0].action, 'created');
  });

  test('TC007: Transfer does not affect income or expense totals', () => {
    // 1. Create income 10.000.000
    service.createTransaction({
      type: 'income',
      amount: 10000000,
      description: 'Gaji',
      category_id: 'cat_salary',
      account_id: 'acc_bri',
      source_channel: 'slack'
    }, context);

    // 2. Create expense 200.000
    service.createTransaction({
      type: 'expense',
      amount: 200000,
      description: 'Makan',
      category_id: 'cat_food',
      account_id: 'acc_bca',
      source_channel: 'slack'
    }, context);

    // 3. Create transfer 1.000.000 from BRI to BCA
    service.createTransaction({
      type: 'transfer',
      amount: 1000000,
      description: 'Transfer dana BRI -> BCA',
      account_id: 'acc_bri',
      to_account_id: 'acc_bca',
      source_channel: 'slack'
    }, context);

    // Calculate Summary
    const txns = repos.transactions.getAll();
    const summary = service.calculateSummary(txns);

    assert.equal(summary.total_income, 10000000);
    assert.equal(summary.total_expense, 200000);
    assert.equal(summary.net_cash_flow, 9800000);
    assert.equal(summary.transfer_count, 1);
  });

  test('TC008 & TC009: Credit card purchase is expense, repayment is transfer', () => {
    // Purchase using Credit Card -> Expense
    service.createTransaction({
      type: 'expense',
      amount: 500000,
      description: 'Belanja supermarket',
      category_id: 'cat_food',
      account_id: 'acc_cc_bca',
      source_channel: 'slack'
    }, context);

    // Repayment of Credit Card from Bank -> Transfer
    service.createTransaction({
      type: 'transfer',
      amount: 500000,
      description: 'Bayar tagihan CC BCA',
      account_id: 'acc_bri',
      to_account_id: 'acc_cc_bca',
      source_channel: 'slack'
    }, context);

    const txns = repos.transactions.getAll();
    const summary = service.calculateSummary(txns);

    // Total expense must be ONLY 500.000 (not double counted as 1.000.000!)
    assert.equal(summary.total_expense, 500000);
    assert.equal(summary.total_income, 0);
    assert.equal(summary.transfer_count, 1);
  });

  test('TC010 & TC019: Reversal preserves audit and excludes transaction from totals and budget', () => {
    // Create expense
    const createRes = service.createTransaction({
      type: 'expense',
      amount: 150000,
      date: '2026-11-20',
      description: 'Salah input makan',
      category_id: 'cat_food',
      account_id: 'acc_bca',
      source_channel: 'slack'
    }, context);

    const txnId = createRes.transaction.transaction_id;

    // Before reversal: expense is 150.000
    let txns = repos.transactions.getAll();
    let summary = service.calculateSummary(txns);
    assert.equal(summary.total_expense, 150000);

    // Reverse transaction
    const reversed = service.reverseTransaction(txnId, 'Salah nominal');
    assert.equal(reversed.status, 'reversed');

    // After reversal: expense must be 0!
    txns = repos.transactions.getAll();
    summary = service.calculateSummary(txns);
    assert.equal(summary.total_expense, 0);
    assert.equal(summary.reversed_count, 1);

    // Budget check: TC019 - reversed transaction is excluded from actual budget
    const budgetStatus = service.calculateBudgetProgress('2026-11', 'cat_food', 1000000, txns);
    assert.equal(budgetStatus.actual_expense, 0);
    assert.equal(budgetStatus.remaining_budget, 1000000);

    // Audit logs must have both 'created' and 'reversed'
    const audits = repos.audit.getAll();
    assert.equal(audits.length, 2);
    assert.equal(audits[1].action, 'reversed');
  });

  test('TC013: Duplicate event cannot create second transaction', () => {
    const input = {
      type: 'expense',
      amount: 50000,
      description: 'Kopi',
      category_id: 'cat_food',
      account_id: 'acc_bca',
      source_channel: 'slack',
      source_event_id: 'evt_slack_12345'
    };

    // First delivery
    const firstRes = service.createTransaction(input, context);
    assert.equal(firstRes.status, 'saved');

    // Second delivery (queue retry with same source_event_id)
    const secondRes = service.createTransaction(input, context);
    assert.equal(secondRes.status, 'duplicate');
    assert.equal(secondRes.transaction, null);

    // Repository must contain only 1 transaction!
    const allTxns = repos.transactions.getAll();
    assert.equal(allTxns.length, 1);
  });

  test('TC018: Budget calculation: planned minus actual', () => {
    // Add two expenses in November
    service.createTransaction({
      type: 'expense',
      amount: 250000,
      date: '2026-11-05',
      description: 'Makan A',
      category_id: 'cat_food',
      account_id: 'acc_bca',
      source_channel: 'slack'
    }, context);

    service.createTransaction({
      type: 'expense',
      amount: 350000,
      date: '2026-11-12',
      description: 'Makan B',
      category_id: 'cat_food',
      account_id: 'acc_bca',
      source_channel: 'slack'
    }, context);

    const txns = repos.transactions.getAll();
    const budgetStatus = service.calculateBudgetProgress('2026-11', 'cat_food', 1000000, txns);

    assert.equal(budgetStatus.planned_amount, 1000000);
    assert.equal(budgetStatus.actual_expense, 600000);
    assert.equal(budgetStatus.remaining_budget, 400000);
  });
});
