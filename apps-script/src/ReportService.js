/**
 * Numi - Period reports (today / week / month) and the AI monthly review
 *
 * Every number is computed here with FinancialCalculator (same rules as the dashboard
 * and the chat bot). Gemini only writes commentary over a small set of aggregated
 * facts; it never computes totals, budgets or balances (AGENTS.md §6).
 *
 * Sent to Gemini: month totals, per-category totals (this and previous month),
 * budgets, days over a daily limit. Never sent: transaction descriptions, account
 * names or numbers, merchants, receipt contents.
 */

const REPORT_MONTH_NAMES = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

function _reportDeps() {
  const pick = (name, file, key) => {
    if (typeof globalThis !== 'undefined' && typeof globalThis[name] !== 'undefined') return globalThis[name];
    const mod = require(file);
    return key ? mod[key] : mod;
  };
  return {
    repos: (typeof Repositories !== 'undefined') ? Repositories : pick('Repositories', './Repositories.js', 'Repositories'),
    calc: (typeof FinancialCalculator !== 'undefined') ? FinancialCalculator : pick('FinancialCalculator', './FinancialCalculator.js'),
    utils: (typeof Utils !== 'undefined') ? Utils : pick('Utils', './Utils.js'),
    gemini: () => {
      const G = (typeof GeminiClient !== 'undefined') ? GeminiClient : require('./GeminiClient.js');
      return new G();
    },
    today: null
  };
}

const _rptInt = (v) => {
  const n = Number(v);
  return Number.isInteger(n) ? n : 0;
};

/** "2026-11" → "November 2026" */
function formatReportMonth(month) {
  const [y, m] = String(month).split('-').map(Number);
  return `${REPORT_MONTH_NAMES[m - 1]} ${y}`;
}

/** "2026-11" ± n months → "YYYY-MM" */
function shiftMonth(month, n) {
  const [y, m] = String(month).split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

function daysInMonth(month) {
  const [y, m] = String(month).split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Monday of the week containing `ymd` (weeks start on Monday). */
function startOfWeek(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const offset = (dt.getUTCDay() + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - offset);
  return dt.toISOString().slice(0, 10);
}

/** Removes Slack mentions/broadcasts and control characters from AI text. */
function _sanitizeAiText(value, maxLen) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/<[!@#][^>]*>/g, '')
    .replace(/@(channel|here|everyone)\b/gi, '$1')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

const ReportService = {
  /** Overridable in tests. */
  deps: null,

  _d() {
    return ReportService.deps || _reportDeps();
  },

  today() {
    const d = ReportService._d();
    return d.today ? d.today() : d.utils.Dates.todayDate();
  },

  periodConfig() {
    const d = ReportService._d();
    return d.utils.Periods.readConfig(d.repos);
  },

  currentPeriod(todayYmd) {
    const d = ReportService._d();
    const ymd = todayYmd || ReportService.today();
    return d.utils.Periods.periodForDate(ymd, ReportService.periodConfig());
  },

  periodRange(month) {
    const d = ReportService._d();
    return d.utils.Periods.getRange(month, ReportService.periodConfig());
  },

  _money(n) {
    return ReportService._d().utils.Money.formatIdr(n);
  },

  _categoryMap(categories) {
    const map = {};
    (categories || ReportService._d().repos.Categories.listAll()).forEach(c => { map[c.category_id] = c; });
    return map;
  },

  /** Expense per paying account, named and sorted, from a calculator summary. */
  _accountRows(s, accounts) {
    const { repos } = ReportService._d();
    const accById = {};
    (accounts || (repos.Accounts ? repos.Accounts.listAll() : [])).forEach(a => { accById[a.account_id] = a.account_name; });
    return Object.keys(s.expense_by_account || {})
      .map(id => ({
        account_id: id,
        account_name: accById[id] || (id === 'unknown' ? 'Tanpa rekening' : id),
        amount: s.expense_by_account[id],
        share_pct: s.total_expense > 0 ? Math.round((s.expense_by_account[id] / s.total_expense) * 100) : 0
      }))
      .sort((a, b) => b.amount - a.amount);
  },

  _catName(catById, id) {
    const c = catById[id];
    if (c) return c.category_name;
    return id === 'uncategorized' ? 'Tanpa kategori' : id;
  },

  _rows(from, to, pre) {
    if (pre && pre.transactions) return pre.transactions.filter(t => t.date >= from && t.date <= to);
    return ReportService._d().repos.Transactions.list({ from_date: from, to_date: to });
  },

  // ── Today (dashboard card and /numi hari) ───────────────────────────────

  /**
   * Spending for one day with per-category daily limits.
   * `pre` = { transactions, categories } lets callers reuse rows already read.
   */
  daySnapshot(date, pre = {}) {
    const { calc } = ReportService._d();
    const catById = ReportService._categoryMap(pre.categories);
    const s = calc.calculateSummary(ReportService._rows(date, date, pre));
    const ids = Object.keys(s.expense_by_category || {});
    // Show categories with a limit even when nothing was spent yet, so the card shows headroom.
    Object.keys(catById).forEach(id => {
      const c = catById[id];
      if (_rptInt(c.daily_limit) > 0 && c.category_type === 'expense' && String(c.is_active).toUpperCase() !== 'FALSE' && ids.indexOf(id) === -1) ids.push(id);
    });
    const categories = ids.map(id => {
      const amount = (s.expense_by_category || {})[id] || 0;
      const limit = catById[id] ? _rptInt(catById[id].daily_limit) : 0;
      return {
        category_id: id,
        category_name: ReportService._catName(catById, id),
        amount,
        daily_limit: limit,
        is_over_limit: limit > 0 && amount > limit
      };
    }).sort((a, b) => b.amount - a.amount || a.category_name.localeCompare(b.category_name));
    return {
      date,
      total_expense: s.total_expense,
      total_income: s.total_income,
      transaction_count: s.active_transaction_count,
      categories,
      accounts: ReportService._accountRows(s, pre.accounts)
    };
  },

  // ── Week (/numi minggu) ────────────────────────────────────────────────

  /** Totals and per-category spending for any date range (inclusive). */
  periodSummary(from, to) {
    const { calc } = ReportService._d();
    const catById = ReportService._categoryMap();
    const s = calc.calculateSummary(ReportService._rows(from, to));
    const categories = Object.keys(s.expense_by_category || {})
      .map(id => ({
        category_id: id,
        category_name: ReportService._catName(catById, id),
        amount: s.expense_by_category[id],
        share_pct: s.total_expense > 0 ? Math.round((s.expense_by_category[id] / s.total_expense) * 100) : 0
      }))
      .sort((a, b) => b.amount - a.amount);
    return { from, to, total_expense: s.total_expense, total_income: s.total_income, transaction_count: s.active_transaction_count, categories, accounts: ReportService._accountRows(s) };
  },

  formatPeriod(title, from, to) {
    const money = ReportService._money;
    const p = ReportService.periodSummary(from, to);
    const lines = [`📅 *${title}*`];
    if (!p.transaction_count) {
      lines.push('Belum ada transaksi yang tercatat.');
      return lines.join('\n');
    }
    lines.push(`Pengeluaran: *${money(p.total_expense)}* · Pemasukan: ${money(p.total_income)} · ${p.transaction_count} transaksi`);
    if (p.categories.length) {
      lines.push('');
      p.categories.forEach(c => lines.push(`• ${c.category_name} — ${money(c.amount)}`));
    }
    return lines.join('\n');
  },

  weekText(today) {
    const from = startOfWeek(today);
    return ReportService.formatPeriod(`Minggu ini — sejak Senin ${from.slice(8)}/${from.slice(5, 7)}`, from, today);
  },

  // ── Month ──────────────────────────────────────────────────────────────

  /**
   * Date window of a period and the comparable window of the previous one.
   * For the running period the window ends today (month-to-date) and the previous
   * window covers the same number of days, so comparisons are like with like.
   * `pre` = { today, periodConfig } skips reading them again.
   */
  periodWindow(month, pre = {}) {
    const { utils } = ReportService._d();
    const today = pre.today || ReportService.today();
    const cfg = pre.periodConfig || ReportService.periodConfig();
    const range = utils.Periods.getRange(month, cfg);
    const isCurrent = utils.Periods.periodForDate(today, cfg) === month;
    const totalDays = range.days;
    const daysCounted = isCurrent ? Math.max(1, utils.Periods.diffDaysInclusive(range.from, today)) : totalDays;
    const to = isCurrent ? today : range.to;
    const prevMonth = utils.Periods.shiftMonth(month, -1);
    const prevRange = utils.Periods.getRange(prevMonth, cfg);
    const prevDays = Math.min(daysCounted, prevRange.days);
    const prevTo = isCurrent ? utils.Periods.shiftDate(prevRange.from, prevDays - 1) : prevRange.to;
    return { month, cfg, range, isCurrent, totalDays, daysCounted, to, prevMonth, prevRange, prevTo };
  },

  /**
   * Deterministic facts for a month. For the current month the period runs up
   * to today (month-to-date) and the previous-month comparison uses the same
   * number of days, so "naik/turun" compares like with like.
   */
  monthlyFacts(month) {
    const { repos, calc, utils } = ReportService._d();
    const { cfg, range, isCurrent, totalDays, daysCounted, to, prevMonth, prevRange, prevTo } = ReportService.periodWindow(month);

    const catById = ReportService._categoryMap();
    const txns = repos.Transactions.list({ from_date: range.from, to_date: to });
    const cur = calc.calculateSummary(txns);
    const prev = calc.calculateSummary(repos.Transactions.list({ from_date: prevRange.from, to_date: prevTo }));

    const ids = Object.keys(Object.assign({}, cur.expense_by_category, prev.expense_by_category));
    const categories = ids.map(id => {
      const amount = (cur.expense_by_category || {})[id] || 0;
      const prevAmount = (prev.expense_by_category || {})[id] || 0;
      return {
        category_id: id,
        category_name: ReportService._catName(catById, id),
        amount,
        previous_amount: prevAmount,
        change_pct: prevAmount > 0 ? Math.round(((amount - prevAmount) / prevAmount) * 100) : null,
        share_pct: cur.total_expense > 0 ? Math.round((amount / cur.total_expense) * 100) : 0
      };
    }).sort((a, b) => b.amount - a.amount);

    const accounts = repos.Accounts ? repos.Accounts.listAll() : [];
    const budgetRows = repos.Budgets ? repos.Budgets.listByMonth(month) : [];
    const budgets = budgetRows
      .map(b => {
        const planned = _rptInt(b.planned_amount);
        const actual = (cur.expense_by_category || {})[b.category_id] || 0;
        return {
          category_id: b.category_id,
          category_name: ReportService._catName(catById, b.category_id),
          planned,
          actual,
          remaining: planned - actual,
          used_pct: planned > 0 ? Math.round((actual / planned) * 100) : 0,
          is_over: actual > planned
        };
      })
      .filter(b => b.planned > 0)
      .sort((a, b) => b.used_pct - a.used_pct);

    // Days where a category went over its daily limit.
    const daily = {};
    calc.filterActiveTransactions(txns).forEach(t => {
      if (t.type !== 'expense' || !t.category_id) return;
      const key = `${t.date}|${t.category_id}`;
      daily[key] = (daily[key] || 0) + _rptInt(t.amount);
    });
    const overLimitDays = {};
    Object.keys(daily).forEach(key => {
      const id = key.split('|')[1];
      const limit = catById[id] ? _rptInt(catById[id].daily_limit) : 0;
      if (limit > 0 && daily[key] > limit) overLimitDays[id] = (overLimitDays[id] || 0) + 1;
    });

    const topExpenses = calc.filterActiveTransactions(txns)
      .filter(t => t.type === 'expense')
      .sort((a, b) => _rptInt(b.amount) - _rptInt(a.amount))
      .slice(0, 3)
      .map(t => ({ date: t.date, amount: _rptInt(t.amount), description: String(t.description || '').slice(0, 60), category_name: ReportService._catName(catById, t.category_id) }));

    return {
      month,
      month_label: formatReportMonth(month),
      period_mode: cfg.mode,
      payday_day: cfg.payday_day,
      period_from: range.from,
      period_to: range.to,
      counted_to: to,
      is_month_to_date: isCurrent,
      days_counted: daysCounted,
      days_in_month: totalDays,
      total_income: cur.total_income,
      total_expense: cur.total_expense,
      net_cash_flow: cur.net_cash_flow,
      savings_rate_pct: Math.round(cur.savings_rate * 100),
      transaction_count: cur.active_transaction_count,
      daily_average_expense: daysCounted > 0 ? Math.round(cur.total_expense / daysCounted) : 0,
      previous: {
        month: prevMonth,
        total_income: prev.total_income,
        total_expense: prev.total_expense,
        expense_change_pct: prev.total_expense > 0 ? Math.round(((cur.total_expense - prev.total_expense) / prev.total_expense) * 100) : null
      },
      categories,
      accounts: ReportService._accountRows(cur, accounts),
      budgets,
      // Names accounts, so it must never reach _aiFacts.
      account_budgets: calc.accountBudgets({
        transactions: txns,
        categories: Object.keys(catById).map(id => catById[id]),
        accounts,
        budgets: budgetRows,
        elapsed_pct: isCurrent ? Math.round((daysCounted / totalDays) * 100) : 100
      }),
      over_limit_days: Object.keys(overLimitDays).map(id => ({ category_name: ReportService._catName(catById, id), days: overLimitDays[id] })),
      top_expenses: topExpenses
    };
  },

  /** Aggregates only: what the AI is allowed to see. */
  _aiFacts(f) {
    const isPayday = f.period_mode === 'payday' && f.payday_day > 1;
    return {
      bulan: isPayday ? `${f.month_label} (periode gajian ${f.period_from} s.d. ${f.period_to})` : f.month_label,
      sampai_hari_ke: f.is_month_to_date ? f.days_counted : null,
      jumlah_hari_bulan: f.days_in_month,
      pemasukan: f.total_income,
      pengeluaran: f.total_expense,
      selisih: f.net_cash_flow,
      tingkat_tabungan_persen: f.savings_rate_pct,
      rata_rata_pengeluaran_harian: f.daily_average_expense,
      pengeluaran_periode_sama_bulan_lalu: f.previous.total_expense,
      perubahan_pengeluaran_persen: f.previous.expense_change_pct,
      kategori: f.categories.slice(0, 12).map(c => ({
        nama: c.category_name, jumlah: c.amount, bulan_lalu: c.previous_amount, perubahan_persen: c.change_pct, porsi_persen: c.share_pct
      })),
      anggaran: f.budgets.map(b => ({ kategori: b.category_name, rencana: b.planned, terpakai: b.actual, sisa: b.remaining, terpakai_persen: b.used_pct })),
      hari_lewat_batas_harian: f.over_limit_days.map(o => ({ kategori: o.category_name, hari: o.days }))
    };
  },

  /** "2026-11:mtd" while the month/period is running, "2026-11:full" once it is over. */
  reviewId(month) {
    const { utils } = ReportService._d();
    const cfg = ReportService.periodConfig();
    const scope = ReportService.currentPeriod() === month ? 'mtd' : 'full';
    return utils.Periods.isCustomPayday(cfg) ? `${month}:p${cfg.payday_day}:${scope}` : `${month}:${scope}`;
  },

  _reviewStore() {
    const { repos } = ReportService._d();
    return repos && repos.AiReviews ? repos.AiReviews : null;
  },

  /** Saved review for the month, or null. Never calls Gemini. */
  savedReview(month) {
    const store = ReportService._reviewStore();
    if (!store) return null;
    try {
      const r = store.get(ReportService.reviewId(month));
      return r && (r.summary || r.suggestions.length)
        ? Object.assign({}, r, { is_month_to_date: r.scope === 'mtd', reused: true })
        : null;
    } catch (e) {
      console.error(`Saved review unavailable: ${e && e.message}`); // e.g. AiReviews tab not created yet
      return null;
    }
  },

  /**
   * AI review for a month: { summary, highlights[], suggestions[], generated_at, days_counted, reused }.
   * A saved review is reused (no Gemini call) unless `fresh` is set; a new one is saved.
   */
  review(month, options = {}) {
    const d = ReportService._d();
    if (!options.fresh) {
      const saved = ReportService.savedReview(month);
      if (saved) return saved;
    }
    const facts = options.facts || ReportService.monthlyFacts(month);
    if (!facts.transaction_count) {
      return { summary: 'Belum ada transaksi di bulan ini, jadi belum ada yang bisa direview.', highlights: [], suggestions: [], generated_at: new Date().toISOString(), days_counted: facts.days_counted, is_month_to_date: facts.is_month_to_date, reused: false };
    }
    const raw = d.gemini().generateReview(ReportService._aiFacts(facts));
    const clean = {
      summary: _sanitizeAiText(raw && raw.summary, 600),
      highlights: (Array.isArray(raw && raw.highlights) ? raw.highlights : []).map(h => _sanitizeAiText(h, 220)).filter(Boolean).slice(0, 3),
      suggestions: (Array.isArray(raw && raw.suggestions) ? raw.suggestions : []).map(s => _sanitizeAiText(s, 260)).filter(Boolean).slice(0, 3),
      generated_at: new Date().toISOString(),
      days_counted: facts.days_counted,
      is_month_to_date: facts.is_month_to_date
    };
    if (!clean.summary && !clean.suggestions.length) throw new Error('AI_EMPTY: Gemini tidak mengembalikan review.');
    const store = ReportService._reviewStore();
    if (store) {
      try {
        store.save(Object.assign({ review_id: ReportService.reviewId(month), month, scope: facts.is_month_to_date ? 'mtd' : 'full', source: options.source || '' }, clean));
      } catch (e) {
        console.error(`Review not saved: ${e && e.message}`); // still return it; next call regenerates
      }
    }
    return Object.assign(clean, { reused: false });
  },

  /** Slack text for a month. `review` may be null (AI off) or { error }. */
  formatMonthly(f, review, opts = {}) {
    const cmd = opts.command || '/numi';
    const { utils } = ReportService._d();
    const money = ReportService._money;
    const pct = (n) => (n === null || n === undefined ? '' : n > 0 ? ` (▲${n}%)` : n < 0 ? ` (▼${Math.abs(n)}%)` : ' (=)');
    const isPayday = f.period_mode === 'payday' && f.payday_day > 1;
    const title = isPayday
      ? (f.is_month_to_date
        ? `📊 *${f.month_label}* (${utils.Periods.formatShortRange(f.period_from, f.counted_to)}) · hari ke-${f.days_counted}/${f.days_in_month}`
        : `📊 *Rekap periode — ${f.month_label}* (${utils.Periods.formatShortRange(f.period_from, f.period_to)})`)
      : (f.is_month_to_date
        ? `📊 *${f.month_label}* — sampai tanggal ${f.days_counted}`
        : `📊 *Rekap bulanan — ${f.month_label}*`);
    const lines = [title];
    if (!f.transaction_count) {
      lines.push('Belum ada transaksi yang tercatat.');
      return lines.join('\n');
    }
    lines.push(`Pengeluaran: *${money(f.total_expense)}*${pct(f.previous.expense_change_pct)} · Pemasukan: ${money(f.total_income)}`);
    lines.push(`Selisih: ${money(f.net_cash_flow)}${f.total_income > 0 ? ` · Tabungan ${f.savings_rate_pct}%` : ''} · Rata-rata ${money(f.daily_average_expense)}/hari`);
    if (f.previous.expense_change_pct !== null) {
      const prevLabel = isPayday ? 'periode lalu' : 'bulan lalu';
      lines.push(`_▲▼ dibanding ${f.is_month_to_date ? 'periode yang sama ' : ''}${prevLabel}_`);
    }

    const cats = f.categories.filter(c => c.amount > 0).slice(0, 8);
    if (cats.length) {
      lines.push('', '*Per kategori*');
      cats.forEach(c => lines.push(`• ${c.category_name} — ${money(c.amount)} · ${c.share_pct}%${pct(c.change_pct)}`));
    }
    if (f.budgets.length) {
      lines.push('', '*Anggaran*');
      f.budgets.forEach(b => {
        const status = b.is_over ? `👀 lewat ${money(-b.remaining)}` : `sisa ${money(b.remaining)}`;
        lines.push(`• ${b.category_name} — ${b.used_pct}% (${money(b.actual)} / ${money(b.planned)}) · ${status}`);
      });
    }
    if (f.over_limit_days.length) {
      lines.push('', `*Lewat batas harian:* ${f.over_limit_days.map(o => `${o.category_name} ${o.days} hari`).join(', ')}`);
    }
    if (f.top_expenses.length) {
      lines.push('', '*Pengeluaran terbesar*');
      f.top_expenses.forEach(t => lines.push(`• ${t.date.slice(8)}/${t.date.slice(5, 7)} ${t.description || t.category_name} — ${money(t.amount)}`));
    }

    if (review && review.error) {
      lines.push('', `_Review AI tidak tersedia: ${review.error}_`);
    } else if (review) {
      lines.push('', '🤖 *Review*', review.summary);
      if (review.highlights.length) review.highlights.forEach(h => lines.push(`• ${h}`));
      if (review.suggestions.length) {
        lines.push('', '💡 *Saran*');
        review.suggestions.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
      }
      const made = String(review.generated_at || '').slice(0, 10);
      const when = made ? ` ${made.slice(8)}/${made.slice(5, 7)}` : '';
      lines.push(`_Dibuat AI${when}${review.reused ? ' (tersimpan)' : ''} · cek kembali${review.reused ? ` · \`${cmd} review baru\` untuk membuat ulang` : ''}_`);
    }
    return lines.join('\n');
  },

  /** Full monthly report text. AI failures never block the deterministic part. */
  buildMonthly(month, options = {}) {
    const facts = ReportService.monthlyFacts(month);
    let review = null;
    if (options.withAi && facts.transaction_count) {
      try {
        review = ReportService.review(month, { facts, fresh: Boolean(options.fresh), source: options.source || '' });
      } catch (err) {
        const msg = String(err && err.message || err);
        review = { error: /429|RESOURCE_EXHAUSTED|quota/i.test(msg) ? 'kuota Gemini habis, coba lagi nanti' : 'Gemini sedang tidak bisa dihubungi' };
        console.error(`Monthly review failed: ${msg.slice(0, 200)}`);
      }
    }
    return { text: ReportService.formatMonthly(facts, review, { command: options.command }), facts, review };
  }
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    ReportService,
    formatReportMonth,
    shiftMonth,
    daysInMonth,
    startOfWeek
  };
}
