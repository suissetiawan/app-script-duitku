/**
 * Numi - Slack slash command (/numi) router
 *
 * Handles read-only summaries, search/drill-down, period pace, plus quick add (/numi tambah <teks>)
 * and confirmed reversal (/numi batal <id|terakhir>). The Worker verifies Slack's signature and
 * owner allowlist before signing the request to Apps Script.
 */

const DEFAULT_SLASH_COMMAND = '/numi';

/** Help text using the command name the owner actually typed (/numi, /numi-staging, …). */
function slashHelp(cmd) {
  const c = cmd || DEFAULT_SLASH_COMMAND;
  return [
    `👋 *Hai! Ini yang bisa Numi bantu lewat \`${c}\`:*`,
    `• \`${c} hari\` — hari ini udah habis berapa? 💰`,
    `• \`${c} kemarin\` — rekap kemarin`,
    `• \`${c} minggu\` — minggu ini (sejak Senin)`,
    `• \`${c} bulan\` — periode ini vs sebelumnya 📊`,
    `• \`${c} bulan lalu\` — rekap lengkap periode lalu`,
    `• \`${c} budget\` — sisa jatah per kategori 🎯`,
    `• \`${c} jatah\` — pace belanja & jatah aman/hari`,
    `• \`${c} kategori [nama]\` — rincian per kategori`,
    `• \`${c} rekening [nama]\` — pengeluaran per rekening`,
    `• \`${c} kopi\` — jajan kopi periode ini (\`${c} kopi lalu\` untuk periode lalu) 📊`,
    `• \`${c} tagihan\` — tagihan kartu kredit & jatuh temponya 💳`,
    `• \`${c} cari <kata>\` — cari transaksi`,
    `• \`${c} terakhir 5\` — transaksi terakhir (maks 10)`,
    `• \`${c} batal\` — batalkan transaksi terakhir`,
    `• \`${c} utang\` · \`${c} piutang\` — cek daftar utang & piutang aktif`,
    `• \`${c} utang batal <id>\` — batalkan catatan utang/piutang`,
    `• \`${c} review\` atau \`${c} insight\` — review & saran AI 🌱`,
    `• \`${c} review lalu\` · \`${c} review baru\``,
    `• \`${c} link\` — buka Dashboard Numi`,
    `• \`${c} versi\` — versi Numi yang sedang jalan`,
    '',
    '_Mau catat transaksi, utang, atau pembayaran? Cukup chat biasa ke Numi (mis. "makan siang 45rb pakai BCA" atau "Budi pinjam 150rb")._'
  ].join('\n');
}

const SLASH_HELP = slashHelp(DEFAULT_SLASH_COMMAND);

/**
 * Interactive menu shown for `/numi` and `/numi help`. Each button runs the command in
 * `value` exactly as if it had been typed. Only commands that need no argument are here;
 * the ones with a keyword stay typed and are listed in the menu text.
 */
const SLASH_MENU_ROWS = [
  [
    { label: '💰 Hari ini', value: 'hari' },
    { label: 'Kemarin', value: 'kemarin' },
    { label: 'Minggu ini', value: 'minggu' },
    { label: '📊 Bulan ini', value: 'bulan' },
    { label: 'Bulan lalu', value: 'bulan lalu' }
  ],
  [
    { label: '🎯 Anggaran', value: 'anggaran' },
    { label: '⏱️ Jatah', value: 'jatah' },
    { label: 'Per kategori', value: 'kategori' },
    { label: 'Per rekening', value: 'rekening' }
  ],
  [
    { label: '☕ Kopi', value: 'kopi' },
    { label: '💳 Tagihan kartu', value: 'tagihan' },
    { label: 'Terakhir', value: 'terakhir 5' },
    { label: 'Utang', value: 'utang' },
    { label: 'Piutang', value: 'piutang' }
  ],
  [
    { label: '🌱 Review AI', value: 'review' },
    { label: '↩️ Batalkan terakhir', value: 'batal' },
    { label: '📱 Dashboard', value: 'link' }
  ]
];

const SLASH_BACK_ROW = [{ label: '← Menu', value: 'help' }];

/** "v1.7.0 (99a2af8)" -> "v1.7.0"; staging labels stay as they are; junk becomes ''. */
function slashVersionLabel(raw) {
  const label = String(raw || '').trim().slice(0, 60);
  if (!/^[\w .@()/+-]+$/.test(label)) return '';
  const tag = /^(v\d+\.\d+\.\d+)\b/.exec(label);
  return tag ? tag[1] : label;
}

function slashMenuText(cmd, version) {
  const c = cmd || DEFAULT_SLASH_COMMAND;
  const v = slashVersionLabel(version);
  return [
    '👋 *Hai! Mau lihat apa?* Pilih salah satu ya.',
    `_Yang butuh kata kunci tetap diketik:_ \`${c} cari <kata>\` · \`${c} kategori <nama>\` · \`${c} rekening <nama>\` · \`${c} utang batal <id>\``,
    '',
    '_Mau catat transaksi, utang, atau pembayaran? Cukup chat biasa ke Numi (mis. "makan siang 45rb pakai BCA" atau "Budi pinjam 150rb")._'
  ].concat(v ? ['', `_Numi ${v}_`] : []).join('\n');
}

function _slashDeps() {
  const pick = (name, file, key) => {
    if (typeof globalThis !== 'undefined' && typeof globalThis[name] !== 'undefined') return globalThis[name];
    if (typeof require !== 'function') return null;
    const mod = require(file);
    return key ? mod[key] : mod;
  };
  const txCtor = (typeof TransactionService !== 'undefined')
    ? TransactionService
    : (typeof require === 'function' ? require('./TransactionService.js') : null);
  return {
    repos: (typeof Repositories !== 'undefined') ? Repositories : pick('Repositories', './Repositories.js', 'Repositories'),
    reports: (typeof ReportService !== 'undefined') ? ReportService : pick('ReportService', './ReportService.js', 'ReportService'),
    notifications: (typeof NotificationService !== 'undefined') ? NotificationService : pick('NotificationService', './NotificationService.js', 'NotificationService'),
    debts: (typeof DebtService !== 'undefined') ? DebtService : pick('DebtService', './DebtService.js'),
    coffee: (typeof CoffeeService !== 'undefined') ? CoffeeService : pick('CoffeeService', './CoffeeService.js', 'CoffeeService'),
    cards: (typeof CreditCardService !== 'undefined') ? CreditCardService : pick('CreditCardService', './CreditCardService.js', 'CreditCardService'),
    utils: (typeof Utils !== 'undefined') ? Utils : pick('Utils', './Utils.js'),
    txService: txCtor ? new txCtor() : null,
    processText: null
  };
}

function _slashSign(t) {
  return t.type === 'income' ? '+' : t.type === 'transfer' ? '⇄ ' : '−';
}

function _slashDateShort(ymd) {
  return `${String(ymd).slice(8, 10)}/${String(ymd).slice(5, 7)}`;
}

const SlashCommandService = {
  /** Overridable in tests. */
  deps: null,

  _d() {
    return SlashCommandService.deps || _slashDeps();
  },

  _prevMonth(month) {
    const [y, m] = month.split('-').map(Number);
    return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  },

  _yesterday(ymd) {
    const [y, m, d] = ymd.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
  },

  /** Normalizes command keyword while keeping `rawRest` intact (for amounts like 1,5jt or txn IDs). */
  _parse(text) {
    const trimmed = String(text || '').trim();
    const firstSpace = trimmed.search(/\s/);
    const rawFirst = firstSpace === -1 ? trimmed : trimmed.slice(0, firstSpace);
    const rawRest = firstSpace === -1 ? '' : trimmed.slice(firstSpace + 1).trim();
    const cmd = rawFirst.toLowerCase().replace(/[^\p{L}\p{N}?]/gu, '') || 'help';
    const rest = rawRest
      ? rawRest.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)
      : [];
    return { cmd, rest, rawRest };
  },

  _maps(d) {
    const catById = {};
    const categories = d.repos.Categories.listAll();
    categories.forEach(c => { catById[c.category_id] = c; });
    const accById = {};
    const accounts = d.repos.Accounts.listAll();
    accounts.forEach(a => { accById[a.account_id] = a; });
    return { categories, accounts, catById, accById };
  },

  _formatTxnLine(t, catById, accById) {
    const money = (v) => SlashCommandService._d().utils.Money.formatIdr(v);
    const accName = (id) => (accById[id] ? accById[id].account_name : id) || '-';
    const catName = (id) => (catById[id] ? catById[id].category_name : id) || '-';
    const where = t.type === 'transfer'
      ? `${accName(t.account_id)} → ${accName(t.to_account_id)}`
      : `${catName(t.category_id)} · ${accName(t.account_id)}`;
    return `• ${_slashDateShort(t.date)} ${String(t.description || '').slice(0, 40)} — ${_slashSign(t)}${money(Number(t.amount) || 0)} _(${where})_`;
  },

  _sortNewest(rows) {
    return [...rows].sort((a, b) =>
      (b.date > a.date ? 1 : b.date < a.date ? -1 : String(b.created_at || '').localeCompare(String(a.created_at || '')))
    );
  },

  /**
   * Same as handle(), plus the buttons to show under the answer.
   * `/numi` and `/numi help` become the button menu; every other answer gets "← Menu";
   * "batal" gets a confirm / cancel pair instead of asking the owner to type the id.
   * @returns {{ text: string, commands: Array<Array<{label: string, value: string}>> }}
   */
  handleWithButtons(input) {
    let text = SlashCommandService.handle(input);
    const name = (input && /^\/[a-z0-9_-]{1,32}$/i.test(input.name || '')) ? input.name : DEFAULT_SLASH_COMMAND;
    const help = slashHelp(name);
    if (text.includes(help)) {
      return { text: text.replace(help, slashMenuText(name, input && input.app_version)), commands: SLASH_MENU_ROWS };
    }
    const confirm = /^👀 \*Batalkan transaksi terakhir\?\*[\s\S]*\nID: `([^`]{1,60})`/.exec(text);
    if (confirm) {
      text = text.replace(/\n\nKetik `[^`]*` atau `[^`]*` untuk konfirmasi\.$/, '');
      return {
        text,
        commands: [[{ label: '✅ Ya, batalkan', value: `batal ${confirm[1]}` }, { label: 'Tidak jadi', value: 'help' }]]
      };
    }
    return { text, commands: [SLASH_BACK_ROW] };
  },

  /** @returns {string} Slack mrkdwn text. Never throws for user input errors. */
  handle(input) {
    const d = SlashCommandService._d();
    const { cmd, rest, rawRest } = SlashCommandService._parse(input && input.text);
    const name = (input && /^\/[a-z0-9_-]{1,32}$/i.test(input.name || '')) ? input.name : DEFAULT_SLASH_COMMAND;
    const today = d.reports.today();
    const month = d.reports.currentPeriod ? d.reports.currentPeriod(today) : today.slice(0, 7);
    const last = rest.some(w => w === 'lalu' || w === 'kemarin' || w === 'last');
    const fresh = rest.some(w => w === 'baru' || w === 'ulang' || w === 'new');

    switch (cmd) {
      case 'help': case 'bantuan': case 'tolong': case '?':
        return slashHelp(name);
      case 'hari': case 'today': case 'hariini':
        return SlashCommandService.todayText(today);
      case 'kemarin': case 'yesterday':
        return d.notifications.buildDailyReport(SlashCommandService._yesterday(today));
      case 'minggu': case 'week': case 'pekan':
        return d.reports.weekText(today);
      case 'bulan': case 'month':
        return d.reports.formatMonthly(d.reports.monthlyFacts(last ? SlashCommandService._prevMonth(month) : month), null, { command: name });
      case 'anggaran': case 'budget': case 'sisa':
        return SlashCommandService.budgetText(month);
      case 'jatah': case 'pace': case 'burn':
        return SlashCommandService.paceText(month);
      case 'kategori': case 'category': case 'cat':
        return SlashCommandService.categoryText(rawRest, month);
      case 'rekening': case 'kantong': case 'akun': case 'account':
        return SlashCommandService.accountText(rawRest, month);
      case 'kopi': case 'coffee': case 'ngopi':
        return d.coffee.text(last ? SlashCommandService._prevMonth(month) : month);
      case 'tagihan': case 'kartu': case 'cc': case 'bill':
        return d.cards.text();
      case 'cari': case 'search': case 'find':
        return SlashCommandService.searchText(rawRest, name);
      case 'terakhir': case 'last': case 'riwayat':
        return SlashCommandService.recentText(parseInt(rest[0], 10));
      case 'tambah': case 'catat': case 'add':
        return SlashCommandService.addText();
      case 'batal': case 'reverse': case 'undo':
        return SlashCommandService.reverseText(rawRest, input, name);
      case 'utang': case 'hutang': case 'payable':
        return SlashCommandService.debtText('all', rawRest, name);
      case 'piutang': case 'receivable':
        return SlashCommandService.debtText('receivable', rawRest, name);
      case 'lunas': case 'lunasi':
        return 'Buat catat atau bayar utang/piutang, cukup chat biasa ke Numi ya ✨\nContoh: _Budi pinjam 150rb_, _aku pinjam ke Andi 500rb_, atau _Budi bayar 50rb_.';
      case 'versi': case 'version': case 'ver':
        return SlashCommandService.versionText(input);
      case 'link': case 'dashboard': case 'web': case 'pwa':
        return SlashCommandService.linkText(input);
      case 'review': case 'analisis': case 'saran': case 'insight':
        return d.reports.buildMonthly(last ? SlashCommandService._prevMonth(month) : month, { withAi: true, fresh, source: 'slack', command: name }).text;
      default:
        return `🤔 Hmm, \`${cmd.slice(0, 20)}\` belum aku kenal.\n\n${slashHelp(name)}`;
    }
  },

  todayText(today) {
    const d = SlashCommandService._d();
    const money = (n) => d.utils.Money.formatIdr(n);
    const snap = d.reports.daySnapshot(today);
    const lines = [`💰 *Hari ini* — ${money(snap.total_expense)} keluar · ${snap.transaction_count} transaksi`];
    const spent = snap.categories.filter(c => c.amount > 0 || c.daily_limit > 0);
    if (!spent.length) {
      lines.push('Belum ada pengeluaran hari ini.');
    } else {
      spent.forEach(c => {
        if (c.daily_limit > 0) {
          const left = c.daily_limit - c.amount;
          const tail = c.is_over_limit ? `👀 lewat ${money(-left)}` : `sisa ${money(left)}`;
          lines.push(`• ${c.category_name} — ${money(c.amount)} / ${money(c.daily_limit)} · ${tail}`);
        } else {
          lines.push(`• ${c.category_name} — ${money(c.amount)}`);
        }
      });
    }
    if (snap.total_income > 0) lines.push(`Pemasukan hari ini: ${money(snap.total_income)}`);
    return lines.join('\n');
  },

  budgetText(month) {
    const d = SlashCommandService._d();
    const money = (n) => d.utils.Money.formatIdr(n);
    const f = d.reports.monthlyFacts(month);
    const isPayday = f.period_mode === 'payday' && f.payday_day > 1;
    const suffix = isPayday
      ? `(${d.utils.Periods.formatShortRange(f.period_from, f.is_month_to_date ? f.counted_to : f.period_to)}) · hari ke-${f.days_counted}/${f.days_in_month}`
      : `— sampai tanggal ${f.days_counted}`;
    const lines = [`🎯 *Anggaran ${f.month_label}* ${suffix}`];
    if (!f.budgets.length) {
      lines.push(`Belum ada anggaran ${isPayday ? 'periode' : 'bulan'} ini. Atur di dashboard → Pengaturan → Anggaran.`);
      return lines.join('\n');
    }
    const daysLeft = Math.max(1, f.days_in_month - f.days_counted + (f.is_month_to_date ? 1 : 0));
    f.budgets.forEach(b => {
      const tail = b.is_over
        ? `👀 lewat ${money(-b.remaining)}`
        : `sisa ${money(b.remaining)}${f.is_month_to_date ? ` (±${money(Math.floor(b.remaining / daysLeft))}/hari)` : ''}`;
      lines.push(`• ${b.category_name} — ${b.used_pct}% · ${money(b.actual)} / ${money(b.planned)} · ${tail}`);
    });
    const planned = f.budgets.reduce((s, b) => s + b.planned, 0);
    const actual = f.budgets.reduce((s, b) => s + b.actual, 0);
    lines.push('', `Total kategori beranggaran: ${money(actual)} / ${money(planned)}`);
    return lines.join('\n');
  },

  paceText(month) {
    const d = SlashCommandService._d();
    const money = (n) => d.utils.Money.formatIdr(n);
    const f = d.reports.monthlyFacts(month);
    const isPayday = f.period_mode === 'payday' && f.payday_day > 1;
    const rangeStr = isPayday && f.period_from
      ? ` (${d.utils.Periods.formatShortRange(f.period_from, f.is_month_to_date ? f.counted_to : f.period_to)})`
      : '';
    const elapsedPct = f.days_in_month > 0 ? Math.round((f.days_counted / f.days_in_month) * 100) : 0;
    const daysLeft = Math.max(1, f.days_in_month - f.days_counted + (f.is_month_to_date ? 1 : 0));
    const lines = [
      `⏱️ *Pace ${f.month_label}*${rangeStr}`,
      `Hari ke-${f.days_counted} dari ${f.days_in_month} (${elapsedPct}% periode${f.is_month_to_date ? ` · sisa ${daysLeft} hari` : ''})`
    ];
    lines.push(`Pengeluaran total: *${money(f.total_expense)}* · Rata-rata ${money(f.daily_average_expense)}/hari`);
    if (!f.budgets.length) {
      if (f.previous && f.previous.total_expense > 0) {
        const pct = f.previous.expense_change_pct;
        const cmp = pct > 0 ? `lebih tinggi ${pct}%` : pct < 0 ? `lebih hemat ${Math.abs(pct)}%` : 'sama persis';
        lines.push(`Dibanding periode lalu: ${cmp} (${money(f.previous.total_expense)}).`);
      }
      return lines.join('\n');
    }
    const planned = f.budgets.reduce((s, b) => s + b.planned, 0);
    const actual = f.budgets.reduce((s, b) => s + b.actual, 0);
    const remaining = planned - actual;
    const usedPct = planned > 0 ? Math.round((actual / planned) * 100) : 0;
    lines.push(
      `Anggaran terpakai: *${usedPct}%* (${money(actual)} / ${money(planned)})`,
      remaining >= 0
        ? `Jatah aman: *${money(Math.floor(remaining / daysLeft))}/hari* (sisa ${money(remaining)})`
        : `👀 Anggaran terlewati ${money(-remaining)}`
    );
    const watch = f.budgets.filter(b => b.is_over || (f.is_month_to_date && b.used_pct > elapsedPct + 10));
    if (watch.length) {
      lines.push('', '*Perlu diperhatikan*');
      watch.forEach(b => {
        const status = b.is_over
          ? `👀 lewat ${money(-b.remaining)}`
          : `👀 ${b.used_pct}% (periode baru ${elapsedPct}%) · sisa ${money(b.remaining)}`;
        lines.push(`• ${b.category_name} — ${status}`);
      });
    }
    return lines.join('\n');
  },

  categoryText(query, month) {
    const d = SlashCommandService._d();
    const money = (n) => d.utils.Money.formatIdr(n);
    const f = d.reports.monthlyFacts(month);
    const q = String(query || '').trim().toLowerCase();
    if (!q) {
      const cats = f.categories.filter(c => c.amount > 0);
      const lines = [`📊 *Per kategori — ${f.month_label}*`];
      if (!cats.length) {
        lines.push('Belum ada pengeluaran di periode ini.');
        return lines.join('\n');
      }
      cats.slice(0, 12).forEach(c => {
        const delta = c.change_pct === null || c.change_pct === undefined
          ? ''
          : (c.change_pct > 0 ? ` · ▲${c.change_pct}%` : c.change_pct < 0 ? ` · ▼${Math.abs(c.change_pct)}%` : '');
        lines.push(`• ${c.category_name} — *${money(c.amount)}* (${c.share_pct}%${delta})`);
      });
      return lines.join('\n');
    }

    const { categories, catById, accById } = SlashCommandService._maps(d);
    const matchedCats = categories.filter(c => {
      const hay = `${c.category_name || ''} ${c.keywords || ''}`.toLowerCase();
      return hay.includes(q);
    });
    if (!matchedCats.length) {
      return `🤔 Kategori dengan kata \`${query.slice(0, 30)}\` belum ketemu.`;
    }
    const matchedIds = new Set(matchedCats.map(c => c.category_id));
    const from = f.period_from || `${month}-01`;
    const to = f.is_month_to_date && f.counted_to ? f.counted_to : (f.period_to || `${month}-31`);
    const txns = SlashCommandService._sortNewest(
      d.repos.Transactions.list({ status: 'confirmed', from_date: from, to_date: to })
        .filter(t => matchedIds.has(t.category_id))
    );
    const title = matchedCats.map(c => c.category_name).slice(0, 2).join(', ');
    const lines = [`🏷️ *${title}* — ${f.month_label}`];
    if (!txns.length) {
      lines.push('Belum ada transaksi di periode ini.');
      return lines.join('\n');
    }
    const totalOut = txns.filter(t => t.type === 'expense').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const totalIn = txns.filter(t => t.type === 'income').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    if (totalOut > 0) lines.push(`Total keluar: *${money(totalOut)}* · ${txns.length} transaksi`);
    else if (totalIn > 0) lines.push(`Total masuk: *${money(totalIn)}* · ${txns.length} transaksi`);

    f.budgets.filter(b => matchedIds.has(b.category_id)).forEach(b => {
      const tail = b.is_over ? `👀 lewat ${money(-b.remaining)}` : `sisa ${money(b.remaining)}`;
      lines.push(`Anggaran: ${b.used_pct}% (${money(b.actual)} / ${money(b.planned)}) · ${tail}`);
    });
    lines.push('');
    txns.slice(0, 8).forEach(t => lines.push(SlashCommandService._formatTxnLine(t, catById, accById)));
    if (txns.length > 8) lines.push(`_…dan ${txns.length - 8} transaksi lainnya._`);
    return lines.join('\n');
  },

  /** "on track · sisa Rp…" for a category or account that has a budget. */
  _budgetTail(b, money) {
    if (b.status === 'over') return `👀 lewat ${money(-b.remaining)}`;
    return `${b.status === 'watch' ? '👀 perlu dijaga' : 'on track'} · sisa ${money(b.remaining)}`;
  },

  /** Allocated categories with their budget pace, then what else the account paid for. */
  _accountBudgetLines(rows, money, showName) {
    const lines = [];
    const tail = (c) => (c.planned > 0 ? `${c.used_pct}% · ${SlashCommandService._budgetTail(c, money)}` : 'tanpa anggaran');
    const more = (list) => { if (list.length > 8) lines.push(`_…dan ${list.length - 8} kategori lainnya._`); };
    rows.forEach(a => {
      const suffix = showName ? ` ${a.account_name}` : '';
      if (a.allocated.length) {
        lines.push('', `*Alokasi anggaran${suffix}*${a.planned > 0 ? `: ${money(a.used)} / ${money(a.planned)}` : ''}`);
        a.allocated.slice(0, 8).forEach(c => {
          const elsewhere = c.spent_elsewhere > 0 ? ` · ${money(c.spent_elsewhere)} dari rekening lain` : '';
          lines.push(`• ${c.category_name}: ${money(c.spent_total)} · ${tail(c)}${elsewhere}`);
        });
        more(a.allocated);
      }
      if (a.outside.length) {
        lines.push('', `*${a.allocated.length ? 'Di luar alokasi' : 'Dipakai untuk'}${suffix}*`);
        a.outside.slice(0, 8).forEach(c => {
          const pace = c.planned > 0 ? ` · anggaran ${tail(c)}` : '';
          lines.push(`• ${c.category_name}: ${money(c.spent_here)}${pace}`);
        });
        more(a.outside);
      }
    });
    return lines;
  },

  accountText(query, month) {
    const d = SlashCommandService._d();
    const money = (n) => d.utils.Money.formatIdr(n);
    const f = d.reports.monthlyFacts(month);
    const q = String(query || '').trim().toLowerCase();
    if (!q) {
      const rows = f.account_budgets.accounts;
      const lines = [`🏦 *Per rekening — ${f.month_label}*`];
      if (!rows.length) {
        lines.push('Belum ada pengeluaran di periode ini.');
        return lines.join('\n');
      }
      rows.forEach(a => {
        lines.push(`• ${a.account_name} — *${money(a.amount)}* (${a.share_pct}%)`);
        if (a.planned > 0) lines.push(`   Anggaran ${a.used_pct}% · ${SlashCommandService._budgetTail(a, money)}`);
      });
      const loose = f.account_budgets.unallocated;
      if (loose.length) {
        const names = loose.slice(0, 5).map(c => c.category_name).join(', ');
        lines.push('', `Anggaran tanpa rekening: ${names}${loose.length > 5 ? `, +${loose.length - 5} lagi` : ''}`);
      }
      return lines.join('\n');
    }

    const { accounts, catById, accById } = SlashCommandService._maps(d);
    const matchedAccs = accounts.filter(a => {
      const hay = `${a.account_name || ''} ${a.aliases || ''} ${a.institution || ''}`.toLowerCase();
      return hay.includes(q);
    });
    if (!matchedAccs.length) {
      return `🤔 Rekening dengan kata \`${query.slice(0, 30)}\` belum ketemu.`;
    }
    const matchedIds = new Set(matchedAccs.map(a => a.account_id));
    const from = f.period_from || `${month}-01`;
    const to = f.is_month_to_date && f.counted_to ? f.counted_to : (f.period_to || `${month}-31`);
    const txns = SlashCommandService._sortNewest(
      d.repos.Transactions.list({ status: 'confirmed', from_date: from, to_date: to })
        .filter(t => matchedIds.has(t.account_id) || matchedIds.has(t.to_account_id))
    );
    const title = matchedAccs.map(a => a.account_name).slice(0, 2).join(', ');
    const lines = [`🏦 *${title}* — ${f.month_label}`];
    const budgetLines = SlashCommandService._accountBudgetLines(
      f.account_budgets.accounts.filter(a => matchedIds.has(a.account_id)), money, matchedAccs.length > 1
    );
    if (!txns.length) {
      lines.push('Belum ada transaksi di periode ini.', ...budgetLines);
      return lines.join('\n');
    }
    const outAmt = txns.filter(t => t.type === 'expense' && matchedIds.has(t.account_id)).reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const inAmt = txns.filter(t => t.type === 'income' && matchedIds.has(t.account_id)).reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const xferAmt = txns.filter(t => t.type === 'transfer').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const summaryParts = [`Keluar: *${money(outAmt)}*`];
    if (inAmt > 0) summaryParts.push(`Masuk: ${money(inAmt)}`);
    if (xferAmt > 0) summaryParts.push(`Transfer: ${money(xferAmt)}`);
    lines.push(`${summaryParts.join(' · ')} · ${txns.length} transaksi`, ...budgetLines, '');
    if (budgetLines.length) lines.push('*Transaksi terbaru*');
    txns.slice(0, 8).forEach(t => lines.push(SlashCommandService._formatTxnLine(t, catById, accById)));
    if (txns.length > 8) lines.push(`_…dan ${txns.length - 8} transaksi lainnya._`);
    return lines.join('\n');
  },

  searchText(query, cmdName) {
    const d = SlashCommandService._d();
    const money = (n) => d.utils.Money.formatIdr(n);
    const q = String(query || '').trim().toLowerCase();
    if (!q) {
      return `Ketik kata yang mau dicari ya. Contoh: \`${cmdName} cari kopi\` atau \`${cmdName} cari bca\`.`;
    }
    const terms = q.split(/\s+/).filter(Boolean);
    const { catById, accById } = SlashCommandService._maps(d);
    const rows = SlashCommandService._sortNewest(d.repos.Transactions.list({ status: 'confirmed' }))
      .filter(t => {
        const cat = catById[t.category_id] ? catById[t.category_id].category_name : (t.category_id || '');
        const acc = accById[t.account_id] ? accById[t.account_id].account_name : (t.account_id || '');
        const toAcc = accById[t.to_account_id] ? accById[t.to_account_id].account_name : (t.to_account_id || '');
        const hay = `${t.description || ''} ${t.merchant_name || ''} ${cat} ${acc} ${toAcc}`.toLowerCase();
        return terms.every(term => hay.includes(term));
      });
    if (!rows.length) {
      return `🔍 Tidak ada transaksi yang cocok dengan *"${query.slice(0, 40)}"*.`;
    }
    const totalExpense = rows.filter(t => t.type === 'expense').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const totalAll = rows.reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const totalLabel = totalExpense > 0 && totalExpense === totalAll
      ? `Total pengeluaran: *${money(totalExpense)}*`
      : `Total nominal: *${money(totalAll)}*`;
    const lines = [`🔍 *Hasil "${query.slice(0, 40)}"* — ${rows.length} transaksi · ${totalLabel}`, ''];
    rows.slice(0, 8).forEach(t => lines.push(SlashCommandService._formatTxnLine(t, catById, accById)));
    if (rows.length > 8) lines.push(`_…menampilkan 8 terbaru dari ${rows.length} hasil._`);
    return lines.join('\n');
  },

  recentText(n) {
    const d = SlashCommandService._d();
    const count = Number.isInteger(n) && n > 0 ? Math.min(n, 10) : 5;
    const { catById, accById } = SlashCommandService._maps(d);
    const rows = SlashCommandService._sortNewest(d.repos.Transactions.list({ status: 'confirmed' })).slice(0, count);
    if (!rows.length) return 'Belum ada transaksi.';
    return [`🧾 *${rows.length} transaksi terakhir*`]
      .concat(rows.map(t => SlashCommandService._formatTxnLine(t, catById, accById)))
      .join('\n');
  },

  addText() {
    return 'Buat nyatet transaksi, cukup chat biasa ke Numi ya ✨\nContoh: _makan siang 45rb pakai BCA_ atau _transfer 500rb dari BCA ke Gopay_.';
  },

  reverseText(rawRest, input, cmdName) {
    const d = SlashCommandService._d();
    const { catById, accById } = SlashCommandService._maps(d);
    const confirmed = SlashCommandService._sortNewest(d.repos.Transactions.list({ status: 'confirmed' }));
    const trimmed = String(rawRest || '').trim();

    if (!trimmed) {
      if (!confirmed.length) return 'Belum ada transaksi aktif yang bisa dibatalkan.';
      const latest = confirmed[0];
      return [
        '👀 *Batalkan transaksi terakhir?*',
        SlashCommandService._formatTxnLine(latest, catById, accById),
        `ID: \`${latest.transaction_id}\``,
        '',
        `Ketik \`${cmdName} batal ${latest.transaction_id}\` atau \`${cmdName} batal terakhir\` untuk konfirmasi.`
      ].join('\n');
    }

    const parts = trimmed.split(/\s+/);
    const token = parts[0];
    const reason = parts.slice(1).join(' ').trim() || `Dibatalkan melalui ${cmdName} batal`;

    let target = null;
    if (/^(terakhir|last)$/i.test(token)) {
      target = confirmed[0] || null;
      if (!target) return 'Belum ada transaksi aktif yang bisa dibatalkan.';
    } else {
      const all = d.repos.Transactions.list({});
      const found = all.find(t => String(t.transaction_id) === token) || null;
      if (!found) {
        return `🤔 Transaksi \`${token.slice(0, 40)}\` tidak ditemukan. Cek ID-nya lewat \`${cmdName} batal\` ya.`;
      }
      if (found.status === 'reversed') {
        return `Transaksi \`${found.transaction_id}\` sudah pernah dibatalkan sebelumnya kok.`;
      }
      target = found;
    }

    const reverseFn = (input && typeof input.reverseTransaction === 'function')
      ? input.reverseTransaction
      : (id, r) => d.txService.reverseTransaction(id, r, { type: 'owner', id: 'slack_slash' });

    reverseFn(target.transaction_id, reason);
    return [
      'Sip! Transaksi sudah dibatalkan ✨',
      SlashCommandService._formatTxnLine(target, catById, accById),
      `_Alasan: ${reason}_`
    ].join('\n');
  },

  versionText(input) {
    const v = slashVersionLabel(input && input.app_version);
    return v ? `🏷️ *Numi ${v}*` : '🏷️ Versi belum diketahui. Coba deploy ulang Worker ya.';
  },

  linkText(input) {
    const url = input && typeof input.dashboard_url === 'string' ? input.dashboard_url.trim() : '';
    if (!url) {
      return 'URL dashboard belum diatur di Gateway (`DASHBOARD_URL`).';
    }
    return `📱 *Buka Dashboard Numi:*\n${url}`;
  },

  debtText(scope, rawRest, cmdName) {
    const d = SlashCommandService._d();
    const debtsMod = d.debts;
    if (!debtsMod) return 'Fitur utang piutang belum tersedia.';
    const money = (n) => d.utils.Money.formatIdr(n);
    const trimmed = String(rawRest || '').trim();
    const tokens = trimmed ? trimmed.split(/\s+/) : [];
    const sub = tokens[0] ? tokens[0].toLowerCase() : '';
    const errMsg = (err) => String((err && err.message) || err || 'Gagal memproses.').replace(/^[A-Z_]+:\s*/, '');

    if (/^(tambah|catat|add|bayar|cicil|lunasi|lunas)$/.test(sub)) {
      return 'Buat catat atau bayar utang/piutang, cukup chat biasa ke Numi ya ✨\nContoh: _Budi pinjam 150rb_, _aku pinjam ke Andi 500rb_, atau _Budi bayar 50rb_.';
    }

    if (/^(batal|cancel)$/.test(sub)) {
      const id = tokens[1] || '';
      const reason = tokens.slice(2).join(' ').trim();
      if (!id) return `Ketik ID catatannya ya, contoh: \`${cmdName} utang batal dbt_xxx salah catat\``;
      try {
        const res = debtsMod._cancelDebtCore(d.repos, id, reason, { type: 'owner', id: 'slack_slash' });
        return `Sip! Catatan *${res.counterparty}* (${money(res.principal_amount)}) sudah dibatalkan.`;
      } catch (err) {
        return `👀 ${errMsg(err)}`;
      }
    }

    // Read-only listing / search
    const view = debtsMod._buildDebtsView(d.repos, d.utils);
    const active = view.items.filter(x => x.status === 'open' || x.status === 'partial');
    const q = trimmed.toLowerCase();
    const filtered = active.filter(x => {
      if (scope === 'receivable' && x.debt_type !== 'receivable') return false;
      if (scope === 'payable' && x.debt_type !== 'payable') return false;
      if (q) return `${x.counterparty} ${x.description}`.toLowerCase().includes(q);
      return true;
    });

    const lines = [
      scope === 'receivable' ? '💰 *Piutang aktif*' : '📒 *Ringkasan Utang & Piutang*',
      `Piutang (orang berutang): *${money(view.summary.total_receivable_open)}* (${view.summary.open_receivable_count})` +
        (scope === 'receivable' ? '' : ` · Utang (kamu berutang): *${money(view.summary.total_payable_open)}* (${view.summary.open_payable_count})`)
    ];
    if (!filtered.length) {
      lines.push(q ? `Tidak ada catatan aktif untuk "${trimmed}".` : 'Belum ada utang/piutang aktif ✨');
    } else {
      filtered.slice(0, 12).forEach(x => {
        const tag = x.debt_type === 'receivable' ? 'Piutang' : 'Utang';
        const due = x.due_date ? ` · tempo ${_slashDateShort(x.due_date)}` : '';
        lines.push(`• [${tag}] *${x.counterparty}* — sisa *${money(x.remaining_amount)}* _(${x.description}${due})_ · \`${x.debt_id}\``);
      });
      if (filtered.length > 12) lines.push(`_…dan ${filtered.length - 12} catatan lagi di Dashboard._`);
    }
    return lines.join('\n');
  }
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { SlashCommandService, SLASH_HELP, slashHelp, slashMenuText, slashVersionLabel, SLASH_MENU_ROWS, DEFAULT_SLASH_COMMAND };
}
