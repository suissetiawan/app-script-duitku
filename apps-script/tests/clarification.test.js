/**
 * Multi-turn clarification: Numi asks a question, the owner's next message in the same
 * conversation is read as the answer, and only a complete, validated candidate is saved.
 */
const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const Repositories = require('../src/Repositories.js');
const { ClarificationService, CLARIFY_MAX_TURNS } = require('../src/ClarificationService.js');
const { ApiHandler } = require('../src/ApiHandler.js');
const GeminiClient = require('../src/GeminiClient.js');

class MemSheet {
  constructor(headers) { this.headers = headers; this.rows = []; }
  getDataRange() { return { getValues: () => [this.headers, ...this.rows] }; }
  getLastRow() { return this.rows.length + 1; }
  getLastColumn() { return this.headers.length; }
  appendRow(values) { this.rows.push([...values]); }
  getRange(startRow, startCol, numRows) {
    const sheet = this;
    return {
      getValues: () => Array.from({ length: numRows }, (_, i) => {
        const r = startRow + i;
        return r === 1 ? [...sheet.headers] : [...(sheet.rows[r - 2] || [])];
      }),
      setValues: (vals) => vals.forEach((v, i) => { sheet.rows[startRow - 2 + i] = [...v]; })
    };
  }
}

const accounts = [
  { account_id: 'acc_bca', account_name: 'BCA Debit', is_active: true },
  { account_id: 'acc_bri', account_name: 'BRI Debit', is_active: true }
];
const categories = [{ category_id: 'cat_food', category_name: 'Makan', category_type: 'expense', is_active: true }];

const dm = (over = {}) => Object.assign({
  channel: 'slack', event_id: 'Ev1', user_id: 'U1', conversation_id: 'D111',
  text: 'kopi 18rb', received_at: '2026-12-21T03:00:00.000Z',
  reply_context: { channel: 'D111', thread_ts: null }
}, over);

describe('multi-turn clarification', () => {
  let sheet, repo, nowMs, svc, geminiCalls, saved, handler, geminiScript;

  beforeEach(() => {
    sheet = new MemSheet(Repositories.PENDING_CLARIFICATION_HEADERS);
    repo = new Repositories.PendingClarificationRepository({ sheetAdapter: { getSheetByName: () => sheet } });
    nowMs = Date.parse('2026-12-21T03:00:00.000Z');
    svc = new ClarificationService({ repo, now: () => nowMs, ttlMinutes: 30 });
    geminiCalls = [];
    saved = [];
    // Default AI: no account yet -> ask; with an answer that names BCA -> complete.
    geminiScript = (text, ctx) => {
      if (ctx.clarification) {
        const t = /bca/i.test(text) ? 'acc_bca' : null;
        const prev = ctx.clarification.previous_candidate.transactions || [];
        if (t) return { intent: 'create_transaction', needs_clarification: false, transactions: prev.map(p => Object.assign({}, p, { account_id: t })) };
        return { intent: 'create_transaction', needs_clarification: true, clarification_question: 'Rekeningnya yang mana ya? 👀', transactions: prev };
      }
      return {
        intent: 'create_transaction', needs_clarification: true, clarification_question: 'Bayarnya pakai rekening apa? 👀',
        transactions: [{ type: 'expense', amount: 18000, description: 'Kopi', category_id: 'cat_food', account_id: null }]
      };
    };
    handler = new ApiHandler({
      repositories: {
        Accounts: { listActive: () => accounts },
        Categories: { listActive: () => categories },
        ProcessedEvents: { getEvent: () => null }
      },
      gemini: { extractFromText: (text, ctx) => { geminiCalls.push({ text, ctx }); return geminiScript(text, ctx); } },
      transactionService: {
        createTransaction(candidate) {
          if (!candidate.account_id) throw new Error('account_id wajib');
          saved.push(candidate);
          return { status: 'saved', transaction: Object.assign({ amount: candidate.amount }, candidate) };
        }
      },
      clarifications: svc,
      notifications: null
    });
  });

  const rows = () => repo.getAllRows();

  test('a question is parked, then the answer completes and saves the transaction', () => {
    const q = handler.processEvent(dm(), 'c1');
    assert.equal(q.data.status, 'needs_clarification');
    assert.equal(rows().length, 1);
    assert.equal(rows()[0].status, 'pending');
    assert.equal(rows()[0].question, 'Bayarnya pakai rekening apa? 👀');

    const a = handler.processEvent(dm({ event_id: 'Ev2', text: 'pakai BCA' }), 'c2');
    assert.equal(a.data.status, 'saved');
    assert.equal(saved.length, 1);
    assert.equal(saved[0].account_id, 'acc_bca');
    assert.equal(saved[0].amount, 18000);
    assert.equal(rows()[0].status, 'resolved');
  });

  test('the AI receives the question, original wording and previous candidate with the answer', () => {
    handler.processEvent(dm(), 'c1');
    handler.processEvent(dm({ event_id: 'Ev2', text: 'bca' }), 'c2');
    const ctx = geminiCalls[1].ctx.clarification;
    assert.equal(geminiCalls[1].text, 'bca');
    assert.equal(ctx.question_asked, 'Bayarnya pakai rekening apa? 👀');
    assert.equal(ctx.original_message, 'kopi 18rb');
    assert.equal(ctx.previous_candidate.transactions[0].amount, 18000);
    assert.equal(geminiCalls[0].ctx.clarification, undefined);
  });

  test('a vague answer asks again on the same row; the turn limit then gives up', () => {
    handler.processEvent(dm(), 'c1');
    const again = handler.processEvent(dm({ event_id: 'Ev2', text: 'hmm' }), 'c2');
    assert.equal(again.data.status, 'needs_clarification');
    assert.equal(again.data.question, 'Rekeningnya yang mana ya? 👀');
    assert.equal(rows().length, 1);
    assert.equal(JSON.parse(rows()[0].candidate_json).turn, 2);

    handler.processEvent(dm({ event_id: 'Ev3', text: 'entah' }), 'c3');
    assert.equal(JSON.parse(rows()[0].candidate_json).turn, CLARIFY_MAX_TURNS);
    const last = handler.processEvent(dm({ event_id: 'Ev4', text: 'apa ya' }), 'c4');
    assert.equal(last.data.status, 'clarification_abandoned');
    assert.match(last.data.reply.text, /satu pesan lengkap/);
    assert.equal(rows()[0].status, 'cancelled');
    assert.equal(saved.length, 0);
  });

  test('"batal" cancels without calling the AI or saving', () => {
    handler.processEvent(dm(), 'c1');
    const callsBefore = geminiCalls.length;
    const res = handler.processEvent(dm({ event_id: 'Ev2', text: 'Gak jadi!' }), 'c2');
    assert.equal(res.data.status, 'cancelled');
    assert.match(res.data.reply.text, /nggak jadi aku catat/);
    assert.equal(geminiCalls.length, callsBefore);
    assert.equal(rows()[0].status, 'cancelled');
    assert.equal(saved.length, 0);
  });

  test('an expired question is not matched; the message is treated as new', () => {
    handler.processEvent(dm(), 'c1');
    nowMs += 31 * 60000;
    handler.processEvent(dm({ event_id: 'Ev2', text: 'bca' }), 'c2');
    assert.equal(geminiCalls[1].ctx.clarification, undefined);
    assert.equal(rows()[0].status, 'expired');
    assert.equal(saved.length, 0);
  });

  test('the same event delivered twice asks once (platform retry)', () => {
    const first = handler.processEvent(dm(), 'c1');
    const retry = handler.processEvent(dm(), 'c1b');
    assert.equal(retry.data.reply.text, first.data.reply.text);
    assert.equal(rows().length, 1);
    assert.equal(geminiCalls.length, 1);
  });

  test('a reply from another user or another conversation is not an answer', () => {
    handler.processEvent(dm(), 'c1');
    handler.processEvent(dm({ event_id: 'Ev2', user_id: 'U2', text: 'bca' }), 'c2');
    handler.processEvent(dm({ event_id: 'Ev3', conversation_id: 'D999', text: 'bca' }), 'c3');
    handler.processEvent(dm({ event_id: 'Ev4', channel: 'telegram', text: 'bca' }), 'c4');
    assert.equal(saved.length, 0);
    assert.ok(geminiCalls.slice(1).every(c => c.ctx.clarification === undefined));
    assert.equal(rows().find(r => r.user_id === 'U1' && r.channel === 'slack').status, 'pending');
  });

  test('in a Slack channel the answer must come in the same thread', () => {
    const inChannel = (over) => dm(Object.assign({ conversation_id: 'C555', reply_context: { channel: 'C555', thread_ts: '1795708840.000100' } }, over));
    handler.processEvent(inChannel(), 'c1');
    handler.processEvent(inChannel({ event_id: 'Ev2', text: 'bca', reply_context: { channel: 'C555', thread_ts: '1795708999.000900' } }), 'c2');
    assert.equal(saved.length, 0, 'a new top-level message is not an answer');
    handler.processEvent(inChannel({ event_id: 'Ev3', text: 'bca' }), 'c3');
    assert.equal(saved.length, 1);
  });

  test('a new question in the same conversation replaces the older open one', () => {
    handler.processEvent(dm({ event_id: 'Ev1', text: 'kopi' }), 'c1');
    svc.cancel(svc.findActive(dm()));
    handler.processEvent(dm({ event_id: 'Ev2', text: 'bensin' }), 'c2');
    const open = rows().filter(r => r.status === 'pending');
    assert.equal(open.length, 1);
    assert.equal(open[0].event_key, 'slack:Ev2');
  });

  test('a failed save keeps the question open so the owner can answer again', () => {
    handler.processEvent(dm(), 'c1');
    geminiScript = () => ({
      intent: 'create_transaction', needs_clarification: false,
      transactions: [{ type: 'expense', amount: 18000, description: 'Kopi', category_id: 'cat_food', account_id: null }]
    });
    const res = handler.processEvent(dm({ event_id: 'Ev2', text: 'bca' }), 'c2');
    assert.equal(res.success, false);
    assert.equal(rows()[0].status, 'pending');
    assert.equal(saved.length, 0);
  });

  test('an image message is never an answer and leaves the open question alone', () => {
    handler.processEvent(dm(), 'c1');
    handler.gemini.extractFromImage = () => ({ intent: 'create_transaction', needs_clarification: false, transactions: [{ type: 'expense', amount: 5000, description: 'Struk', account_id: 'acc_bri', category_id: 'cat_food' }] });
    const res = handler.processEvent(dm({ event_id: 'Ev2', text: '', attachments: [{ base64: 'AAAA', mime_type: 'image/jpeg' }] }), 'c2');
    assert.equal(res.data.status, 'saved');
    assert.equal(rows()[0].status, 'pending');
  });

  test('a lookup failure never blocks a normal message', () => {
    svc.findActive = () => { throw new Error('sheet down'); };
    geminiScript = () => ({ intent: 'create_transaction', needs_clarification: false, transactions: [{ type: 'expense', amount: 7000, description: 'Teh', account_id: 'acc_bca', category_id: 'cat_food' }] });
    const res = handler.processEvent(dm({ text: 'teh 7rb bca' }), 'c1');
    assert.equal(res.data.status, 'saved');
  });

  test('an event with no user or conversation id never matches', () => {
    handler.processEvent(dm({ user_id: undefined }), 'c1');
    assert.equal(rows().length, 1); // still parked, but cannot be matched back
    handler.processEvent(dm({ event_id: 'Ev2', user_id: undefined, text: 'bca' }), 'c2');
    assert.equal(saved.length, 0);
  });

  test('a button answer (exact account name) is saved without calling the AI', () => {
    handler.processEvent(dm(), 'c1');
    geminiScript = () => { throw new Error('Gemini timeout'); };
    const res = handler.processEvent(dm({ event_id: 'Ev2', text: 'BRI Debit' }), 'c2');
    assert.equal(res.data.status, 'saved');
    assert.equal(geminiCalls.length, 1);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].account_id, 'acc_bri');
    assert.equal(saved[0].amount, 18000);
    assert.equal(rows()[0].status, 'resolved');
  });

  test('the shortcut leaves anything but a missing account to the AI', () => {
    const pending = (tx, over = {}) => ({
      question: 'Bayarnya pakai rekening apa? 👀',
      state: Object.assign({ intent: 'create_transaction', debts: [], transactions: [Object.assign({ type: 'expense', amount: 18000, description: 'Kopi', category_id: 'cat_food', account_id: null }, tx)] }, over)
    });
    const run = (p, text = 'BCA Debit', accts = accounts) => svc.completeWithAccount(p, text, accts);
    assert.equal(run(pending({})).transactions[0].account_id, 'acc_bca');
    assert.equal(run(pending({}), 'bca debit aja'), null);
    assert.equal(run(pending({}), ''), null);
    assert.equal(run(pending({}), 'BCA Debit', [...accounts, { account_id: 'acc_2', account_name: 'bca debit' }]), null);
    assert.equal(run(pending({ amount: null })), null);
    assert.equal(run(pending({ category_id: null })), null);
    assert.equal(run(pending({ type: 'transfer' })), null);
    assert.equal(run(pending({ missing_fields: ['account_id', 'amount'] })), null);
    assert.equal(run(pending({}, { transactions: [] })), null);
    assert.equal(run(pending({}, { intent: 'create_debt' })), null);
    assert.equal(run(Object.assign(pending({}), { question: 'Berapa harganya? 👀' })), null);
  });

  test('a new question closes expired ones left in other threads', () => {
    handler.processEvent(dm({ conversation_id: 'D222' }), 'c1');
    nowMs += 31 * 60000;
    handler.processEvent(dm({ event_id: 'Ev2' }), 'c2');
    assert.deepEqual(rows().map(r => r.status), ['expired', 'pending']);
  });

  test('without the service wired, behaviour is unchanged (stateless)', () => {
    handler.clarifications = null;
    const res = handler.processEvent(dm(), 'c1');
    assert.equal(res.data.status, 'needs_clarification');
    assert.equal(rows().length, 0);
  });
});

describe('Slack quick-reply buttons on account questions', () => {
  const twoAccounts = [
    { account_id: 'acc_bca', account_name: 'BCA Debit', is_active: true },
    { account_id: 'acc_bri', account_name: 'BRI Debit', is_active: true }
  ];
  const askAccount = () => ({
    intent: 'create_transaction', needs_clarification: true, clarification_question: 'Bayarnya pakai rekening apa? 👀',
    transactions: [{ type: 'expense', amount: 18000, description: 'Kopi', account_id: null }]
  });
  const make = (accts, extract, notifications = null) => new ApiHandler({
    repositories: { Accounts: { listActive: () => accts }, Categories: { listActive: () => categories }, ProcessedEvents: { getEvent: () => null } },
    gemini: { extractFromText: extract },
    transactionService: {},
    clarifications: null,
    notifications
  });
  const slackEvt = () => ({ channel: 'slack', event_id: 'E1', user_id: 'U1', conversation_id: 'D1', text: 'kopi 18rb', reply_context: { channel: 'D111', thread_ts: null } });

  test('offers one button per account plus Batal when the account is missing', () => {
    const res = make(twoAccounts, askAccount).processEvent(slackEvt(), 'c1');
    assert.deepEqual(res.data.reply.buttons, [
      { label: 'BCA Debit', value: 'BCA Debit' },
      { label: 'BRI Debit', value: 'BRI Debit' },
      { label: 'Batal', value: 'batal' }
    ]);
  });

  test('no buttons on Telegram, for a non-account question, or with too many accounts', () => {
    assert.equal(make(twoAccounts, askAccount).processEvent(Object.assign(slackEvt(), { channel: 'telegram' }), 'c').data.reply.buttons, undefined);
    const amountQ = () => Object.assign(askAccount(), { clarification_question: 'Berapa nominalnya? 👀' });
    assert.equal(make(twoAccounts, amountQ).processEvent(slackEvt(), 'c').data.reply.buttons, undefined);
    const many = Array.from({ length: 9 }, (_, i) => ({ account_id: `a${i}`, account_name: `Rek ${i}`, is_active: true }));
    assert.equal(make(many, askAccount).processEvent(slackEvt(), 'c').data.reply.buttons, undefined);
    const hasAccount = () => Object.assign(askAccount(), { transactions: [{ type: 'expense', amount: 18000, account_id: 'acc_bca' }] });
    assert.equal(make(twoAccounts, hasAccount).processEvent(slackEvt(), 'c').data.reply.buttons, undefined);
  });

  test('the chat delivery carries the buttons to the gateway', () => {
    const sent = [];
    const h = make(twoAccounts, askAccount, { send: (n) => sent.push(n) });
    const evt = Object.assign(slackEvt(), { reply_context: { channel: 'D111', thread_ts: null } });
    const res = h.processEvent(evt, 'c1');
    h._deliverToChat(evt, res, 'c1', Date.now());
    assert.equal(sent.length, 1);
    assert.equal(sent[0].buttons.length, 3);
    assert.equal(sent[0].text, 'Bayarnya pakai rekening apa? 👀');
  });

  test('a plain reply sends no buttons field', () => {
    const sent = [];
    const h = make(twoAccounts, () => ({ intent: 'unknown', transactions: [], needs_clarification: true, clarification_question: 'Berapa nominalnya? 👀' }), { send: (n) => sent.push(n) });
    const evt = slackEvt();
    h._deliverToChat(evt, h.processEvent(evt, 'c1'), 'c1', Date.now());
    assert.equal('buttons' in sent[0], false);
  });
});

describe('ClarificationService details', () => {
  test('isCancel only matches a whole cancel message', () => {
    const svc = new ClarificationService({ repo: {} });
    ['batal', 'Gak jadi', 'ga jadi.', 'CANCEL!', 'tidak usah'].forEach(t => assert.equal(svc.isCancel(t), true, t));
    ['batal beli kopi 20rb', 'bca', '', 'jadi'].forEach(t => assert.equal(svc.isCancel(t), false, t));
  });

  test('ttl: Script Property is honoured and bad values fall back to 30', () => {
    const old = process.env.CLARIFICATION_TTL_MINUTES;
    try {
      process.env.CLARIFICATION_TTL_MINUTES = '5';
      assert.equal(new ClarificationService({ repo: {} }).ttlMinutes(), 5);
      process.env.CLARIFICATION_TTL_MINUTES = 'abc';
      assert.equal(new ClarificationService({ repo: {} }).ttlMinutes(), 30);
      process.env.CLARIFICATION_TTL_MINUTES = '99999';
      assert.equal(new ClarificationService({ repo: {} }).ttlMinutes(), 30);
    } finally {
      if (old === undefined) delete process.env.CLARIFICATION_TTL_MINUTES; else process.env.CLARIFICATION_TTL_MINUTES = old;
    }
  });

  test('an oversized candidate is stored as wording only', () => {
    const sheet = new MemSheet(Repositories.PENDING_CLARIFICATION_HEADERS);
    const repo = new Repositories.PendingClarificationRepository({ sheetAdapter: { getSheetByName: () => sheet } });
    const svc = new ClarificationService({ repo, now: () => 0, ttlMinutes: 30 });
    const big = Array.from({ length: 400 }, (_, i) => ({ type: 'expense', amount: i, description: 'x'.repeat(40) }));
    const { row } = svc.save({ event: dm({ text: 'banyak' }), eventKey: 'slack:E', candidate: { intent: 'create_transaction', transactions: big }, question: 'Q?' });
    const state = JSON.parse(row.candidate_json);
    assert.equal(state.transactions, undefined);
    assert.equal(state.original_text, 'banyak');
  });
});

describe('GeminiClient follow-up prompt', () => {
  test('clarification context is sent to the AI and the system prompt explains it', () => {
    const client = new GeminiClient('key', 'model');
    let body;
    client._callApi = (b) => { body = b; return { candidates: [{ content: { parts: [{ text: '{"intent":"x","transactions":[],"needs_clarification":false}' }] } }] }; };
    client.extractFromText('bca', { accounts, categories, clarification: { question_asked: 'Q?', original_message: 'kopi 18rb', previous_candidate: {} } });
    const sent = JSON.parse(body.contents[0].parts[0].text);
    assert.equal(sent.message_text, 'bca');
    assert.equal(sent.clarification_context.question_asked, 'Q?');
    assert.match(body.systemInstruction.parts[0].text, /clarification_context/);

    client.extractFromText('kopi 10rb', { accounts, categories });
    assert.equal(JSON.parse(body.contents[0].parts[0].text).clarification_context, undefined);
  });
});
