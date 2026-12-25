/**
 * Numi - Transaction Service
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
    const txn = res.transactions && res.transactions.length ? res.transactions[0] : null;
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
   * Transactions already written for this message or request. This, not the event ledger,
   * proves a save happened: the ledger can be left at "processing" by a crashed attempt.
   */
  findSavedForEvent(channel, eventId, messageId) {
    const field = eventId ? 'source_event_id' : 'source_message_id';
    const id = String(eventId || messageId || '');
    if (!id || !this.txnRepo || typeof this.txnRepo.list !== 'function') return [];
    return this.txnRepo.list({}).filter(t => String(t[field] || '') === id && t.source_channel === channel);
  }

  /** Writes pending changes now, so a failure surfaces here and the next lock holder sees the rows. */
  _flush() {
    if (typeof SpreadsheetApp !== 'undefined' && SpreadsheetApp.flush) SpreadsheetApp.flush();
  }

  _insertAll(rows) {
    if (typeof this.txnRepo.insertMany === 'function') return this.txnRepo.insertMany(rows);
    const method = ['insert', 'create', 'appendRow'].find(m => typeof this.txnRepo[m] === 'function');
    return rows.map(r => this.txnRepo[method](r));
  }

  /** Bookkeeping after the commit: a failure is logged, never reported as "not saved". */
  _afterCommit(label, correlationId, fn) {
    try {
      fn();
    } catch (err) {
      console.error(`[${correlationId}] ${label} failed after commit: ${String(err && err.message || err).slice(0, 200)}`);
    }
  }

  /**
   * Process and save a validated transaction candidate.
   * Enforces idempotency via event_key if provided.
   */
  processTransactionEvent(candidateInput, eventContext = {}) {
    return this.processTransactionBatch([candidateInput], eventContext);
  }

  /**
   * Saves every transaction extracted from ONE chat message as one unit:
   * - the event idempotency check runs once for the whole message;
   * - every candidate is validated before anything is written, so an invalid
   *   item never leaves the message half-saved;
   * - all rows are written in one call, so a crash cannot leave half a message;
   * - the event is marked completed with all transaction IDs.
   * An earlier attempt that never completed is judged by the rows it left behind:
   * rows found means it was saved (duplicate), none means this attempt saves it.
   * `eventContext.request_id` (dashboard) works the same way without an event row.
   * A validation failure marks the event "failed" (not "processing"), so the
   * owner can resend the corrected message.
   */
  processTransactionBatch(candidates, eventContext = {}) {
    const list = Array.isArray(candidates) ? candidates.filter(Boolean) : [];
    if (!list.length) throw new Error('No transactions to save.');
    return this._withLock(() => {
      const utils = _txGetUtils();
      const first = list[0];
      const channel = eventContext.channel || first.source_channel || 'manual';
      const requestId = eventContext.request_id || '';
      const eventId = requestId || eventContext.event_id || first.source_event_id;
      const eventKey = requestId ? null : (eventContext.event_key || (eventId ? `${channel}:${eventId}` : null));
      const findSaved = () => this.findSavedForEvent(channel, eventId, first.source_message_id);
      const correlationId = eventContext.correlation_id || (utils ? utils.Ids.correlationId() : 'corr_default');

      // 1. Idempotency check, once per message (TC013)
      if (requestId) {
        const saved = findSaved();
        if (saved.length) {
          return {
            success: true,
            status: 'duplicate',
            message: 'Request has already been saved.',
            transactions: saved,
            transaction_ids: saved.map(t => t.transaction_id),
            correlation_id: correlationId
          };
        }
      }
      if (eventKey && this.eventRepo) {
        const existingEvent = this.eventRepo.findByEventKey(eventKey);
        const completed = Boolean(existingEvent) && existingEvent.status === 'completed';
        // We hold the lock, so an event that is not completed belongs to an attempt that died.
        const leftBehind = existingEvent && !completed ? findSaved() : [];
        if (leftBehind.length) {
          existingEvent.transaction_ids = JSON.stringify(leftBehind.map(t => t.transaction_id));
          this._afterCommit('Event ledger repair', correlationId, () => this.eventRepo.markEvent({
            event_key: eventKey, status: 'completed', transaction_ids: existingEvent.transaction_ids
          }));
        }
        if (completed || leftBehind.length) {
          return {
            success: true,
            status: 'duplicate',
            message: `Event ${eventKey} has already been processed.`,
            transactions: [],
            transaction_ids: existingEvent.transaction_ids ? (typeof existingEvent.transaction_ids === 'string' ? JSON.parse(existingEvent.transaction_ids) : existingEvent.transaction_ids) : [],
            correlation_id: correlationId
          };
        }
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

      // 2. Active lookup context
      const activeAccounts = eventContext.accounts || (this.accRepo ? (typeof this.accRepo.getActiveAccounts === 'function' ? this.accRepo.getActiveAccounts() : (typeof this.accRepo.listActive === 'function' ? this.accRepo.listActive() : [])) : []);
      const activeCategories = eventContext.categories || (this.catRepo ? (typeof this.catRepo.getActiveCategories === 'function' ? this.catRepo.getActiveCategories() : (typeof this.catRepo.listActive === 'function' ? this.catRepo.listActive() : [])) : []);

      // 3. Validate ALL before writing ANY
      const validators = _txGetValidators();
      if (!validators) throw new Error('Validators module missing.');
      let validated;
      try {
        validated = list.map(c => validators.validateTransaction(c, { accounts: activeAccounts, categories: activeCategories }));
      } catch (err) {
        if (eventKey && this.eventRepo) {
          this.eventRepo.markEvent({ event_key: eventKey, status: 'failed', last_error_code: 'VALIDATION_FAILED' });
        }
        throw err;
      }

      // 4. Persist all, then audit each
      try {
        this._insertAll(validated);
        this._flush();
      } catch (err) {
        console.error(`[${correlationId}] Saving transactions failed: ${String(err && err.message || err).slice(0, 200)}`);
        // The write may have landed although the call failed; only the sheet knows.
        let landed = null;
        try { landed = eventId || first.source_message_id ? findSaved().length : null; } catch (e) { /* stays unknown */ }
        if (!landed) {
          if (eventKey && this.eventRepo) {
            this._afterCommit('Marking event failed', correlationId, () => this.eventRepo.markEvent({
              event_key: eventKey, status: 'failed', last_error_code: 'SAVE_FAILED'
            }));
          }
          throw new Error(landed === 0
            ? 'SAVE_FAILED: Transaksinya belum tersimpan. Coba lagi sebentar lagi ya.'
            : 'SAVE_FAILED: Aku belum bisa memastikan transaksinya tersimpan. Cek transaksi terakhir dulu sebelum kirim ulang ya.');
        }
      }
      validated.forEach(v => {
        if (this.auditRepo) {
          this._afterCommit(`Audit log for ${v.transaction_id}`, correlationId, () => this.auditRepo.log({
            entityType: 'transaction',
            entityId: v.transaction_id,
            action: 'created',
            actorType: eventContext.actor_type || 'owner',
            actorId: eventContext.actor_id || v.source_channel,
            before: null,
            after: v,
            correlationId
          }));
        }
      });

      // 5. Event ledger → completed with every ID
      if (eventKey && this.eventRepo) {
        this._afterCommit('Event ledger', correlationId, () => this.eventRepo.markEvent({
          event_key: eventKey,
          status: 'completed',
          transaction_ids: JSON.stringify(validated.map(v => v.transaction_id)),
          processed_at: utils ? utils.Dates.nowIso() : new Date().toISOString()
        }));
      }

      return {
        success: true,
        status: 'saved',
        transactions: validated,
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
