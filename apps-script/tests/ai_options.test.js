/**
 * Account/category matching is configured in the spreadsheet (aliases, keywords, ai_notes).
 * These tests pin that every one of those fields reaches Gemini, and that existing
 * sheets can gain the new columns without losing data.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const GeminiClient = require('../src/GeminiClient.js');
const { ensureHeaders } = require('../src/SetupSheets.js');

const { buildAiOptions } = GeminiClient;

const accounts = [
  { account_id: 'acc_jago', account_name: 'Bank Jago', account_type: 'bank', institution: 'Jago',
    aliases: ' jago , kantong belanja,,  ', ai_notes: 'Kantong khusus belanja bulanan', is_active: true },
  { account_id: 'acc_cash', account_name: 'Cash', account_type: 'cash', institution: '', aliases: '', ai_notes: '' },
  { account_id: '', account_name: 'Baris kosong' }
];
const categories = [
  { category_id: 'cat_pet', category_name: 'Hewan Peliharaan', category_type: 'expense',
    keywords: 'kucing, whiskas,pasir kucing', ai_notes: 'Makanan dan perawatan kucing' },
  { category_id: 'cat_salary', category_name: 'Salary', category_type: 'income', keywords: null }
];

describe('buildAiOptions (sheet → Gemini options)', () => {
  const opts = buildAiOptions(accounts, categories);

  test('aliases and notes from the Accounts sheet are included, trimmed', () => {
    assert.deepEqual(opts.active_accounts[0], {
      account_id: 'acc_jago', account_name: 'Bank Jago', account_type: 'bank', institution: 'Jago',
      aliases: ['jago', 'kantong belanja'], notes: 'Kantong khusus belanja bulanan'
    });
  });

  test('keywords and notes from the Categories sheet are included', () => {
    assert.deepEqual(opts.active_categories[0], {
      category_id: 'cat_pet', category_name: 'Hewan Peliharaan', category_type: 'expense',
      keywords: ['kucing', 'whiskas', 'pasir kucing'], notes: 'Makanan dan perawatan kucing'
    });
  });

  test('empty optional fields are omitted and rows without an ID are dropped', () => {
    assert.deepEqual(opts.active_accounts[1], { account_id: 'acc_cash', account_name: 'Cash', account_type: 'cash' });
    assert.deepEqual(opts.active_categories[1], { category_id: 'cat_salary', category_name: 'Salary', category_type: 'income' });
    assert.equal(opts.active_accounts.length, 2);
  });

  test('long notes and alias lists are capped to keep the prompt bounded', () => {
    const big = buildAiOptions([{ account_id: 'a', account_name: 'A',
      aliases: Array.from({ length: 50 }, (_, i) => `x${i}`).join(','), ai_notes: 'n'.repeat(1000) }], []);
    assert.equal(big.active_accounts[0].aliases.length, 20);
    assert.equal(big.active_accounts[0].notes.length, 300);
  });

  test('missing inputs produce empty lists', () => {
    assert.deepEqual(buildAiOptions(undefined, null), { active_accounts: [], active_categories: [] });
  });
});

describe('extraction request uses the sheet configuration', () => {
  function captureRequest(fn) {
    const client = new GeminiClient('test-key', 'test-model');
    let body;
    client._callApi = (requestBody) => {
      body = requestBody;
      return { candidates: [{ content: { parts: [{ text: JSON.stringify({ intent: 'unknown', transactions: [], needs_clarification: true }) }] } }] };
    };
    fn(client);
    return body;
  }

  test('text extraction sends aliases, keywords and notes; schema still restricts IDs', () => {
    const body = captureRequest(c => c.extractFromText('beli whiskas 45rb pakai kantong belanja', { accounts, categories }));
    const ctx = JSON.parse(body.contents[0].parts[0].text);
    assert.deepEqual(ctx.active_accounts[0].aliases, ['jago', 'kantong belanja']);
    assert.deepEqual(ctx.active_categories[0].keywords, ['kucing', 'whiskas', 'pasir kucing']);
    assert.equal(ctx.active_categories[0].notes, 'Makanan dan perawatan kucing');

    const item = body.generationConfig.responseSchema.properties.transactions.items.properties;
    assert.deepEqual(item.account_id.enum, ['acc_jago', 'acc_cash']);
    assert.deepEqual(item.category_id.enum, ['cat_pet', 'cat_salary']);
  });

  test('receipt extraction sends the same options', () => {
    const body = captureRequest(c => c.extractFromImage('aGVsbG8=', 'image/png', { accounts, categories }));
    const ctx = JSON.parse(body.contents[0].parts[0].text);
    assert.deepEqual(ctx.active_accounts[0].aliases, ['jago', 'kantong belanja']);
  });

  test('system instruction tells the model how to use aliases, keywords and notes', () => {
    const body = captureRequest(c => c.extractFromText('x', { accounts, categories }));
    const sys = body.systemInstruction.parts[0].text;
    assert.match(sys, /aliases/);
    assert.match(sys, /keywords/);
    assert.match(sys, /leave account_id null and ask/);
  });
});

describe('ensureHeaders (non-destructive schema upgrade)', () => {
  function fakeSheet(headerRow) {
    const writes = [];
    return {
      writes,
      getLastColumn: () => headerRow.length,
      getRange: (row, col, numRows, numCols) => ({
        getValues: () => [headerRow.slice(col - 1, col - 1 + numCols)],
        setValues: (vals) => writes.push({ row, col, vals }),
        setFontWeight: () => {}
      })
    };
  }

  test('appends only missing columns after the last existing column', () => {
    const sheet = fakeSheet(['account_id', 'account_name', 'is_active']);
    const added = ensureHeaders(sheet, ['account_id', 'account_name', 'is_active', 'aliases', 'ai_notes']);
    assert.deepEqual(added, ['aliases', 'ai_notes']);
    assert.deepEqual(sheet.writes, [{ row: 1, col: 4, vals: [['aliases', 'ai_notes']] }]);
  });

  test('does nothing when all columns exist, regardless of order', () => {
    const sheet = fakeSheet(['ai_notes', 'account_id', 'aliases']);
    assert.deepEqual(ensureHeaders(sheet, ['account_id', 'aliases', 'ai_notes']), []);
    assert.equal(sheet.writes.length, 0);
  });
});
