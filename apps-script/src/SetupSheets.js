/**
 * Numi - Database Initializer
 * Creates all tabs, headers, and seed data as specified in DATABASE_SCHEMA.md.
 */

function setupDatabaseSchema() {
  const ss = getFinanceSpreadsheet(); // defined in Repositories.js

  const SCHEMA = [
    {
      name: 'Transactions',
      headers: [
        'transaction_id', 'date', 'type', 'category_id', 'amount',
        'account_id', 'to_account_id', 'description', 'merchant_name',
        'source_channel', 'source_event_id', 'source_message_id',
        'receipt_file_id', 'status', 'confidence', 'created_at',
        'updated_at', 'reversed_by_transaction_id', 'notes'
      ]
    },
    {
      name: 'Accounts',
      headers: [
        'account_id', 'account_name', 'account_type', 'account_group',
        'institution', 'is_active', 'display_order', 'created_at', 'updated_at',
        'aliases', 'ai_notes', 'statement_day', 'due_day', 'opening_balance', 'card_style', 'statement_check', 'installments'
      ],
      seeds: [
        ['acc_cash', 'Cash', 'cash', 'Cash & Equivalents', 'Cash', true, 1, new Date().toISOString(), new Date().toISOString(), 'tunai,cash,uang cash,cash di dompet', ''],
        ['acc_bca_debit', 'BCA Debit', 'bank', 'Bank Accounts', 'BCA', true, 2, new Date().toISOString(), new Date().toISOString(), 'bca,debit bca,kartu debit bca,m-bca,mbca,qris bca', ''],
        ['acc_bri_debit', 'BRI Debit', 'bank', 'Bank Accounts', 'BRI', true, 3, new Date().toISOString(), new Date().toISOString(), 'bri,debit bri,brimo,qris bri', ''],
        ['acc_gopay', 'GoPay', 'ewallet', 'E-Wallets', 'GoTo', true, 4, new Date().toISOString(), new Date().toISOString(), 'gopay,go-pay,gojek pay', ''],
        ['acc_ovo', 'OVO', 'ewallet', 'E-Wallets', 'OVO', true, 5, new Date().toISOString(), new Date().toISOString(), 'ovo', '']
      ]
    },
    {
      name: 'Categories',
      headers: [
        'category_id', 'category_name', 'category_type', 'parent_category_id',
        'monthly_budget_default', 'keywords', 'is_active', 'created_at', 'updated_at',
        'ai_notes', 'daily_limit', 'budget_account_id'
      ],
      seeds: [
        // Expense categories
        ['cat_food', 'Food & Beverage', 'expense', '', 0, 'makan,minum,kopi,resto,snack', true, new Date().toISOString(), new Date().toISOString(), '', 0],
        ['cat_transport', 'Transportation', 'expense', '', 0, 'bensin,parkir,tol,gojek,grab', true, new Date().toISOString(), new Date().toISOString(), '', 0],
        ['cat_shopping', 'Shopping', 'expense', '', 0, 'belanja,baju,elektronik', true, new Date().toISOString(), new Date().toISOString(), '', 0],
        ['cat_entertainment', 'Entertainment', 'expense', '', 0, 'nonton,game,hiburan', true, new Date().toISOString(), new Date().toISOString(), '', 0],
        ['cat_housing', 'Housing', 'expense', '', 0, 'sewa,kost,rumah', true, new Date().toISOString(), new Date().toISOString(), '', 0],
        ['cat_utilities', 'Utilities', 'expense', '', 0, 'listrik,air,wifi,pulsa', true, new Date().toISOString(), new Date().toISOString(), '', 0],
        ['cat_education', 'Education', 'expense', '', 0, 'buku,kursus,seminar', true, new Date().toISOString(), new Date().toISOString(), '', 0],
        ['cat_health', 'Health', 'expense', '', 0, 'obat,dokter,klinik', true, new Date().toISOString(), new Date().toISOString(), '', 0],
        ['cat_family', 'Family', 'expense', '', 0, 'orang tua,anak,keluarga', true, new Date().toISOString(), new Date().toISOString(), '', 0],
        ['cat_installments', 'Installments', 'expense', '', 0, 'cicilan,kredit', true, new Date().toISOString(), new Date().toISOString(), '', 0],
        ['cat_other_expense', 'Other', 'expense', '', 0, 'lain-lain', true, new Date().toISOString(), new Date().toISOString(), '', 0],
        // Income categories
        ['cat_salary', 'Salary', 'income', '', 0, 'gaji,payroll', true, new Date().toISOString(), new Date().toISOString(), '', 0],
        ['cat_freelance', 'Freelance', 'income', '', 0, 'proyek,side-job', true, new Date().toISOString(), new Date().toISOString(), '', 0],
        ['cat_business', 'Business', 'income', '', 0, 'omzet,penjualan', true, new Date().toISOString(), new Date().toISOString(), '', 0],
        ['cat_investment', 'Investment Return', 'income', '', 0, 'dividen,bunga', true, new Date().toISOString(), new Date().toISOString(), '', 0],
        ['cat_other_income', 'Other Income', 'income', '', 0, 'pendapatan lain', true, new Date().toISOString(), new Date().toISOString(), '', 0]
      ]
    },
    {
      name: 'Budgets',
      headers: [
        'budget_id', 'month', 'category_id', 'planned_amount',
        'created_at', 'updated_at'
      ]
    },
    {
      name: 'Goals',
      headers: [
        'goal_id', 'goal_name', 'target_amount', 'current_amount',
        'target_date', 'linked_account_id', 'status', 'created_at', 'updated_at'
      ]
    },
    {
      name: 'Settings',
      headers: ['setting_key', 'setting_value', 'description', 'updated_at'],
      seeds: [
        ['timezone', 'Asia/Jakarta', 'System default timezone', new Date().toISOString()],
        ['currency', 'IDR', 'System currency', new Date().toISOString()],
        ['auto_save_enabled', 'TRUE', 'Auto-save eligible transactions', new Date().toISOString()],
        ['ai_auto_save_threshold', '0.90', 'Minimum AI confidence for auto-save', new Date().toISOString()],
        ['pending_clarification_ttl_hours', '24', 'Hours before pending clarification expires', new Date().toISOString()],
        ['receipt_storage_enabled', 'TRUE', 'Store receipt files in Google Drive', new Date().toISOString()],
        ['report_enabled', 'FALSE', 'Kirim laporan harian', new Date().toISOString()],
        ['report_time', "'21:00", 'Jam laporan harian (HH:MM, WIB)', new Date().toISOString()],
        ['report_day', 'today', 'Periode laporan: today atau yesterday', new Date().toISOString()],
        ['alerts_enabled', 'TRUE', 'Kirim alert saat batas harian kategori terlampaui', new Date().toISOString()],
        ['notify_channel', 'slack', 'Channel notifikasi (slack)', new Date().toISOString()],
        ['notify_target', '', 'ID channel Slack tujuan laporan & alert', new Date().toISOString()],
        ['monthly_enabled', 'FALSE', 'Kirim laporan bulanan (bulan sebelumnya)', new Date().toISOString()],
        ['monthly_day', "'1", 'Tanggal kirim laporan bulanan (1-28)', new Date().toISOString()],
        ['monthly_time', "'08:00", 'Jam laporan bulanan (HH:00, WIB)', new Date().toISOString()],
        ['monthly_ai', 'TRUE', 'Sertakan review dan saran AI di laporan bulanan', new Date().toISOString()],
        ['period_mode', 'monthly', 'Mode periode monitoring: monthly atau payday', new Date().toISOString()],
        ['payday_day', "'25", 'Tanggal gajian (1-31) untuk mode payday', new Date().toISOString()],
        ['coffee_daily_budget', "'0", 'Budget kopi harian (rupiah, 0 = tanpa budget)', new Date().toISOString()]
      ]
    },
    {
      name: 'ProcessedEvents',
      headers: [
        'event_key', 'event_id', 'channel', 'user_id', 'status',
        'transaction_ids', 'correlation_id', 'retry_count',
        'last_error_code', 'received_at', 'processed_at'
      ]
    },
    {
      name: 'PendingClarifications',
      headers: [
        'pending_id', 'event_key', 'channel', 'user_id', 'conversation_id',
        'candidate_json', 'question', 'status', 'expires_at',
        'created_at', 'updated_at'
      ]
    },
    {
      name: 'AuditLogs',
      headers: [
        'audit_id', 'entity_type', 'entity_id', 'action', 'actor_type',
        'actor_id', 'before_json', 'after_json', 'correlation_id', 'created_at'
      ]
    },
    {
      name: 'AiReviews',
      headers: [
        'review_id', 'month', 'scope', 'days_counted', 'summary',
        'highlights_json', 'suggestions_json', 'source', 'generated_at'
      ]
    },
    {
      name: 'ReceiptFiles',
      headers: [
        'receipt_file_id', 'drive_file_id', 'mime_type', 'original_name',
        'transaction_id', 'uploaded_at'
      ]
    },
    {
      name: 'Debts',
      headers: [
        'debt_id', 'debt_type', 'counterparty', 'description',
        'principal_amount', 'paid_amount', 'remaining_amount',
        'due_date', 'status', 'notes', 'created_at', 'updated_at', 'request_id'
      ]
    },
    {
      name: 'DebtPayments',
      headers: [
        'payment_id', 'debt_id', 'date', 'amount', 'notes', 'status', 'created_at', 'request_id'
      ]
    }
  ];

  SCHEMA.forEach(tab => {
    let sheet = ss.getSheetByName(tab.name);
    if (!sheet) {
      sheet = ss.insertSheet(tab.name);
    }
    // Set headers if empty; otherwise add any columns introduced by newer versions.
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(tab.headers);
      sheet.getRange(1, 1, 1, tab.headers.length).setFontWeight('bold');
      sheet.setFrozenRows(1);
    } else {
      const added = ensureHeaders(sheet, tab.headers);
      if (added.length) Logger.log(`${tab.name}: kolom baru ditambahkan: ${added.join(', ')}`);
    }
    // Append seed data if defined and sheet has only header
    if (tab.seeds && tab.seeds.length > 0 && sheet.getLastRow() === 1) {
      sheet.getRange(2, 1, tab.seeds.length, tab.seeds[0].length).setValues(tab.seeds);
    }
  });

  // Remove default sheet if other schema sheets are present
  const allSheets = ss.getSheets();
  if (allSheets.length > 1) {
    for (let i = 0; i < allSheets.length; i++) {
      const s = allSheets[i];
      const sName = s.getName();
      if (['Sheet1', 'Sheet 1', 'Halaman 1', 'Sheet1 '].includes(sName)) {
        try {
          ss.deleteSheet(s);
          break;
        } catch (e) {
          Logger.log('Could not delete default sheet: ' + e.message);
        }
      }
    }
  }

  Logger.log('Database schema successfully initialized!');
  try {
    ss.toast('Database schema Numi berhasil diinisialisasi!', 'Sukses', 5);
  } catch (e) {
    // ignore if headless
  }
}

/**
 * Uji coba koneksi Gemini AI & autorisasi izin eksternal UrlFetchApp
 */
function testGeminiConnection() {
  const gemini = new GeminiClient();
  const testInput = 'Makan siang 35rb pakai BCA debit';
  Logger.log('Testing Gemini extraction with: ' + testInput);
  const result = gemini.extractFromText(testInput, {
    accounts: [{ account_id: 'acc_bca_debit', account_name: 'BCA Debit', is_active: true }],
    categories: [{ category_id: 'cat_food_dining', category_name: 'Food & Dining', category_type: 'expense', is_active: true }]
  });
  Logger.log('Gemini Result: ' + JSON.stringify(result));
  return result;
}

/**
 * Appends header cells that are missing from row 1, at the end, without touching data.
 * Repositories look columns up by header name, so column order does not matter.
 * @returns {string[]} the headers that were added
 */
function ensureHeaders(sheet, headers) {
  const lastCol = sheet.getLastColumn();
  const existing = lastCol > 0
    ? sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => String(h).trim())
    : [];
  const missing = headers.filter(h => existing.indexOf(h) === -1);
  if (missing.length) {
    const range = sheet.getRange(1, lastCol + 1, 1, missing.length);
    range.setValues([missing]);
    if (range.setFontWeight) range.setFontWeight('bold');
  }
  return missing;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { ensureHeaders };
}
