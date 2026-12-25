/**
 * Numi - Debt & Receivable Service (Utang & Piutang)
 *
 * Separate ledger in `Debts` and `DebtPayments` so lending, borrowing, and repayments
 * never inflate monthly income, expense, or budget totals in `Transactions`.
 */

const VALID_DEBT_TYPES = ['payable', 'receivable'];

function _debtGetAuth() {
  if (typeof DashboardAuth !== 'undefined') return DashboardAuth;
  return typeof require !== 'undefined' ? require('./DashboardAuth.js').DashboardAuth : null;
}

function _debtGetRepoMod() {
  return typeof require !== 'undefined' ? require('./Repositories.js') : null;
}

let _injectedDebtRepos = null;
function _debtRepos() {
  if (_injectedDebtRepos) return _injectedDebtRepos;
  if (typeof Repositories !== 'undefined') return Repositories;
  const mod = _debtGetRepoMod();
  return mod ? mod.Repositories : null;
}

function _debtUtils() {
  if (typeof Utils !== 'undefined') return Utils;
  return typeof require !== 'undefined' ? require('./Utils.js') : null;
}

function _setDebtRepositories(repos) {
  _injectedDebtRepos = repos;
}

function _verifyDebtSession(token) {
  const auth = _debtGetAuth();
  if (!auth || typeof auth.verify !== 'function') throw new Error('AUTH_UNAVAILABLE: Layanan login tidak tersedia.');
  return auth.verify(token);
}

function _withDebtLock(fn) {
  const lock = (typeof LockService !== 'undefined' && LockService.getScriptLock) ? LockService.getScriptLock() : null;
  if (lock) {
    if (!lock.tryLock(10000)) throw new Error('BUSY: Sistem sedang sibuk, coba lagi sebentar ya.');
    try { return fn(); } finally { lock.releaseLock(); }
  }
  return fn();
}

/** Finds what an earlier attempt of the same request saved (see Utils.Ids.requestId). */
function _findByRequest(repo, requestId) {
  if (!requestId) return null;
  if (typeof repo.ensureColumns === 'function') repo.ensureColumns(['request_id']);
  return repo.listAll().find(r => String(r.request_id || '') === requestId) || null;
}

function _flushDebts() {
  if (typeof SpreadsheetApp !== 'undefined' && SpreadsheetApp.flush) SpreadsheetApp.flush();
}

function _stripRowMeta(row) {
  const clean = Object.assign({}, row);
  delete clean._rowNumber;
  return clean;
}

function _safeNonNegInt(val) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : 0;
}

function _normalizeDebtRow(row, paymentsByDebt = {}) {
  const principal = _safeNonNegInt(row.principal_amount);
  const paid = Math.min(principal, _safeNonNegInt(row.paid_amount));
  const remaining = Math.max(0, principal - paid);
  const status = String(row.status || '').trim() || (remaining === 0 ? 'settled' : paid > 0 ? 'partial' : 'open');
  const payments = (paymentsByDebt[row.debt_id] || [])
    .filter(p => String(p.status || 'confirmed') === 'confirmed')
    .map(p => ({
      payment_id: p.payment_id,
      debt_id: p.debt_id,
      date: String(p.date || ''),
      amount: _safeNonNegInt(p.amount),
      notes: String(p.notes || ''),
      status: 'confirmed',
      created_at: String(p.created_at || '')
    }))
    .sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : b.created_at.localeCompare(a.created_at)));

  return {
    debt_id: String(row.debt_id || ''),
    debt_type: row.debt_type === 'payable' ? 'payable' : 'receivable',
    counterparty: String(row.counterparty || ''),
    description: String(row.description || ''),
    principal_amount: principal,
    paid_amount: paid,
    remaining_amount: remaining,
    due_date: String(row.due_date || ''),
    status,
    notes: String(row.notes || ''),
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
    payments
  };
}

function _sortDebts(items) {
  const rank = (d) => (d.status === 'open' || d.status === 'partial' ? 0 : d.status === 'settled' ? 1 : 2);
  return [...items].sort((a, b) => {
    const r = rank(a) - rank(b);
    if (r !== 0) return r;
    if (rank(a) === 0) {
      if (a.due_date && b.due_date && a.due_date !== b.due_date) return a.due_date.localeCompare(b.due_date);
      if (a.due_date && !b.due_date) return -1;
      if (!a.due_date && b.due_date) return 1;
    }
    return String(b.updated_at || b.created_at).localeCompare(String(a.updated_at || a.created_at));
  });
}

function _buildDebtsView(repos, utils) {
  const rawDebts = repos && repos.Debts ? repos.Debts.listAll() : [];
  const rawPayments = repos && repos.DebtPayments ? repos.DebtPayments.listAll() : [];
  const today = utils && utils.Dates && utils.Dates.todayDate ? utils.Dates.todayDate() : new Date().toISOString().slice(0, 10);

  const paymentsByDebt = {};
  rawPayments.forEach(p => {
    const id = String(p.debt_id || '');
    if (!id) return;
    if (!paymentsByDebt[id]) paymentsByDebt[id] = [];
    paymentsByDebt[id].push(p);
  });

  const items = _sortDebts(rawDebts.map(r => _normalizeDebtRow(r, paymentsByDebt)));
  let totalReceivableOpen = 0;
  let totalPayableOpen = 0;
  let openReceivableCount = 0;
  let openPayableCount = 0;
  let overdueCount = 0;

  items.forEach(d => {
    if (d.status !== 'open' && d.status !== 'partial') return;
    if (d.debt_type === 'receivable') {
      totalReceivableOpen += d.remaining_amount;
      openReceivableCount++;
    } else {
      totalPayableOpen += d.remaining_amount;
      openPayableCount++;
    }
    if (d.due_date && d.due_date < today) overdueCount++;
  });

  return {
    items,
    summary: {
      total_receivable_open: totalReceivableOpen,
      total_payable_open: totalPayableOpen,
      net_position: totalReceivableOpen - totalPayableOpen,
      open_receivable_count: openReceivableCount,
      open_payable_count: openPayableCount,
      overdue_count: overdueCount
    }
  };
}

function _createDebtCore(repos, utils, input, actor = { type: 'owner', id: 'web_dashboard' }) {
  if (!repos || !repos.Debts) throw new Error('Debts repository unavailable');
  const data = input || {};
  const debtType = String(data.debt_type || '').trim().toLowerCase();
  if (VALID_DEBT_TYPES.indexOf(debtType) === -1) {
    throw new Error('VALIDATION_FAILED: Pilih jenis utang atau piutang.');
  }

  const counterparty = String(data.counterparty || '').trim();
  if (!counterparty) {
    throw new Error('VALIDATION_FAILED: Nama pihak wajib diisi.');
  }
  if (counterparty.length > 80) {
    throw new Error('VALIDATION_FAILED: Nama pihak maksimal 80 karakter.');
  }

  let principalAmount;
  try {
    principalAmount = utils.Money.toIntegerIdr(data.principal_amount);
  } catch (err) {
    throw new Error('VALIDATION_FAILED: Nominal harus bilangan bulat rupiah lebih dari 0.');
  }

  const fallbackDesc = debtType === 'receivable' ? `Piutang ${counterparty}` : `Utang ke ${counterparty}`;
  const description = String(data.description || '').trim() || fallbackDesc;
  if (description.length > 160) {
    throw new Error('VALIDATION_FAILED: Keterangan maksimal 160 karakter.');
  }

  const dueDate = String(data.due_date || '').trim();
  if (dueDate && !utils.Dates.isValidDateString(dueDate)) {
    throw new Error('VALIDATION_FAILED: Format tanggal jatuh tempo harus YYYY-MM-DD.');
  }

  const notes = String(data.notes || '').trim().slice(0, 300);
  const requestId = utils.Ids.requestId(data.request_id);
  const now = new Date().toISOString();
  const debt = {
    debt_id: utils.Ids.debtId(),
    debt_type: debtType,
    counterparty,
    description,
    principal_amount: principalAmount,
    paid_amount: 0,
    remaining_amount: principalAmount,
    due_date: dueDate,
    status: 'open',
    notes,
    created_at: now,
    updated_at: now,
    request_id: requestId
  };

  return _withDebtLock(() => {
    const saved = _findByRequest(repos.Debts, requestId);
    if (saved) {
      const paid = repos.DebtPayments ? repos.DebtPayments.listByDebtId(saved.debt_id) : [];
      return _normalizeDebtRow(saved, { [saved.debt_id]: paid });
    }
    repos.Debts.insert(debt);
    _flushDebts();
    if (repos.AuditLogs) {
      repos.AuditLogs.log('debt', debt.debt_id, 'created', actor.type, actor.id, null, debt);
    }
    return _normalizeDebtRow(debt, {});
  });
}

/**
 * The payment row was already written by an earlier attempt. If that attempt died before
 * updating the debt, bring the debt in line with its payments; never add a second payment.
 */
function _resumeDebtPayment(repos, debt, payment) {
  const id = payment.debt_id;
  const row = id === debt.debt_id ? debt : repos.Debts.findById(id);
  const payments = repos.DebtPayments.listByDebtId(id);
  const principal = _safeNonNegInt(row.principal_amount);
  const paid = Math.min(principal, payments
    .filter(p => String(p.status || 'confirmed') === 'confirmed')
    .reduce((s, p) => s + _safeNonNegInt(p.amount), 0));
  const behind = row.status !== 'cancelled' && _safeNonNegInt(row.paid_amount) < paid;
  const current = !behind ? row : repos.Debts.update(id, {
    paid_amount: paid,
    remaining_amount: principal - paid,
    status: paid === principal ? 'settled' : 'partial',
    updated_at: new Date().toISOString()
  });
  if (behind && repos.AuditLogs) {
    repos.AuditLogs.log('debt', id, 'payment_recorded', 'system', 'retry', _stripRowMeta(row), { debt: current, payment: _stripRowMeta(payment) });
  }
  return { debt: _normalizeDebtRow(current, { [id]: payments }), payment: _stripRowMeta(payment) };
}

function _recordDebtPaymentCore(repos, utils, input, actor = { type: 'owner', id: 'web_dashboard' }) {
  if (!repos || !repos.Debts || !repos.DebtPayments) throw new Error('Debts repository unavailable');
  const data = input || {};
  const debtId = String(data.debt_id || '').trim();
  if (!debtId) throw new Error('VALIDATION_FAILED: Catatan utang/piutang belum dipilih.');

  let amount;
  try {
    amount = utils.Money.toIntegerIdr(data.amount);
  } catch (err) {
    throw new Error('VALIDATION_FAILED: Nominal pembayaran harus bilangan bulat rupiah lebih dari 0.');
  }

  const date = String(data.date || '').trim() || utils.Dates.todayDate();
  if (!utils.Dates.isValidDateString(date)) {
    throw new Error('VALIDATION_FAILED: Format tanggal pembayaran harus YYYY-MM-DD.');
  }

  const notes = String(data.notes || '').trim().slice(0, 300);
  const requestId = utils.Ids.requestId(data.request_id);

  return _withDebtLock(() => {
    const existing = repos.Debts.findById(debtId);
    if (!existing) throw new Error('NOT_FOUND: Catatan utang/piutang tidak ditemukan.');
    const saved = _findByRequest(repos.DebtPayments, requestId);
    if (saved) return _resumeDebtPayment(repos, existing, saved);
    if (existing.status === 'settled') {
      throw new Error('VALIDATION_FAILED: Catatan ini sudah lunas.');
    }
    if (existing.status === 'cancelled') {
      throw new Error('VALIDATION_FAILED: Catatan yang sudah dibatalkan tidak bisa dibayar.');
    }

    const principal = _safeNonNegInt(existing.principal_amount);
    const prevPaid = _safeNonNegInt(existing.paid_amount);
    const prevRemaining = Math.max(0, principal - prevPaid);
    if (amount > prevRemaining) {
      throw new Error(`VALIDATION_FAILED: Nominal bayar (${utils.Money.formatIdr(amount)}) melebihi sisa tagihan (${utils.Money.formatIdr(prevRemaining)}).`);
    }

    const nextPaid = prevPaid + amount;
    const nextRemaining = Math.max(0, principal - nextPaid);
    const nextStatus = nextRemaining === 0 ? 'settled' : 'partial';
    const now = new Date().toISOString();

    const payment = {
      payment_id: utils.Ids.debtPaymentId(),
      debt_id: debtId,
      date,
      amount,
      notes,
      status: 'confirmed',
      created_at: now,
      request_id: requestId
    };
    repos.DebtPayments.insert(payment);
    _flushDebts();

    const before = _stripRowMeta(existing);
    const updated = repos.Debts.update(debtId, {
      paid_amount: nextPaid,
      remaining_amount: nextRemaining,
      status: nextStatus,
      updated_at: now
    });

    if (repos.AuditLogs) {
      repos.AuditLogs.log('debt', debtId, 'payment_recorded', actor.type, actor.id, before, { debt: updated, payment });
    }

    const payments = repos.DebtPayments.listByDebtId(debtId);
    return {
      debt: _normalizeDebtRow(updated, { [debtId]: payments }),
      payment
    };
  });
}

function _cancelDebtCore(repos, debtId, reason = '', actor = { type: 'owner', id: 'web_dashboard' }) {
  if (!repos || !repos.Debts) throw new Error('Debts repository unavailable');
  const id = String(debtId || '').trim();
  if (!id) throw new Error('VALIDATION_FAILED: ID catatan wajib diisi.');

  return _withDebtLock(() => {
    const existing = repos.Debts.findById(id);
    if (!existing) throw new Error('NOT_FOUND: Catatan utang/piutang tidak ditemukan.');
    if (existing.status === 'cancelled') {
      throw new Error('VALIDATION_FAILED: Catatan ini sudah dibatalkan.');
    }
    if (existing.status === 'settled') {
      throw new Error('VALIDATION_FAILED: Catatan yang sudah lunas tidak bisa dibatalkan.');
    }

    const before = _stripRowMeta(existing);
    const reasonText = String(reason || '').trim();
    const nextNotes = reasonText
      ? (existing.notes ? `${existing.notes} | Batal: ${reasonText}` : `Batal: ${reasonText}`).slice(0, 300)
      : String(existing.notes || '');
    const updated = repos.Debts.update(id, {
      status: 'cancelled',
      notes: nextNotes,
      updated_at: new Date().toISOString()
    });

    if (repos.AuditLogs) {
      repos.AuditLogs.log('debt', id, 'cancelled', actor.type, actor.id, before, updated);
    }

    const payments = repos.DebtPayments ? repos.DebtPayments.listByDebtId(id) : [];
    return _normalizeDebtRow(updated, { [id]: payments });
  });
}

function listDebts(token) {
  _verifyDebtSession(token);
  return _buildDebtsView(_debtRepos(), _debtUtils());
}

function createDebt(token, input) {
  _verifyDebtSession(token);
  return _createDebtCore(_debtRepos(), _debtUtils(), input, { type: 'owner', id: 'web_dashboard' });
}

function recordDebtPayment(token, input) {
  _verifyDebtSession(token);
  return _recordDebtPaymentCore(_debtRepos(), _debtUtils(), input, { type: 'owner', id: 'web_dashboard' });
}

function cancelDebt(token, debtId, reason = '') {
  _verifyDebtSession(token);
  return _cancelDebtCore(_debtRepos(), debtId, reason, { type: 'owner', id: 'web_dashboard' });
}

const DebtService = {
  setRepositories: _setDebtRepositories,
  listDebts,
  createDebt,
  recordDebtPayment,
  cancelDebt,
  _buildDebtsView,
  _createDebtCore,
  _recordDebtPaymentCore,
  _cancelDebtCore
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = DebtService;
}
