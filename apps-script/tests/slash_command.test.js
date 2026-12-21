/**
 * /duit slash command, the ApiHandler route, and the dashboard "today" + AI review
 * endpoints. Real repositories over an in-memory sheet and the real calculator.
 */
const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const Repos = require('../src/Repositories.js');
const FinancialCalculator = require('../src/FinancialCalculator.js');
const Utils = require('../src/Utils.js');
const AuthSecurity = require('../src/AuthSecurity.js');
const { ReportService } = require('../src/ReportService.js');
const { NotificationService } = require('../src/NotificationService.js');
const { SlashCommandService, SLASH_HELP, slashHelp } = require('../src/SlashCommandService.js');
const { ApiHandler } = require('../src/ApiHandler.js');
const DashboardService = require('../src/DashboardService.js');
const DebtService = require('../src/DebtService.js');
const { DashboardAuth } = require('../src/DashboardAuth.js');

const TODAY = '2026-11-28'; // Saturday
const HEADERS = ['transaction_id', 'date', 'type', 'category_id', 'amount', 'account_id', 'to_account_id', 'description', 'status', 'created_at'];

function sheet(headers, rows = []) {
  const data = [headers, ...rows];
  return {
    data,
    getDataRange: () => ({ getValues: () => data.map(r => r.slice()) }),
    getLastRow: () => data.length,
    getLastColumn: () => headers.length
  };
}

let sheets, repos, geminiCalls;
const add = (id, date, type, cat, amount, opts = {}) =>
  sheets.Transactions.data.push([id, date, type, cat, amount, opts.account || 'acc_bca', opts.to || '', opts.desc || id, opts.status || 'confirmed', `${date}T10:00:00Z`]);

beforeEach(() => {
  sheets = {
    Transactions: sheet(HEADERS),
    Categories: sheet(['category_id', 'category_name', 'category_type', 'is_active', 'daily_limit'], [
      ['cat_food', 'Makan', 'expense', true, 100000],
      ['cat_transport', 'Transport', 'expense', true, 0],
      ['cat_coffee', 'Kopi', 'expense', true, 30000],
      ['cat_salary', 'Gaji', 'income', true, 0]
    ]),
    Accounts: sheet(['account_id', 'account_name', 'is_active'], [['acc_bca', 'BCA', true], ['acc_cash', 'Cash', true]]),
    Budgets: sheet(['budget_id', 'month', 'category_id', 'planned_amount'], [['b1', '2026-11', 'cat_food', 1000000]]),
    Settings: sheet(['setting_key', 'setting_value', 'description', 'updated_at'])
  };
  const adapter = { getSheetByName: (n) => sheets[n] };
  let debts, debtPayments;
  debts = [];
  debtPayments = [];
  repos = {
    Transactions: new Repos.TransactionRepository({ sheetAdapter: adapter }),
    Categories: new Repos.CategoryRepository({ sheetAdapter: adapter }),
    Accounts: new Repos.AccountRepository({ sheetAdapter: adapter }),
    Budgets: new Repos.BudgetRepository({ sheetAdapter: adapter }),
    Settings: new Repos.SettingsRepository({ sheetAdapter: adapter }),
    Debts: {
      listAll: () => debts.map(d => Object.assign({}, d)),
      findById: (id) => debts.find(d => d.debt_id === id) || null,
      insert: (d) => { debts.push(Object.assign({}, d)); return d; },
      update: (id, updates) => {
        const d = debts.find(x => x.debt_id === id);
        if (!d) throw new Error(`NOT_FOUND: ${id}`);
        Object.assign(d, updates);
        return Object.assign({}, d);
      }
    },
    DebtPayments: {
      listAll: () => debtPayments.map(p => Object.assign({}, p)),
      listByDebtId: (id) => debtPayments.filter(p => p.debt_id === id).map(p => Object.assign({}, p)),
      insert: (p) => { debtPayments.push(Object.assign({}, p)); return p; }
    }
  };
  geminiCalls = [];
  ReportService.deps = {
    repos, calc: FinancialCalculator, utils: Utils, cache: null, dataVersion: () => '1', today: () => TODAY,
    gemini: () => ({ generateReview: (f) => { geminiCalls.push(f); return { summary: 'Oke.', highlights: [], suggestions: ['Kurangi kopi'] }; } })
  };
  NotificationService.deps = { repos, calc: FinancialCalculator, utils: Utils, reports: ReportService, today: () => TODAY };
  SlashCommandService.deps = { repos, reports: ReportService, notifications: NotificationService, debts: DebtService, utils: Utils };
});

afterEach(() => {
  ReportService.deps = null;
  NotificationService.deps = null;
  SlashCommandService.deps = null;
});

const run = (text) => SlashCommandService.handle({ text });

describe('/numi', () => {
  test('empty, help and unknown commands show the help', () => {
    assert.equal(run(''), SLASH_HELP);
    assert.equal(run('bantuan'), SLASH_HELP);
    assert.match(SLASH_HELP, /`\/numi hari`/);
    const unknown = run('hapus semua');
    assert.match(unknown, /`hapus` belum aku kenal/);
    assert.match(unknown, /\/numi hari/);
  });

  test('brand vocabulary: insight = review, tambah explains chat recording, budget = anggaran', () => {
    add('a', '2026-11-10', 'expense', 'cat_food', 50000);
    assert.match(run('insight'), /💡 \*Saran\*/);
    assert.match(run('tambah'), /cukup chat biasa ke Numi/);
    assert.equal(run('budget'), run('anggaran'));
  });

  test('help and review footer use the command name the owner typed', () => {
    const help = SlashCommandService.handle({ text: '', name: '/numi-staging' });
    assert.equal(help, slashHelp('/numi-staging'));
    assert.match(help, /`\/numi-staging budget`/);
    assert.doesNotMatch(help, /`\/numi hari`/);
    // A malformed name falls back to /numi instead of being echoed.
    assert.match(SlashCommandService.handle({ text: '', name: '<!channel>' }), /`\/numi hari`/);
  });

  test('hari: today per category with daily-limit headroom; reversed, transfers and other days excluded', () => {
    add('a', TODAY, 'expense', 'cat_food', 70000);
    add('b', TODAY, 'expense', 'cat_coffee', 45000);
    add('c', TODAY, 'expense', 'cat_transport', 20000);
    add('d', TODAY, 'transfer', '', 500000, { to: 'acc_cash' });
    add('e', TODAY, 'expense', 'cat_food', 999000, { status: 'reversed' });
    add('f', '2026-11-27', 'expense', 'cat_food', 50000);
    const text = run('Hari ini');
    assert.match(text, /Hari ini\* — Rp135\.000 keluar · 4 transaksi/);
    assert.match(text, /• Makan — Rp70\.000 \/ Rp100\.000 · sisa Rp30\.000/);
    assert.match(text, /• Kopi — Rp45\.000 \/ Rp30\.000 · 👀 lewat Rp15\.000/);
    assert.match(text, /• Transport — Rp20\.000$/m);
    assert.doesNotMatch(text, /999/);
  });

  test('hari with nothing spent still lists limits so the owner sees today\'s headroom', () => {
    const text = run('hari');
    assert.match(text, /Rp0 keluar/);
    assert.match(text, /• Makan — Rp0 \/ Rp100\.000 · sisa Rp100\.000/);
  });

  test('kemarin, minggu, bulan, bulan lalu', () => {
    add('a', '2026-11-27', 'expense', 'cat_food', 50000);
    add('b', '2026-11-23', 'expense', 'cat_food', 10000); // Monday of this week
    add('c', '2026-11-22', 'expense', 'cat_food', 7000);  // Sunday: previous week
    add('d', '2026-10-15', 'expense', 'cat_transport', 80000);
    assert.match(run('kemarin'), /ringkasan uangmu — \*Jumat, 27 Nov 2026\*[\s\S]*Rp50\.000/);
    const week = run('minggu');
    assert.match(week, /sejak Senin 23\/11/);
    assert.match(week, /Pengeluaran: \*Rp60\.000\*/);
    assert.match(run('bulan'), /November 2026\* — sampai tanggal 28[\s\S]*Rp67\.000/);
    assert.match(run('bulan lalu'), /Rekap bulanan — Oktober 2026[\s\S]*Transport — Rp80\.000/);
    assert.equal(geminiCalls.length, 0, 'summaries never call the AI');
  });

  test('anggaran: used %, remaining and per-day allowance for the rest of the month', () => {
    add('a', '2026-11-10', 'expense', 'cat_food', 610000);
    const text = run('anggaran');
    assert.match(text, /Makan — 61% · Rp610\.000 \/ Rp1\.000\.000 · sisa Rp390\.000 \(±Rp130\.000\/hari\)/);
    sheets.Budgets.data.length = 1;
    assert.match(run('anggaran'), /Belum ada anggaran/);
  });

  test('terakhir: newest confirmed first, capped at 10', () => {
    for (let i = 1; i <= 12; i++) add(`t${i}`, `2026-11-${String(i).padStart(2, '0')}`, 'expense', 'cat_food', 1000 * i, { desc: `item ${i}` });
    add('rev', '2026-11-20', 'expense', 'cat_food', 5, { status: 'reversed', desc: 'batal' });
    add('tr', '2026-11-13', 'transfer', '', 300000, { to: 'acc_cash', desc: 'pindah' });
    const text = run('terakhir 3');
    assert.match(text, /3 transaksi terakhir/);
    assert.match(text.split('\n')[1], /13\/11 pindah — ⇄ Rp300\.000 _\(BCA → Cash\)_/);
    assert.match(text.split('\n')[2], /12\/11 item 12 — −Rp12\.000 _\(Makan · BCA\)_/);
    assert.doesNotMatch(text, /batal/);
    assert.equal(run('terakhir 50').split('\n').length, 11);
    assert.equal(run('terakhir').split('\n').length, 6);
  });

  test('review is reused from the sheet; "review baru" regenerates', () => {
    sheets.AiReviews = sheet(['review_id', 'month', 'scope', 'days_counted', 'summary', 'highlights_json', 'suggestions_json', 'source', 'generated_at']);
    sheets.AiReviews.appendRow = (r) => sheets.AiReviews.data.push(r);
    sheets.AiReviews.getRange = (row, col, nr, nc) => ({
      getValues: () => sheets.AiReviews.data.slice(row - 1, row - 1 + nr).map(r => r.slice(col - 1, col - 1 + nc)),
      setValues: (v) => { sheets.AiReviews.data[row - 1] = v[0].slice(); }
    });
    repos.AiReviews = new Repos.AiReviewRepository({ sheetAdapter: { getSheetByName: (n) => sheets[n] } });
    add('a', '2026-11-10', 'expense', 'cat_food', 50000);
    run('review');
    assert.match(run('review'), /tersimpan/);
    assert.equal(geminiCalls.length, 1);
    run('review baru');
    assert.equal(geminiCalls.length, 2);
    assert.equal(sheets.AiReviews.data[1][7], 'slack');
  });

  test('review uses the AI over aggregates; review lalu targets last month', () => {
    add('a', '2026-11-10', 'expense', 'cat_food', 50000);
    add('b', '2026-10-10', 'expense', 'cat_food', 40000);
    assert.match(run('review'), /💡 \*Saran\*\n1\. Kurangi kopi/);
    assert.match(run('review lalu'), /Oktober 2026/);
    assert.equal(geminiCalls.length, 2);
  });

  test('cari: searches confirmed transactions across description, category and account', () => {
    add('a', '2026-11-10', 'expense', 'cat_coffee', 22000, { desc: 'Kopi susu gula aren', account: 'acc_bca' });
    add('b', '2026-11-11', 'expense', 'cat_food', 35000, { desc: 'Nasi padang', account: 'acc_cash' });
    add('c', '2026-11-12', 'expense', 'cat_coffee', 99000, { desc: 'Kopi batal', status: 'reversed' });
    const hit = run('cari kopi');
    assert.match(hit, /Hasil "kopi"\* — 1 transaksi · Total pengeluaran: \*Rp22\.000\*/);
    assert.match(hit, /Kopi susu gula aren/);
    assert.doesNotMatch(hit, /Kopi batal/);
    assert.match(run('cari boba'), /Tidak ada transaksi/);
    assert.match(run('cari'), /Contoh: `\/numi cari kopi`/);
  });

  test('kategori: lists period categories or drills down into one category', () => {
    add('a', '2026-11-10', 'expense', 'cat_food', 250000, { desc: 'Makan siang' });
    add('b', '2026-11-12', 'expense', 'cat_transport', 50000, { desc: 'Gojek' });
    const all = run('kategori');
    assert.match(all, /Per kategori — November 2026/);
    assert.match(all, /Makan — \*Rp250\.000\*/);
    const drill = run('kategori makan');
    assert.match(drill, /🏷️ \*Makan\* — November 2026/);
    assert.match(drill, /Total keluar: \*Rp250\.000\*/);
    assert.match(drill, /Anggaran: 25%/);
    assert.match(drill, /Makan siang/);
    assert.match(run('kategori hiburan'), /belum ketemu/);
  });

  test('rekening: lists per-account spending or drills down into one account', () => {
    add('a', '2026-11-10', 'expense', 'cat_food', 120000, { desc: 'Makan BCA', account: 'acc_bca' });
    add('b', '2026-11-11', 'income', 'cat_salary', 5000000, { desc: 'Gaji', account: 'acc_bca' });
    add('c', '2026-11-12', 'expense', 'cat_transport', 30000, { desc: 'Parkir', account: 'acc_cash' });
    const summary = run('rekening');
    assert.match(summary, /Per rekening — November 2026/);
    assert.match(summary, /BCA — \*Rp120\.000\* \(80%\)/);
    assert.match(summary, /Cash — \*Rp30\.000\* \(20%\)/);
    const drill = run('rekening bca');
    assert.match(drill, /🏦 \*BCA\* — November 2026/);
    assert.match(drill, /Keluar: \*Rp120\.000\* · Masuk: Rp5\.000\.000 · 2 transaksi/);
    assert.match(drill, /Makan BCA/);
  });

  test('jatah / pace: shows period progress, safe daily allowance and fast-pacing categories', () => {
    add('a', '2026-11-10', 'expense', 'cat_food', 950000, { desc: 'Makan' });
    const pace = run('jatah');
    assert.match(pace, /Pace November 2026/);
    assert.match(pace, /Hari ke-28 dari 30 \(93% periode · sisa 3 hari\)/);
    assert.match(pace, /Anggaran terpakai: \*95%\* \(Rp950\.000 \/ Rp1\.000\.000\)/);
    assert.match(pace, /Jatah aman: \*Rp16\.666\/hari\*/);
  });

  test('interactive menu: /numi and help return button rows instead of the long list', () => {
    const out = SlashCommandService.handleWithButtons({ text: '' });
    assert.match(out.text, /Mau lihat apa\?/);
    assert.match(out.text, /`\/numi cari <kata>`/);
    assert.doesNotMatch(out.text, /`\/numi hari` —/);
    const values = out.commands.flat().map(b => b.value);
    ['hari', 'bulan', 'anggaran', 'kopi', 'tagihan', 'utang', 'piutang', 'review', 'batal', 'link'].forEach(v => assert.ok(values.includes(v), v));
    assert.deepEqual(SlashCommandService.handleWithButtons({ text: 'bantuan' }), out);
  });

  test('versi: shows the release tag only, never junk, and the menu footer carries it', () => {
    assert.equal(SlashCommandService.handle({ text: 'versi', app_version: 'v1.7.0 (99a2af8)' }), '🏷️ *Numi v1.7.0*');
    assert.equal(SlashCommandService.handle({ text: 'version', app_version: 'staging main@99a2af8-dirty' }), '🏷️ *Numi staging main@99a2af8-dirty*');
    assert.match(SlashCommandService.handle({ text: 'versi' }), /Versi belum diketahui/);
    assert.match(SlashCommandService.handle({ text: 'versi', app_version: '<script>*bad*' }), /Versi belum diketahui/);
    assert.match(SlashCommandService.handleWithButtons({ text: '', app_version: 'v1.7.0 (99a2af8)' }).text, /_Numi v1\.7\.0_$/);
    assert.doesNotMatch(SlashCommandService.handleWithButtons({ text: '' }).text, /_Numi v/);
  });

  test('interactive menu: every button runs a real command and none of them is "unknown"', () => {
    const { SLASH_MENU_ROWS } = require('../src/SlashCommandService.js');
    SLASH_MENU_ROWS.flat().forEach(b => {
      assert.ok(b.label.length <= 40 && /^[\p{L}\p{N} _?-]{1,60}$/u.test(b.value), b.value);
      let out = '';
      try { out = run(b.value); } catch (e) { /* a dependency this test harness does not stub: still a known command */ }
      assert.doesNotMatch(out, /belum aku kenal/, b.value);
    });
  });

  test('interactive menu: unknown commands keep the message and show the menu; answers get "← Menu"', () => {
    const unknown = SlashCommandService.handleWithButtons({ text: 'ngawur' });
    assert.match(unknown.text, /belum aku kenal/);
    assert.match(unknown.text, /Mau lihat apa\?/);
    assert.ok(unknown.commands.length > 1);

    const day = SlashCommandService.handleWithButtons({ text: 'hari' });
    assert.equal(day.text, run('hari'));
    assert.deepEqual(day.commands, [[{ label: '← Menu', value: 'help' }]]);
  });

  test('interactive menu: batal previews with a confirm button that carries the id, not a typed command', () => {
    add('txn_9', '2026-11-28', 'expense', 'cat_coffee', 18000, { desc: 'Kopi doble' });
    const out = SlashCommandService.handleWithButtons({ text: 'batal' });
    assert.match(out.text, /Batalkan transaksi terakhir\?/);
    assert.doesNotMatch(out.text, /Ketik/);
    assert.deepEqual(out.commands, [[{ label: '✅ Ya, batalkan', value: 'batal txn_9' }, { label: 'Tidak jadi', value: 'help' }]]);
    // The button does not reverse anything by itself: only the confirm value does.
    const reversed = [];
    SlashCommandService.handleWithButtons({ text: 'batal', reverseTransaction: (id) => reversed.push(id) });
    assert.deepEqual(reversed, []);
    SlashCommandService.handleWithButtons({ text: 'batal txn_9', reverseTransaction: (id) => reversed.push(id) });
    assert.deepEqual(reversed, ['txn_9']);
  });

  test('interactive menu: with nothing to cancel there is no confirm pair', () => {
    const out = SlashCommandService.handleWithButtons({ text: 'batal' });
    assert.match(out.text, /Belum ada transaksi aktif/);
    assert.deepEqual(out.commands, [[{ label: '← Menu', value: 'help' }]]);
  });

  test('batal: previews latest transaction when empty, and reverses when confirmed with ID or terakhir', () => {
    add('txn_1', '2026-11-27', 'expense', 'cat_food', 45000, { desc: 'Salah ketik' });
    add('txn_2', '2026-11-28', 'expense', 'cat_coffee', 18000, { desc: 'Kopi doble' });
    const preview = run('batal');
    assert.match(preview, /Batalkan transaksi terakhir\?/);
    assert.match(preview, /ID: `txn_2`/);
    assert.match(preview, /\/numi batal txn_2/);

    const reversed = [];
    const res = SlashCommandService.handle({
      text: 'batal txn_2 salah nominal',
      reverseTransaction: (id, reason) => { reversed.push({ id, reason }); }
    });
    assert.deepEqual(reversed, [{ id: 'txn_2', reason: 'salah nominal' }]);
    assert.match(res, /Sip! Transaksi sudah dibatalkan ✨/);
    assert.match(res, /Kopi doble/);
    assert.match(res, /Alasan: salah nominal/);

    const resLast = SlashCommandService.handle({
      text: 'batal terakhir',
      reverseTransaction: (id, reason) => { reversed.push({ id, reason }); }
    });
    assert.equal(reversed[1].id, 'txn_2');
    assert.match(resLast, /Dibatalkan melalui \/numi batal/);
  });

  test('link: returns dashboard URL when configured', () => {
    assert.match(SlashCommandService.handle({ text: 'link', dashboard_url: 'https://numi.pages.dev' }), /https:\/\/numi\.pages\.dev/);
    assert.match(SlashCommandService.handle({ text: 'dashboard' }), /belum diatur/);
  });

  test('utang & piutang: read list/search, cancel by id, and write subcommands guide to natural chat', () => {
    assert.match(run('utang'), /Belum ada utang\/piutang aktif/);
    assert.match(run('tambah bakso 35rb pakai BCA'), /cukup chat biasa ke Numi/);
    assert.match(run('utang tambah Budi 150rb talangin makan'), /cukup chat biasa ke Numi/);
    assert.match(run('utang bayar Budi 50rb'), /cukup chat biasa ke Numi/);
    assert.match(run('lunas Budi'), /cukup chat biasa ke Numi/);

    const { repos, utils, debts } = SlashCommandService._d();
    const d1 = debts._createDebtCore(repos, utils, {
      debt_type: 'receivable',
      counterparty: 'Budi',
      principal_amount: 150000,
      description: 'Talangin makan'
    }, { type: 'owner', id: 'test' });
    debts._createDebtCore(repos, utils, {
      debt_type: 'payable',
      counterparty: 'Andi',
      principal_amount: 500000,
      description: 'Pinjaman'
    }, { type: 'owner', id: 'test' });

    const listAll = run('utang');
    assert.match(listAll, /Piutang \(orang berutang\): \*Rp150\.000\* \(1\)/);
    assert.match(listAll, /Utang \(kamu berutang\): \*Rp500\.000\* \(1\)/);

    const listRec = run('piutang');
    assert.match(listRec, /Budi/);
    assert.doesNotMatch(listRec, /Andi/);

    const filtered = run('utang Budi');
    assert.match(filtered, /Budi/);
    assert.doesNotMatch(filtered, /Andi/);

    assert.match(run('utang batal'), /Ketik ID catatannya ya/);
    const cancelled = run(`utang batal ${d1.debt_id} salah catat`);
    assert.match(cancelled, /Catatan \*Budi\* \(Rp150\.000\) sudah dibatalkan/);
    assert.match(run('piutang'), /Belum ada utang\/piutang aktif/);
  });
});

describe('ApiHandler slashCommand action', () => {
  const secret = 'gw-secret';
  const handler = (slash) => {
    const h = new ApiHandler({ repositories: {}, gemini: {}, transactionService: {}, notifications: null, slashCommands: slash });
    h.getSharedSecret = () => secret;
    return h;
  };
  const signed = (payload, key = secret) => JSON.stringify(AuthSecurity.signEnvelope(payload, key, 'corr_slash'));

  test('signed command returns the reply text', () => {
    const res = handler({ handle: ({ text }) => `ok:${text}` }).handlePost(signed({ action: 'slashCommand', command: { text: 'hari' } }));
    assert.equal(res.success, true);
    assert.deepEqual(res.data.reply, { type: 'slash_command', text: 'ok:hari' });
  });

  test('a service with buttons returns them as reply.commands', () => {
    const rows = [[{ label: '← Menu', value: 'help' }]];
    const res = handler({ handleWithButtons: ({ text }) => ({ text: `ok:${text}`, commands: rows }), handle: () => 'plain' })
      .handlePost(signed({ action: 'slashCommand', command: { text: 'hari' } }));
    assert.deepEqual(res.data.reply, { type: 'slash_command', text: 'ok:hari', commands: rows });
  });

  test('bad signature, oversized or missing text are rejected without running the command', () => {
    let ran = false;
    const h = handler({ handle: () => { ran = true; return 'x'; } });
    assert.equal(h.handlePost(signed({ action: 'slashCommand', command: { text: 'hari' } }, 'wrong')).error.code, 'INVALID_SIGNATURE');
    assert.equal(h.handlePost(signed({ action: 'slashCommand', command: { text: 'x'.repeat(201) } })).error.code, 'INVALID_COMMAND');
    assert.equal(h.handlePost(signed({ action: 'slashCommand' })).error.code, 'INVALID_COMMAND');
    assert.equal(ran, false);
  });

  test('a failing command returns a friendly error, not the internal message', () => {
    const res = handler({ handle: () => { throw new Error('Sheet tab "Transactions" not found'); } })
      .handlePost(signed({ action: 'slashCommand', command: { text: 'hari' } }));
    assert.equal(res.success, false);
    assert.equal(res.error.code, 'COMMAND_FAILED');
    assert.doesNotMatch(res.error.message, /Sheet tab/);
  });

  test('tambah <teks> via signed slashCommand returns natural-chat hint without invoking Gemini', () => {
    let geminiCalled = false;
    const h = new ApiHandler({
      repositories: {},
      gemini: { extractFromText: () => { geminiCalled = true; return {}; } },
      transactionService: {},
      notifications: null,
      slashCommands: SlashCommandService
    });
    h.getSharedSecret = () => secret;
    const res = h.handlePost(signed({
      action: 'slashCommand',
      command: { text: 'tambah bakso 35rb pakai BCA', name: '/numi', trigger_id: 'trig1' }
    }));
    assert.equal(res.success, true);
    assert.equal(geminiCalled, false);
    assert.match(res.data.reply.text, /cukup chat biasa ke Numi/);
  });
});

describe('Dashboard: today card and AI review', () => {
  let token;
  beforeEach(() => {
    let secret = null;
    DashboardAuth.deps = {
      config: { get: (n) => (n === 'DASHBOARD_PIN' ? '480913' : null) }, auth: AuthSecurity, cache: null,
      getSecret: () => secret, setSecret: (v) => { secret = v; }, setPin: () => {}, randomHex: () => 'f'.repeat(64)
    };
    token = DashboardAuth.login('480913').token;
    DashboardService.setRepositories(repos);
    DashboardService.OverviewCache.cache = null;
  });
  afterEach(() => {
    DashboardAuth.deps = null;
    DashboardService.setRepositories(null);
    DashboardService.OverviewCache.cache = undefined;
  });

  test('overview includes today even when another month is selected', () => {
    add('a', TODAY, 'expense', 'cat_food', 120000);
    add('b', '2026-10-01', 'expense', 'cat_food', 5000);
    const res = DashboardService.getOverview(token, { month: '2026-10' });
    assert.equal(res.month, '2026-10');
    assert.equal(res.transactions.items.length, 1);
    assert.equal(res.today.date, TODAY);
    assert.equal(res.today.total_expense, 120000);
    const food = res.today.categories.find(c => c.category_id === 'cat_food');
    assert.deepEqual([food.amount, food.daily_limit, food.is_over_limit], [120000, 100000, true]);
  });

  test('getMonthlyReview saved_only never calls the AI', () => {
    add('a', TODAY, 'expense', 'cat_food', 120000);
    assert.deepEqual(DashboardService.getMonthlyReview(token, { month: '2026-11', saved_only: true }), { month: '2026-11', review: null });
    assert.equal(geminiCalls.length, 0);
  });

  test('getMonthlyReview requires a session and maps AI failures to a friendly error', () => {
    add('a', TODAY, 'expense', 'cat_food', 120000);
    assert.throws(() => DashboardService.getMonthlyReview('bad', { month: '2026-11' }), /UNAUTHORIZED/);
    const ok = DashboardService.getMonthlyReview(token, { month: '2026-11' });
    assert.equal(ok.is_month_to_date, true);
    assert.deepEqual(ok.review.suggestions, ['Kurangi kopi']);
    ReportService.deps.gemini = () => ({ generateReview: () => { throw new Error('Gemini API error (HTTP 429) key=abc'); } });
    assert.throws(() => DashboardService.getMonthlyReview(token, { month: '2026-11', fresh: true }), (e) => /AI_UNAVAILABLE: Kuota/.test(e.message) && !/key=abc/.test(e.message));
  });
});

describe('Dashboard: Laporan page (getReport)', () => {
  let token;
  beforeEach(() => {
    let secret = null;
    DashboardAuth.deps = {
      config: { get: (n) => (n === 'DASHBOARD_PIN' ? '480913' : null) }, auth: AuthSecurity, cache: null,
      getSecret: () => secret, setSecret: (v) => { secret = v; }, setPin: () => {}, randomHex: () => 'f'.repeat(64)
    };
    token = DashboardAuth.login('480913').token;
  });
  afterEach(() => { DashboardAuth.deps = null; });

  test('same numbers as /duit for today, yesterday, week and month', () => {
    add('a', TODAY, 'expense', 'cat_food', 70000);
    add('b', '2026-11-27', 'expense', 'cat_coffee', 40000);
    add('c', '2026-11-23', 'expense', 'cat_transport', 10000); // Monday
    add('d', '2026-11-22', 'expense', 'cat_food', 7000);       // previous week
    add('e', '2026-10-05', 'expense', 'cat_food', 90000);
    const today = DashboardService.getReport(token, { period: 'today' });
    assert.equal(today.kind, 'day');
    assert.equal(today.total_expense, 70000);
    assert.equal(DashboardService.getReport(token, { period: 'yesterday' }).date, '2026-11-27');
    const week = DashboardService.getReport(token, { period: 'week' });
    assert.deepEqual([week.kind, week.from, week.to, week.total_expense], ['period', '2026-11-23', TODAY, 120000]);
    assert.equal(week.categories[0].category_name, 'Makan');
    assert.match(run('minggu'), /Rp120\.000/);
    const oct = DashboardService.getReport(token, { period: 'month', month: '2026-10' });
    assert.deepEqual([oct.kind, oct.month, oct.total_expense, oct.is_month_to_date], ['month', '2026-10', 90000, false]);
  });

  test('future or malformed month falls back to this month; unknown period and no session are rejected', () => {
    assert.equal(DashboardService.getReport(token, { period: 'month', month: '2027-05' }).month, '2026-11');
    assert.equal(DashboardService.getReport(token, { period: 'month', month: 'x' }).month, '2026-11');
    assert.throws(() => DashboardService.getReport(token, { period: 'year' }), /INVALID_PERIOD/);
    assert.throws(() => DashboardService.getReport('bad', { period: 'today' }), /UNAUTHORIZED/);
  });
});
