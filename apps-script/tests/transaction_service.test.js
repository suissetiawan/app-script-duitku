const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { TransactionService } = require('../src/TransactionService.js');

class MockRepository {
  constructor() {
    this.items = [];
  }
  create(item) {
    this.items.push(item);
    return item;
  }
  appendRow(item) {
    return this.create(item);
  }
  findById(id) {
    return this.items.find(i => i.transaction_id === id) || null;
  }
  update(id, updates) {
    const idx = this.items.findIndex(i => i.transaction_id === id);
    if (idx === -1) throw new Error('Not found');
    this.items[idx] = Object.assign({}, this.items[idx], updates);
    return this.items[idx];
  }
  markReversed(id, revId, reason) {
    return this.update(id, {
      status: 'reversed',
      reversed_by_transaction_id: revId,
      notes: `Reversed: ${reason}`
    });
  }
  list(filters = {}) {
    let res = [...this.items];
    if (filters.status) res = res.filter(r => r.status === filters.status);
    if (filters.type) res = res.filter(r => r.type === filters.type);
    return res;
  }
}

class MockAuditLog {
  constructor() {
    this.logs = [];
  }
  log(entityTypeOrObj, entityId, action, ...rest) {
    if (typeof entityTypeOrObj === 'object' && entityTypeOrObj !== null) {
      this.logs.push(entityTypeOrObj);
      return entityTypeOrObj;
    }
    const entry = { entity_type: entityTypeOrObj, entity_id: entityId, action };
    this.logs.push(entry);
    return entry;
  }
}

describe('TransactionService Tests', () => {
  let mockRepos;
  let service;
  const context = {
    accounts: [
      { account_id: 'acc_bca', account_name: 'BCA', is_active: true },
      { account_id: 'acc_bri', account_name: 'BRI', is_active: true }
    ],
    categories: [
      { category_id: 'cat_food', category_name: 'Food', category_type: 'expense', is_active: true },
      { category_id: 'cat_salary', category_name: 'Salary', category_type: 'income', is_active: true }
    ]
  };

  beforeEach(() => {
    mockRepos = {
      Transactions: new MockRepository(),
      Accounts: { listActive: () => context.accounts },
      Categories: { listActive: () => context.categories },
      AuditLogs: new MockAuditLog()
    };
    service = new TransactionService(mockRepos);
  });

  test('TC001: Successfully creates expense and writes audit log', () => {
    const created = service.createTransaction({
      type: 'expense',
      amount: '35rb',
      description: 'Makan siang',
      category_id: 'cat_food',
      account_id: 'acc_bca',
      source_channel: 'slack'
    }, context);

    assert.equal(created.amount, 35000);
    assert.equal(created.status, 'saved');
    assert.equal(created.transaction.status, 'confirmed');
    assert.equal(mockRepos.Transactions.items.length, 1);
    assert.equal(mockRepos.AuditLogs.logs.length, 1);
    assert.equal(mockRepos.AuditLogs.logs[0].action, 'created');
  });

  test('TC010: Reversal marks transaction reversed and creates reversal audit log', () => {
    const created = service.createTransaction({
      type: 'expense',
      amount: 50000,
      description: 'Salah catat',
      category_id: 'cat_food',
      account_id: 'acc_bca'
    }, context);

    const reversed = service.reverseTransaction(created.transaction_id, 'Salah ketik nominal');
    assert.equal(reversed.status, 'reversed');
    assert.match(reversed.reversed_by_transaction_id, /^rev_txn_/);
    assert.equal(mockRepos.AuditLogs.logs.length, 2);
    assert.equal(mockRepos.AuditLogs.logs[1].action, 'reversed');

    // Attempting to reverse again throws error
    assert.throws(() => service.reverseTransaction(created.transaction_id), /already reversed/);
  });

  test('TC011: Updates transaction description and records audit log', () => {
    const created = service.createTransaction({
      type: 'expense',
      amount: 25000,
      description: 'Makan',
      category_id: 'cat_food',
      account_id: 'acc_bca'
    }, context);

    const updated = service.updateTransaction(created.transaction_id, {
      description: 'Makan Bakso Spesial'
    }, context);

    assert.equal(updated.description, 'Makan Bakso Spesial');
    assert.equal(mockRepos.AuditLogs.logs.length, 2);
    assert.equal(mockRepos.AuditLogs.logs[1].action, 'updated');
  });

  test('Financial summary only aggregates confirmed active records', () => {
    service.createTransaction({
      type: 'expense',
      amount: 30000,
      description: 'Kopi',
      category_id: 'cat_food',
      account_id: 'acc_bca'
    }, context);

    const toReverse = service.createTransaction({
      type: 'expense',
      amount: 100000,
      description: 'Dibatalkan',
      category_id: 'cat_food',
      account_id: 'acc_bca'
    }, context);

    service.reverseTransaction(toReverse.transaction_id, 'Cancel');

    const summary = service.getFinancialSummary();
    assert.equal(summary.total_expense, 30000);
    assert.equal(summary.active_transaction_count, 1);
  });
});
