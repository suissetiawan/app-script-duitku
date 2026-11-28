/**
 * Suis Finance Tracker - Slack slash command (/duit) router
 *
 * Read-only: no command creates, edits or deletes data. The Worker verifies the
 * Slack signature and the owner allowlist before signing the request to Apps
 * Script, and posts the answer back as an ephemeral message (only the owner sees it).
 */

const SLASH_HELP = [
  '*Perintah /duit*',
  '• `/duit hari` — pengeluaran hari ini per kategori dan batas harian',
  '• `/duit kemarin` — pengeluaran kemarin',
  '• `/duit minggu` — minggu ini (sejak Senin)',
  '• `/duit bulan` — bulan ini sampai hari ini, dibanding bulan lalu',
  '• `/duit bulan lalu` — ringkasan lengkap bulan lalu',
  '• `/duit anggaran` — sisa anggaran per kategori bulan ini',
  '• `/duit terakhir [jumlah]` — transaksi terakhir (maks 10)',
  '• `/duit review` — review & saran AI bulan ini (tersimpan, dipakai ulang)',
  '• `/duit review lalu` — review & saran AI bulan lalu',
  '• `/duit review baru` — buat ulang review (pakai kuota AI)',
  '',
  'Mencatat transaksi tetap lewat pesan biasa, misalnya _Makan siang 45rb pakai BCA_.'
].join('\n');

function _slashDeps() {
  const pick = (name, file, key) => {
    if (typeof globalThis !== 'undefined' && typeof globalThis[name] !== 'undefined') return globalThis[name];
    const mod = require(file);
    return key ? mod[key] : mod;
  };
  return {
    repos: (typeof Repositories !== 'undefined') ? Repositories : pick('Repositories', './Repositories.js', 'Repositories'),
    reports: (typeof ReportService !== 'undefined') ? ReportService : pick('ReportService', './ReportService.js', 'ReportService'),
    notifications: (typeof NotificationService !== 'undefined') ? NotificationService : pick('NotificationService', './NotificationService.js', 'NotificationService'),
    utils: (typeof Utils !== 'undefined') ? Utils : pick('Utils', './Utils.js')
  };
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

  /** Normalizes "Hari Ini", "today", "  bulan   lalu " → canonical words. */
  _parse(text) {
    const words = String(text || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
    return { cmd: words[0] || 'help', rest: words.slice(1) };
  },

  /** @returns {string} Slack mrkdwn text. Never throws for user input errors. */
  handle(input) {
    const d = SlashCommandService._d();
    const { cmd, rest } = SlashCommandService._parse(input && input.text);
    const today = d.reports.today();
    const month = today.slice(0, 7);
    const last = rest.some(w => w === 'lalu' || w === 'kemarin' || w === 'last');
    const fresh = rest.some(w => w === 'baru' || w === 'ulang' || w === 'new');

    switch (cmd) {
      case 'help': case 'bantuan': case 'tolong': case '?':
        return SLASH_HELP;
      case 'hari': case 'today': case 'hariini':
        return SlashCommandService.todayText(today);
      case 'kemarin': case 'yesterday':
        return d.notifications.buildDailyReport(SlashCommandService._yesterday(today));
      case 'minggu': case 'week': case 'pekan':
        return d.reports.weekText(today);
      case 'bulan': case 'month':
        return d.reports.formatMonthly(d.reports.monthlyFacts(last ? SlashCommandService._prevMonth(month) : month), null);
      case 'anggaran': case 'budget': case 'sisa':
        return SlashCommandService.budgetText(month);
      case 'terakhir': case 'last': case 'riwayat':
        return SlashCommandService.recentText(parseInt(rest[0], 10));
      case 'review': case 'analisis': case 'saran':
        return d.reports.buildMonthly(last ? SlashCommandService._prevMonth(month) : month, { withAi: true, fresh, source: 'slack' }).text;
      default:
        return `Perintah \`${cmd.slice(0, 20)}\` tidak dikenal.\n\n${SLASH_HELP}`;
    }
  },

  todayText(today) {
    const d = SlashCommandService._d();
    const money = (n) => d.utils.Money.formatIdr(n);
    const snap = d.reports.daySnapshot(today);
    const lines = [`💸 *Hari ini* — ${money(snap.total_expense)} keluar · ${snap.transaction_count} transaksi`];
    const spent = snap.categories.filter(c => c.amount > 0 || c.daily_limit > 0);
    if (!spent.length) {
      lines.push('Belum ada pengeluaran hari ini.');
    } else {
      spent.forEach(c => {
        if (c.daily_limit > 0) {
          const left = c.daily_limit - c.amount;
          const tail = c.is_over_limit ? `⚠️ lewat ${money(-left)}` : `sisa ${money(left)}`;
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
    const lines = [`🎯 *Anggaran ${f.month_label}* — sampai tanggal ${f.days_counted}`];
    if (!f.budgets.length) {
      lines.push('Belum ada anggaran bulan ini. Atur di dashboard → Pengaturan → Anggaran.');
      return lines.join('\n');
    }
    const daysLeft = Math.max(1, f.days_in_month - f.days_counted + (f.is_month_to_date ? 1 : 0));
    f.budgets.forEach(b => {
      const tail = b.is_over
        ? `⚠️ lewat ${money(-b.remaining)}`
        : `sisa ${money(b.remaining)}${f.is_month_to_date ? ` (±${money(Math.floor(b.remaining / daysLeft))}/hari)` : ''}`;
      lines.push(`• ${b.category_name} — ${b.used_pct}% · ${money(b.actual)} / ${money(b.planned)} · ${tail}`);
    });
    const planned = f.budgets.reduce((s, b) => s + b.planned, 0);
    const actual = f.budgets.reduce((s, b) => s + b.actual, 0);
    lines.push('', `Total kategori beranggaran: ${money(actual)} / ${money(planned)}`);
    return lines.join('\n');
  },

  recentText(n) {
    const d = SlashCommandService._d();
    const money = (v) => d.utils.Money.formatIdr(v);
    const count = Number.isInteger(n) && n > 0 ? Math.min(n, 10) : 5;
    const catById = {};
    d.repos.Categories.listAll().forEach(c => { catById[c.category_id] = c.category_name; });
    const accById = {};
    d.repos.Accounts.listAll().forEach(a => { accById[a.account_id] = a.account_name; });
    const rows = d.repos.Transactions.list({ status: 'confirmed' })
      .sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : String(b.created_at || '').localeCompare(String(a.created_at || ''))))
      .slice(0, count);
    if (!rows.length) return 'Belum ada transaksi.';
    const sign = (t) => (t.type === 'income' ? '+' : t.type === 'transfer' ? '⇄ ' : '−');
    return [`🧾 *${rows.length} transaksi terakhir*`].concat(rows.map(t => {
      const where = t.type === 'transfer'
        ? `${accById[t.account_id] || t.account_id} → ${accById[t.to_account_id] || t.to_account_id}`
        : `${catById[t.category_id] || t.category_id || '-'} · ${accById[t.account_id] || t.account_id || '-'}`;
      return `• ${String(t.date).slice(8)}/${String(t.date).slice(5, 7)} ${String(t.description || '').slice(0, 40)} — ${sign(t)}${money(Number(t.amount) || 0)} _(${where})_`;
    })).join('\n');
  }
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { SlashCommandService, SLASH_HELP };
}
