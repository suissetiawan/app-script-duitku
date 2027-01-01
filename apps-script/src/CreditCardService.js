/**
 * Numi - Credit-card bills
 *
 * A read-only view over `Transactions` plus three optional columns on the card's row
 * in `Accounts` (`statement_day`, `due_day`, `opening_balance`). Nothing here writes a
 * transaction or changes an income/expense total: a card purchase stays an ordinary
 * expense (counted once, when you spend) and a repayment stays a transfer.
 *
 * Ledger per card, in integer rupiah (confirmed rows only, never after today):
 *   charge  = expense on the card, or a transfer *out of* the card (cash advance)
 *   credit  = transfer *into* the card (repayment), or income on the card (refund)
 *   balance(d) = opening_balance + charges(<= d) - credits(<= d)
 *
 * Billing cycle: the statement printed on day `statement_day` covers purchases up to
 * and including that date. With L = the latest statement date on or before today:
 *   statement  = max(0, balance(L))                 the printed bill
 *   remaining  = max(0, statement - credits after L)   what is still due on it
 *   running    = charges after L, less any overpayment/credit   goes into the next bill
 * so remaining + running = what you owe the card today (never negative).
 *
 * The due date is the first `due_day` after L (same month when due_day > statement_day,
 * otherwise next month). Days clamp to the month length (day 31 in February = the 28th).
 */

const CC_TYPE = 'credit_card';
const CC_DUE_SOON_DAYS = 3;
const CC_MAX_OPENING = 10000000000;

function _ccDeps() {
  return {
    repos: (typeof Repositories !== 'undefined') ? Repositories : require('./Repositories.js').Repositories,
    utils: (typeof Utils !== 'undefined') ? Utils : require('./Utils.js'),
    reports: (typeof ReportService !== 'undefined') ? ReportService : require('./ReportService.js').ReportService,
    verify: (token) => {
      const auth = (typeof DashboardAuth !== 'undefined') ? DashboardAuth : require('./DashboardAuth.js').DashboardAuth;
      return auth.verify(token);
    }
  };
}

/** A day of month 1..31 as an integer, or 0 when empty/invalid. */
function _ccDay(v) {
  const s = String(v === undefined || v === null ? '' : v).trim();
  if (!/^\d{1,2}$/.test(s)) return 0;
  const n = Number(s);
  return n >= 1 && n <= 31 ? n : 0;
}

/** A non-negative integer rupiah amount, or 0 when empty/invalid. */
function _ccMoney(v) {
  const s = String(v === undefined || v === null ? '' : v).trim();
  return /^\d{1,11}$/.test(s) ? Number(s) : 0;
}

function _ccDaysIn(year, month) { // month 1..12
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function _ccYmd(year, month, day) {
  const d = Math.min(day, _ccDaysIn(year, month));
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Month `delta` away from (year, month): returns { year, month }. */
function _ccShiftMonth(year, month, delta) {
  const idx = year * 12 + (month - 1) + delta;
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
}

function _ccParts(ymd) {
  const [y, m, d] = String(ymd).slice(0, 10).split('-').map(Number);
  return { year: y, month: m, day: d };
}

function _ccDiffDays(from, to) {
  const a = _ccParts(from);
  const b = _ccParts(to);
  return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86400000);
}

function _ccAddDays(ymd, days) {
  const p = _ccParts(ymd);
  const dt = new Date(Date.UTC(p.year, p.month - 1, p.day + days));
  return `${String(dt.getUTCFullYear()).padStart(4, '0')}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

/** Latest statement date on or before `today`. */
function _ccLastStatement(today, statementDay) {
  const t = _ccParts(today);
  const thisMonth = _ccYmd(t.year, t.month, statementDay);
  if (thisMonth <= today) return thisMonth;
  const p = _ccShiftMonth(t.year, t.month, -1);
  return _ccYmd(p.year, p.month, statementDay);
}

/** The statement date after `statement`. */
function _ccNextStatement(statement, statementDay) {
  const s = _ccParts(statement);
  const n = _ccShiftMonth(s.year, s.month, 1);
  return _ccYmd(n.year, n.month, statementDay);
}

/** Due date for the statement printed on `statement`. */
function _ccDueDate(statement, statementDay, dueDay) {
  const s = _ccParts(statement);
  const target = dueDay > statementDay ? { year: s.year, month: s.month } : _ccShiftMonth(s.year, s.month, 1);
  return _ccYmd(target.year, target.month, dueDay);
}

/** Splits one card's confirmed rows into dated charges and credits. */
function _ccEvents(cardId, txns, today) {
  const events = [];
  (txns || []).forEach(t => {
    if (!t || t.status !== 'confirmed') return;
    if (!Number.isInteger(t.amount) || t.amount <= 0) return;
    const date = String(t.date || '').slice(0, 10);
    if (!date || date > today) return;
    if (t.type === 'expense' && t.account_id === cardId) events.push({ date, charge: t.amount, credit: 0, purchase: t.transaction_id });
    else if (t.type === 'income' && t.account_id === cardId) events.push({ date, charge: 0, credit: t.amount });
    else if (t.type === 'transfer' && t.account_id === cardId && t.to_account_id !== cardId) events.push({ date, charge: t.amount, credit: 0 });
    else if (t.type === 'transfer' && t.to_account_id === cardId && t.account_id !== cardId) events.push({ date, charge: 0, credit: t.amount });
  });
  return events;
}

const CreditCardService = {
  /** Overridable in tests. */
  deps: null,

  _d() {
    return CreditCardService.deps || _ccDeps();
  },

  /**
   * The bill picture for one card. `account` carries the optional config columns;
   * a card without a statement day only reports what it owes in total.
   */
  computeCard(account, txns, today) {
    const statementDay = _ccDay(account.statement_day);
    const dueDay = statementDay ? _ccDay(account.due_day) : 0;
    const opening = _ccMoney(account.opening_balance);
    const events = _ccEvents(account.account_id, txns, today);
    const sum = (pick, from, to) => events.reduce((s, e) =>
      ((from === null || e.date > from) && e.date <= to ? s + pick(e) : s), 0);
    const charge = (e) => e.charge;
    const credit = (e) => e.credit;

    const base = {
      account_id: account.account_id,
      account_name: account.account_name,
      institution: String(account.institution || ''),
      configured: statementDay > 0,
      statement_day: statementDay,
      due_day: dueDay,
      opening_balance: opening
    };

    if (!statementDay) {
      const owed = Math.max(0, opening + sum(charge, null, today) - sum(credit, null, today));
      return Object.assign(base, {
        last_statement_date: null, next_statement_date: null, due_date: null, days_to_due: null,
        status: 'unconfigured',
        statement_amount: 0, paid_since_statement: 0, remaining_statement: 0, running_amount: owed, total_outstanding: owed,
        cycle_start_date: null, cycle_charges: 0, paid_early: 0, prior_credit: 0, overpaid_amount: 0
      });
    }

    const last = _ccLastStatement(today, statementDay);
    const next = _ccNextStatement(last, statementDay);
    const plans = account.installments ? JSON.parse(account.installments) : [];
    let installmentDue = 0;
    let deferred = 0;
    for (const plan of plans) {
      const purchase = events.find(e => e.purchase === plan.transaction_id);
      if (!purchase || purchase.charge <= plan.monthly * (plan.months - 1)) continue;
      const [year, month] = plan.first.split('-').map(Number);
      const first = _ccYmd(year, month, statementDay);
      if (purchase.date > first) continue;
      const principal = purchase.charge;
      purchase.charge = 0;
      for (let i = 0; i < plan.months; i++) {
        const target = _ccShiftMonth(year, month, i);
        const date = _ccYmd(target.year, target.month, statementDay);
        const amount = i === plan.months - 1 ? principal - plan.monthly * i : plan.monthly;
        if (date <= last) events.push({ date, charge: amount, credit: 0 });
        else if (date === next) installmentDue += amount;
        else deferred += amount;
      }
    }
    const check = account.statement_check ? JSON.parse(account.statement_check) : null;
    const anchor = check && check.date <= last ? check : null;
    const sameDayPaid = anchor?.includePayments
      ? events.reduce((total, event) => total + (event.date === anchor.date ? event.credit : 0), 0) : 0;
    const atAnchor = anchor?.date === last;
    const balanceAtLast = anchor
      ? anchor.amount - (atAnchor ? 0 : sameDayPaid) + sum(charge, anchor.date, last) - sum(credit, anchor.date, last)
      : opening + sum(charge, null, last) - sum(credit, null, last);
    const statement = Math.max(0, balanceAtLast);
    const creditBalance = Math.max(0, -balanceAtLast);
    const paidAfter = sum(credit, last, today) + (atAnchor ? sameDayPaid : 0);
    const chargedAfter = sum(charge, last, today);
    const remaining = Math.max(0, statement - paidAfter);
    const excess = Math.max(0, paidAfter - statement);
    const running = Math.max(0, chargedAfter + installmentDue - excess - creditBalance);
    const overpaid = Math.max(0, excess + creditBalance - chargedAfter - installmentDue);
    const cycleStart = today > last ? _ccAddDays(last, 1) : null;

    const dueDate = dueDay ? _ccDueDate(last, statementDay, dueDay) : null;
    const daysToDue = dueDate ? _ccDiffDays(today, dueDate) : null;
    let status = 'paid';
    if (remaining > 0) {
      if (dueDate && daysToDue < 0) status = 'overdue';
      else if (dueDate && daysToDue <= CC_DUE_SOON_DAYS) status = 'due_soon';
      else status = 'upcoming';
    }

    return Object.assign(base, {
      last_statement_date: last,
      next_statement_date: next,
      due_date: dueDate,
      days_to_due: daysToDue,
      status,
      statement_amount: statement,
      paid_since_statement: Math.min(paidAfter, statement),
      remaining_statement: remaining,
      running_amount: running,
      total_outstanding: remaining + running + Math.max(0, deferred - overpaid),
      installment_due: installmentDue,
      deferred_principal: deferred,
      cycle_start_date: cycleStart,
      cycle_charges: chargedAfter,
      paid_early: excess,
      prior_credit: creditBalance,
      overpaid_amount: overpaid
    });
  },

  /**
   * Every active credit-card account, most urgent first.
   * `pre` = { transactions (all dates), accounts (active), today } skips reading them again.
   */
  stats(pre = {}) {
    const d = CreditCardService._d();
    const today = pre.today || d.reports.today();
    const cards = (pre.accounts || d.repos.Accounts.listActive()).filter(a => a.account_type === CC_TYPE);
    if (!cards.length) return { today, has_cards: false, cards: [], totals: { remaining_statement: 0, running_amount: 0, total_outstanding: 0 } };

    const ids = {};
    cards.forEach(c => { ids[c.account_id] = true; });
    const rows = (pre.transactions || d.repos.Transactions.list({ to_date: today }))
      .filter(t => t.date <= today && (ids[t.account_id] || ids[t.to_account_id]));

    const urgency = { overdue: 0, due_soon: 1, upcoming: 2, paid: 3, unconfigured: 4 };
    const bills = cards.map(c => CreditCardService.computeCard(c, rows, today)).sort((a, b) => {
      if (urgency[a.status] !== urgency[b.status]) return urgency[a.status] - urgency[b.status];
      const ad = a.due_date || '9999-12-31';
      const bd = b.due_date || '9999-12-31';
      return ad < bd ? -1 : ad > bd ? 1 : String(a.account_name).localeCompare(String(b.account_name));
    });
    const total = (k) => bills.reduce((s, b) => s + b[k], 0);
    return {
      today,
      has_cards: true,
      cards: bills,
      totals: {
        remaining_statement: total('remaining_statement'),
        running_amount: total('running_amount'),
        total_outstanding: total('total_outstanding')
      }
    };
  },

  /** Slack text for `/numi tagihan`. */
  text() {
    const d = CreditCardService._d();
    const money = (n) => d.utils.Money.formatIdr(n);
    const short = (ymd) => d.utils.Periods.formatShortDate(ymd);
    const s = CreditCardService.stats();
    if (!s.has_cards) {
      return 'Belum ada kartu kredit di Numi. Tambahkan akun berjenis *Kartu kredit* di dashboard (Pengaturan › Rekening) ya 💳';
    }
    const lines = ['💳 *Tagihan kartu kredit*'];
    s.cards.forEach(c => {
      lines.push('');
      if (!c.configured) {
        lines.push(`*${c.account_name}* — belum ada tanggal cetak tagihan`);
        lines.push(`• Utang kartu saat ini: ${money(c.total_outstanding)}`);
        lines.push('_Atur tanggal cetak di dashboard (Pengaturan › Rekening) supaya tagihannya bisa dihitung._');
        return;
      }
      const due = c.due_date
        ? ` · jatuh tempo ${short(c.due_date)}${c.days_to_due < 0 ? ` (lewat ${-c.days_to_due} hari 😬)` : c.days_to_due === 0 ? ' (hari ini!)' : ` (${c.days_to_due} hari lagi)`}`
        : '';
      lines.push(`*${c.account_name}* — cetak tgl ${c.statement_day}${due}`);
      if (c.statement_amount > 0) {
        lines.push(c.remaining_statement > 0
          ? `• Tagihan ${short(c.last_statement_date)}: ${money(c.statement_amount)}, sisa *${money(c.remaining_statement)}*${c.paid_since_statement > 0 ? ` (sudah dibayar ${money(c.paid_since_statement)})` : ''}`
          : `• Tagihan ${short(c.last_statement_date)}: ${money(c.statement_amount)} sudah lunas ✨`);
      } else {
        lines.push(`• Tidak ada tagihan di cetakan ${short(c.last_statement_date)} 🌱`);
      }
      lines.push(`• Est. tagihan ${short(c.next_statement_date)}: *${money(c.running_amount)}*`);
      if (c.cycle_charges > 0 || c.paid_early > 0 || c.prior_credit > 0) {
        const range = c.cycle_start_date ? `${short(c.cycle_start_date)}–${short(s.today)}` : short(s.today);
        const parts = [`belanja ${money(c.cycle_charges)}`];
        if (c.prior_credit > 0) parts.push(`saldo lebih lalu −${money(c.prior_credit)}`);
        if (c.paid_early > 0) parts.push(`dibayar duluan −${money(c.paid_early)}`);
        if (c.overpaid_amount > 0) parts.push(`lebih bayar ${money(c.overpaid_amount)}`);
        lines.push(`  _(${range}: ${parts.join(' · ')})_`);
      }
      lines.push(`• Total utang kartu: *${money(c.total_outstanding)}*`);
    });
    if (s.cards.length > 1) {
      lines.push('', `Total semua kartu: *${money(s.totals.total_outstanding)}*`);
    }
    lines.push('', '_Pelunasan dicatat sebagai transfer ke akun kartu, jadi tidak dihitung sebagai pengeluaran dua kali._');
    return lines.join('\n');
  }
};

/** Dashboard RPC: bills for every active credit card. */
function getCreditCardBills(token) {
  CreditCardService._d().verify(token);
  return CreditCardService.stats();
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { CreditCardService, getCreditCardBills, CC_TYPE, CC_MAX_OPENING };
}
