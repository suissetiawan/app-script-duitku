/**
 * Numi - Coffee Tracker
 *
 * A read-only view over `Transactions`: no new sheet, no new columns, and nothing
 * here writes or changes a financial total. A coffee purchase is an ordinary
 * confirmed expense that also *looks like* coffee (see isCoffeeTransaction), so it
 * still counts once in Pengeluaran, in its category and in its budget.
 *
 * Money is integer rupiah. Reversed, unconfirmed, income and transfer rows are
 * excluded by FinancialCalculator.filterActiveTransactions plus the type check, so
 * a credit-card repayment (a transfer) can never be counted as coffee.
 */

// Words that mark a coffee purchase. Matched on whole words, case-insensitive.
const COFFEE_PATTERN = /\b(?:kopi|kopsus|ngopi|coffee|latte|cappuccino|capuccino|cappucino|americano|espresso|macchiato|flat white|starbucks|janji jiwa)\b/i;
// "matcha latte" and friends are not coffee.
const COFFEE_NOT_COFFEE = /\b(?:matcha|taro|chai|tea|teh)\s+latte\b/gi;
const COFFEE_RECENT_LIMIT = 5;
const COFFEE_PLACES_LIMIT = 5;
// Settings sheet key for the owner's daily coffee budget (integer rupiah, 0 = off).
const COFFEE_BUDGET_KEY = 'coffee_daily_budget';
const COFFEE_BUDGET_MAX = 10000000;

// Apps Script top-level `const`s are not on globalThis, so each dependency is
// resolved with `typeof` first and only falls back to require() under Node tests.
function _coffeeDeps() {
  return {
    repos: (typeof Repositories !== 'undefined') ? Repositories : require('./Repositories.js').Repositories,
    calc: (typeof FinancialCalculator !== 'undefined') ? FinancialCalculator : require('./FinancialCalculator.js'),
    utils: (typeof Utils !== 'undefined') ? Utils : require('./Utils.js'),
    reports: (typeof ReportService !== 'undefined') ? ReportService : require('./ReportService.js').ReportService,
    formatMonth: (typeof formatReportMonth !== 'undefined') ? formatReportMonth : require('./ReportService.js').formatReportMonth,
    verify: (token) => {
      const auth = (typeof DashboardAuth !== 'undefined') ? DashboardAuth : require('./DashboardAuth.js').DashboardAuth;
      return auth.verify(token);
    }
  };
}

function _coffeeInt(v) {
  const n = Number(v);
  return Number.isInteger(n) ? n : 0;
}

/** Daily coffee budget from Settings; anything invalid reads as 0 (no budget). */
function _coffeeBudget(repos) {
  const map = repos && repos.Settings && typeof repos.Settings.getMap === 'function' ? repos.Settings.getMap() : {};
  const raw = String(map[COFFEE_BUDGET_KEY] || '').trim();
  const n = /^\d+$/.test(raw) ? Number(raw) : 0;
  return n > 0 && n <= COFFEE_BUDGET_MAX ? n : 0;
}

/** True when free text (description, merchant, category name) names coffee. */
function _coffeeLooksLikeCoffee(text) {
  const s = String(text || '').replace(COFFEE_NOT_COFFEE, ' ');
  return COFFEE_PATTERN.test(s);
}

const CoffeeService = {
  /** Overridable in tests. */
  deps: null,

  _d() {
    return CoffeeService.deps || _coffeeDeps();
  },

  /**
   * A coffee transaction is a confirmed expense with a positive integer amount whose
   * description, merchant or category name mentions coffee. Category *keywords* are
   * deliberately ignored: "Food & Beverage" lists "kopi" and would match all of it.
   */
  isCoffeeTransaction(t, catById = {}) {
    if (!t || t.status !== 'confirmed' || t.type !== 'expense') return false;
    if (!Number.isInteger(t.amount) || t.amount <= 0) return false;
    const cat = catById[t.category_id];
    return _coffeeLooksLikeCoffee(t.description)
      || _coffeeLooksLikeCoffee(t.merchant_name)
      || _coffeeLooksLikeCoffee(cat && cat.category_name);
  },

  /** Rows → totals for one window. Pure; `rows` may include non-coffee rows. */
  summarize(rows, catById = {}) {
    const coffee = (rows || []).filter(t => CoffeeService.isCoffeeTransaction(t, catById));
    let total = 0;
    const days = {};
    const places = {};
    const menus = {};
    let biggest = null;
    coffee.forEach(t => {
      total += t.amount;
      days[t.date] = (days[t.date] || 0) + t.amount;
      const place = String(t.merchant_name || '').trim();
      if (place) {
        const key = place.toLowerCase();
        const p = places[key] || (places[key] = { name: place.slice(0, 40), count: 0, amount: 0 });
        p.count += 1;
        p.amount += t.amount;
      }
      // A "menu" is what the owner typed as the description, grouped ignoring case and spacing.
      const menu = String(t.description || '').trim();
      if (menu) {
        const key = menu.toLowerCase().replace(/\s+/g, ' ');
        const m = menus[key] || (menus[key] = { name: menu.slice(0, 40), count: 0, amount: 0 });
        m.count += 1;
        m.amount += t.amount;
      }
      if (!biggest || t.amount > biggest.amount) biggest = t;
    });
    return {
      coffee, total, count: coffee.length, days, biggest,
      places: Object.keys(places).map(k => places[k]),
      menus: Object.keys(menus).map(k => menus[k])
    };
  },

  /**
   * Coffee stats for one period (same window and month-to-date comparison as the
   * monthly report). Callers must authorize first.
   * `pre` = { repos, transactions (all dates), categories, today, periodConfig } lets
   * getOverview reuse rows it already read.
   */
  stats(month, pre = {}) {
    const d = CoffeeService._d();
    const repos = pre.repos || d.repos;
    const w = d.reports.periodWindow(month, pre);
    const catById = d.reports._categoryMap(pre.categories);
    // One read covers the previous window and the current one.
    const rows = pre.transactions || repos.Transactions.list({ from_date: w.prevRange.from, to_date: w.to });
    const curRows = rows.filter(t => t.date >= w.range.from && t.date <= w.to);
    const prevRows = rows.filter(t => t.date >= w.prevRange.from && t.date <= w.prevTo);

    const cur = CoffeeService.summarize(curRows, catById);
    const prev = CoffeeService.summarize(prevRows, catById);
    const totalExpense = d.calc.calculateSummary(curRows).total_expense;

    const countByDay = {};
    cur.coffee.forEach(t => { countByDay[t.date] = (countByDay[t.date] || 0) + 1; });
    const daily = [];
    for (let date = w.range.from; date <= w.to; date = d.utils.Periods.shiftDate(date, 1)) {
      daily.push({ date, amount: cur.days[date] || 0, count: countByDay[date] || 0 });
    }
    const dailyBudget = _coffeeBudget(repos);
    // "Today" only exists for the running period; w.to is today there.
    const today = w.isCurrent ? { date: w.to, total: cur.days[w.to] || 0, count: countByDay[w.to] || 0 } : null;

    // Favorite = the most repeated menu, else the most visited place. One-off entries are not a favorite.
    const rank = (a, b) => b.count - a.count || b.amount - a.amount || a.name.localeCompare(b.name);
    const topMenu = cur.menus.filter(m => m.count >= 2).sort(rank)[0];
    const topPlace = cur.places.filter(p => p.count >= 2).sort(rank)[0];
    const favorite = topMenu ? { kind: 'menu', name: topMenu.name, count: topMenu.count }
      : topPlace ? { kind: 'place', name: topPlace.name, count: topPlace.count } : null;

    const newestFirst = [...cur.coffee].sort((a, b) =>
      (b.date > a.date ? 1 : b.date < a.date ? -1 : String(b.created_at || '').localeCompare(String(a.created_at || ''))));
    const brief = (t) => ({
      transaction_id: t.transaction_id,
      date: t.date,
      amount: _coffeeInt(t.amount),
      description: String(t.description || '').slice(0, 60),
      merchant_name: String(t.merchant_name || '').slice(0, 40),
      category_name: d.reports._catName(catById, t.category_id)
    });

    return {
      month,
      month_label: d.formatMonth(month),
      period_mode: w.cfg.mode,
      payday_day: w.cfg.payday_day,
      period_from: w.range.from,
      period_to: w.range.to,
      counted_to: w.to,
      is_month_to_date: w.isCurrent,
      days_counted: w.daysCounted,
      days_in_month: w.totalDays,
      total: cur.total,
      count: cur.count,
      average: cur.count > 0 ? Math.round(cur.total / cur.count) : 0,
      coffee_days: Object.keys(cur.days).length,
      daily_average: w.daysCounted > 0 ? Math.round(cur.total / w.daysCounted) : 0,
      share_pct: totalExpense > 0 ? Math.round((cur.total / totalExpense) * 100) : 0,
      daily_budget: dailyBudget,
      today,
      over_budget_days: dailyBudget > 0 ? daily.filter(x => x.amount > dailyBudget).length : 0,
      previous: {
        month: w.prevMonth,
        total: prev.total,
        count: prev.count,
        change_pct: prev.total > 0 ? Math.round(((cur.total - prev.total) / prev.total) * 100) : null
      },
      biggest: cur.biggest ? brief(cur.biggest) : null,
      favorite,
      places: cur.places
        .sort((a, b) => b.count - a.count || b.amount - a.amount || a.name.localeCompare(b.name))
        .slice(0, COFFEE_PLACES_LIMIT),
      daily,
      recent: newestFirst.slice(0, COFFEE_RECENT_LIMIT).map(brief)
    };
  },

  /** Slack text for `/numi kopi`. */
  text(month) {
    const d = CoffeeService._d();
    const money = (n) => d.utils.Money.formatIdr(n);
    const s = CoffeeService.stats(month);
    const isPayday = s.period_mode === 'payday' && s.payday_day > 1;
    const suffix = isPayday
      ? `(${d.utils.Periods.formatShortRange(s.period_from, s.is_month_to_date ? s.counted_to : s.period_to)}) · hari ke-${s.days_counted}/${s.days_in_month}`
      : (s.is_month_to_date ? `— sampai tanggal ${s.days_counted}` : '');
    const lines = [`📊 *Kopi — ${s.month_label}* ${suffix}`.trim()];
    if (!s.count) {
      lines.push('Belum ada pengeluaran kopi di periode ini 🌱');
      return lines.join('\n');
    }
    const pct = s.previous.change_pct;
    const delta = pct === null ? '' : pct > 0 ? ` (▲${pct}%)` : pct < 0 ? ` (▼${Math.abs(pct)}%)` : ' (=)';
    lines.push(`Total: *${money(s.total)}*${delta} · ${s.count} transaksi`);
    lines.push(`Rata-rata ${money(s.average)}/transaksi · ngopi ${s.coffee_days} hari · ${s.share_pct}% dari pengeluaran`);
    if (s.today) {
      const budget = s.daily_budget > 0 ? ` dari budget ${money(s.daily_budget)}${s.today.total > s.daily_budget ? ' 👀' : ''}` : '';
      lines.push(`Hari ini: ${money(s.today.total)}${budget} · ${s.today.count}x`);
    }
    if (s.daily_budget > 0 && s.over_budget_days > 0) {
      lines.push(`Lewat budget harian: ${s.over_budget_days} hari`);
    }
    if (pct !== null) {
      lines.push(`_▲▼ dibanding ${s.is_month_to_date ? 'periode yang sama ' : ''}${isPayday ? 'periode lalu' : 'bulan lalu'}_`);
    }
    if (s.places.length) {
      lines.push('', '*Tempat favorit*');
      s.places.forEach(p => lines.push(`• ${p.name} — ${p.count}x · ${money(p.amount)}`));
    }
    if (s.biggest) {
      const b = s.biggest;
      lines.push('', `Terbesar: ${b.date.slice(8)}/${b.date.slice(5, 7)} ${b.description || b.merchant_name || b.category_name} — ${money(b.amount)}`);
    }
    return lines.join('\n');
  }
};

/**
 * Dashboard RPC: coffee stats for a period. `filters.month` = 'YYYY-MM' (never a
 * future period); defaults to the running one.
 */
/**
 * Saves the daily coffee budget. It only drives the Coffee Corner tracker: it is not a
 * category budget and never changes any financial total.
 */
CoffeeService.saveSettings = function (input) {
  const d = CoffeeService._d();
  const raw = input && typeof input === 'object' ? input.daily_budget : undefined;
  // Strings must be plain digits: "30.000" would otherwise parse as 30.
  const n = typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : raw;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > COFFEE_BUDGET_MAX) {
    throw new Error('INVALID_SETTINGS: Budget kopi harus angka rupiah bulat 0 sampai 10.000.000.');
  }
  if (!d.repos.Settings || typeof d.repos.Settings.setValues !== 'function') {
    throw new Error('INVALID_SETTINGS: Sheet Settings tidak tersedia.');
  }
  const write = () => {
    const before = _coffeeBudget(d.repos);
    d.repos.Settings.setValues({ [COFFEE_BUDGET_KEY]: String(n) }, { [COFFEE_BUDGET_KEY]: 'Budget kopi harian (rupiah, 0 = tanpa budget)' });
    if (d.repos.AuditLogs && d.repos.AuditLogs.log) {
      d.repos.AuditLogs.log('settings', 'coffee', 'update', 'owner', 'web_dashboard', { daily_budget: before }, { daily_budget: n }, '');
    }
    return { daily_budget: n };
  };
  if (typeof LockService === 'undefined') return write();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error('BUSY: Data sedang diubah, coba lagi.');
  try { return write(); } finally { lock.releaseLock(); }
};

function saveCoffeeSettings(token, input) {
  CoffeeService._d().verify(token);
  return CoffeeService.saveSettings(input);
}

function getCoffeeStats(token, filters = {}) {
  const d = CoffeeService._d();
  d.verify(token);
  const today = d.reports.today();
  const current = d.reports.currentPeriod(today);
  const requested = String((filters && filters.month) || '');
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) && requested <= current ? requested : current;
  return CoffeeService.stats(month);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { CoffeeService, getCoffeeStats, saveCoffeeSettings };
}
