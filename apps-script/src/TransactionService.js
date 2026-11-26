/**
 * Suis Finance Tracker - Transaction Service
 * Orchestrates business operations: create, transfer, reverse, idempotency, and audit logging.
 */

function _txGetValidators() {
  if (typeof Validators !== 'undefined') return Validators;
  return typeof require !== 'undefined' ? require('./Validators.js') : null;
}
function _txGetCalculator() {
  if (typeof FinancialCalculator !== 'undefined') return FinancialCalculator;
  return typeof require !== 'undefined' ? require('./FinancialCalculator.js') : null;
}
function _txGetUtils() {
  if (typeof Utils !== 'undefined') return Utils;
  return typeof require !== 'undefined' ? require('./Utils.js') : null;
}

class TransactionService {
  /**
   * @param {Object} repositories - { transactions, accounts, categories, budgets, processedEvents, auditLogs }
   */
  constructor(repositories = {}) {
    let repos = repositories;
    if (!repos || Object.keys(repos).length === 0) {
      if (typeof Repositories !== 'undefined') {
        repos = Repositories;
      } else if (typeof require !== 'undefined') {
        const repoMod = require('./Repositories.js');
        repos = repoMod.Repositories || repoMod;
      }
    }
    this.txnRepo = repos ? (repos.transactions || repos.Transactions) : null;
    this.accRepo = repos ? (repos.accounts || repos.Accounts) : null;
    this.catRepo = repos ? (repos.categories || repos.Categories) : null;
    this.bgtRepo = repos ? (repos.budgets || repos.Budgets) : null;
    this.eventRepo = repos ? (repos.processedEvents || repos.events || repos.ProcessedEvents) : null;
    this.auditRepo = repos ? (repos.auditLogs || repos.audit || repos.AuditLogs) : null;
  }

  /**
   * Convenience alias for createTransaction
   */
  createTransaction(candidateInput, context = {}, options = {}) {
    const res = this.processTransactionEvent(candidateInput, Object.assign({}, context, options));
    const txn = res.transactions ? res.transactions[0] : null;
    return Object.assign({}, txn, {
      status: res.status,
      transaction: txn,
      message: res.message
    });
  }

  calculateSummary(transactions) {
    const calc = _txGetCalculator();
    return calc ? calc.calculateSummary(transactions) : { total_income: 0, total_expense: 0, net_cash_flow: 0 };
  }

  getFinancialSummary(filters = {}) {
    const transactions = this.txnRepo 
      ? (typeof this.txnRepo.list === 'function' ? this.txnRepo.list(filters) : (typeof this.txnRepo.getAll === 'function' ? this.txnRepo.getAll() : []))
      : [];
    const calc = _txGetCalculator();
    return calc ? calc.calculateSummary(transactions) : { total_income: 0, total_expense: 0, net_cash_flow: 0 };
  }

  calculateBudgetProgress(month, categoryId, plannedAmount, transactions = []) {
    const utils = _txGetUtils();
    const catTxns = transactions.filter(t => {
      const matchCat = t.category_id === categoryId;
      const matchMonth = utils ? utils.Dates.toMonthString(t.date) === month : true;
      return matchCat && matchMonth;
    });
    const calc = _txGetCalculator();
    const progress = calc ? calc.calculateBudgetProgress(plannedAmount, catTxns) : { actual_spending: 0, remaining_amount: plannedAmount };
    return {
      month,
      category_id: categoryId,
      planned_amount: plannedAmount,
      actual_expense: progress.actual_spending,
      remaining_budget: progress.remaining_amount
    };
  }

  /**
   * Helper to acquire script lock for critical concurrency writes.
   */
  _withLock(callback) {
    let lock = null;
    if (typeof LockService !== 'undefined' && LockService.getScriptLock) {
      lock = LockService.getScriptLock();
      try {
        // Wait up to 10 seconds for lock
        const hasLock = lock.tryLock(10000);
        if (!hasLock) {
          throw new Error('Could not acquire database lock. Concurrency timeout.');
        }
      } catch (e) {
        throw new Error('Lock acquisition error: ' + e.message);
      }
    }

    try {
      return callback();
    } finally {
      if (lock && lock.hasLock && lock.hasLock()) {
        try {
          lock.releaseLock();
        } catch (e) {
          // ignore release errors
        }
      }
    }
  }

  /**
   * Process and save a validated transaction candidate.
   * Enforces idempotency via event_key if provided.
   */
  processTransactionEvent(candidateInput, eventContext = {}) {
    return this._withLock(() => {
      const utils = _txGetUtils();
      const channel = eventContext.channel || candidateInput.source_channel || 'manual';
      const eventId = eventContext.event_id || candidateInput.source_event_id;
      const eventKey = eventContext.event_key || (eventId ? `${channel}:${eventId}` : null);
      const correlationId = eventContext.correlation_id || (utils ? utils.Ids.correlationId() : 'corr_default');

      // 1. Idempotency Check (TC013)
      if (eventKey && this.eventRepo) {
        const existingEvent = this.eventRepo.findByEventKey(eventKey);
        if (existingEvent && (existingEvent.status === 'completed' || existingEvent.status === 'processing')) {
          return {
            success: true,
            status: 'duplicate',
            message: `Event ${eventKey} has already been processed.`,
            transaction_ids: existingEvent.transaction_ids ? (typeof existingEvent.transaction_ids === 'string' ? JSON.parse(existingEvent.transaction_ids) : existingEvent.transaction_ids) : [],
            correlation_id: correlationId
          };
        }

        // Record event as processing
        this.eventRepo.markEvent({
          event_key: eventKey,
          event_id: eventId || '',
          channel: channel,
          user_id: eventContext.user_id || '',
          status: 'processing',
          correlation_id: correlationId,
          retry_count: 0,
          received_at: eventContext.received_at || (utils ? utils.Dates.nowIso() : new Date().toISOString())
        });
      }

      // 2. Fetch active lookup context
      const activeAccounts = eventContext.accounts || (this.accRepo ? (typeof this.accRepo.getActiveAccounts === 'function' ? this.accRepo.getActiveAccounts() : (typeof this.accRepo.listActive === 'function' ? this.accRepo.listActive() : [])) : []);
      const activeCategories = eventContext.categories || (this.catRepo ? (typeof this.catRepo.getActiveCategories === 'function' ? this.catRepo.getActiveCategories() : (typeof this.catRepo.listActive === 'function' ? this.catRepo.listActive() : [])) : []);

      // 3. Deterministic Validation
      const validators = _txGetValidators();
      if (!validators) throw new Error('Validators module missing.');
      const validated = validators.validateTransaction(candidateInput, {
        accounts: activeAccounts,
        categories: activeCategories
      });

      // 4. Persistence to Sheets
      if (typeof this.txnRepo.insert === 'function') {
        this.txnRepo.insert(validated);
      } else if (typeof this.txnRepo.create === 'function') {
        this.txnRepo.create(validated);
      } else if (typeof this.txnRepo.appendRow === 'function') {
        this.txnRepo.appendRow(validated);
      }

      // 5. Audit Logging
      if (this.auditRepo) {
        this.auditRepo.log({
          entityType: 'transaction',
          entityId: validated.transaction_id,
          action: 'created',
          actorType: eventContext.actor_type || 'owner',
          actorId: eventContext.actor_id || validated.source_channel,
          before: null,
          after: validated,
          correlationId
        });
      }

      // 6. Update Event Ledger to completed
      if (eventKey && this.eventRepo) {
        this.eventRepo.markEvent({
          event_key: eventKey,
          status: 'completed',
          transaction_ids: JSON.stringify([validated.transaction_id]),
          processed_at: utils ? utils.Dates.nowIso() : new Date().toISOString()
        });
      }

      return {
        success: true,
        status: 'saved',
        transactions: [validated],
        correlation_id: correlationId
      };
    });
  }

  /**
   * Reverse an existing transaction.
   * TC010: Preserves audit history; excluded from normal financial aggregates.
   */
  reverseTransaction(transactionId, reason = 'User requested reversal', actor = { type: 'owner', id: 'owner' }) {
    return this._withLock(() => {
      const utils = _txGetUtils();
      const existing = typeof this.txnRepo.findById === 'function'
        ? (this.txnRepo.findById.length === 1 ? this.txnRepo.findById(transactionId) : this.txnRepo.findById('transaction_id', transactionId))
        : null;
      if (!existing) {
        throw new Error(`Transaction ${transactionId} not found.`);
      }
      if (existing.status === 'reversed') {
        throw new Error(`Transaction ${transactionId} is already reversed.`);
      }

      const reversalTxnId = `rev_${transactionId}`;
      const correlationId = utils ? utils.Ids.correlationId() : 'corr_rev';

      const updated = this.txnRepo.markReversed(transactionId, reversalTxnId, reason);

      const actorType = (actor && actor.type) ? actor.type : 'owner';
      const actorId = (actor && actor.id) ? actor.id : (typeof actor === 'string' ? actor : 'owner');

      if (this.auditRepo) {
        this.auditRepo.log({
          entityType: 'transaction',
          entityId: transactionId,
          action: 'reversed',
          actorType,
          actorId,
          before: existing,
          after: updated,
          correlationId
        });
      }

      return updated || {
        success: true,
        status: 'reversed',
        transaction_id: transactionId,
        reversal_id: reversalTxnId
      };
    });
  }

  /**
   * Update an existing transaction (TC011/TC012).
   */
  updateTransaction(transactionId, updates, contextOrActor = {}, maybeActor = {}) {
    return this._withLock(() => {
      const existing = typeof this.txnRepo.findById === 'function'
        ? (this.txnRepo.findById.length === 1 ? this.txnRepo.findById(transactionId) : this.txnRepo.findById('transaction_id', transactionId))
        : null;
      if (!existing) {
        throw new Error(`Transaction ${transactionId} not found.`);
      }

      const updated = typeof this.txnRepo.update === 'function'
        ? this.txnRepo.update(transactionId, updates)
        : this.txnRepo.updateById('transaction_id', transactionId, updates);

      let actorType = 'owner';
      let actorId = 'owner';
      if (contextOrActor && contextOrActor.type && (contextOrActor.type === 'owner' || contextOrActor.type === 'system')) {
        actorType = contextOrActor.type;
        actorId = contextOrActor.id || 'owner';
      } else if (maybeActor && maybeActor.type) {
        actorType = maybeActor.type;
        actorId = maybeActor.id || 'owner';
      }

      if (this.auditRepo) {
        this.auditRepo.log({
          entityType: 'transaction',
          entityId: transactionId,
          action: 'updated',
          actorType,
          actorId,
          before: existing,
          after: updated,
          correlationId: ''
        });
      }

      return updated;
    });
  }

  /**
   * Get financial summary with consistent calculation rules across chat & dashboard.
   */
  getSummary(filters = {}) {
    const transactions = this.txnRepo.find(filters);
    const calc = _txGetCalculator();
    return calc ? calc.calculateSummary(transactions) : { total_income: 0, total_expense: 0, net_cash_flow: 0 };
  }

  /**
   * Get budget status for a given month.
   */
  getBudgetStatus(month) {
    const budgets = this.bgtRepo ? this.bgtRepo.findByMonth(month) : [];
    const transactions = this.txnRepo.find({ from_date: `${month}-01`, to_date: `${month}-31` });
    const calc = _txGetCalculator();

    return budgets.map(bgt => {
      const catTxns = transactions.filter(t => t.category_id === bgt.category_id);
      const progress = calc ? calc.calculateBudgetProgress(Number(bgt.planned_amount), catTxns) : { actual_spending: 0, remaining_amount: Number(bgt.planned_amount) };
      return {
        budget_id: bgt.budget_id,
        month: bgt.month,
        category_id: bgt.category_id,
        ...progress
      };
    });
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = TransactionService;
  TransactionService.TransactionService = TransactionService;
}
