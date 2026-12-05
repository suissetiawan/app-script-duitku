const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const AuthSecurity = require('../src/AuthSecurity.js');
const { ApiHandler } = require('../src/ApiHandler.js');

describe('Gateway Security & HMAC Verification Tests', () => {
  const secret = 'test-secret-key-12345';

  test('Valid HMAC envelope verifies successfully', () => {
    const timestamp = Math.floor(Date.now() / 1000);
    const nonce = 'nonce-random-123';
    const payload = { action: 'processEvent', event: { text: 'kopi 18rb' } };
    const sigBase = AuthSecurity.buildSignatureString('1', timestamp, nonce, payload);
    const signature = AuthSecurity.computeHmacSha256(sigBase, secret);

    const envelope = {
      version: '1',
      timestamp,
      nonce,
      correlation_id: 'corr_test_1',
      payload,
      signature
    };

    const res = AuthSecurity.verifyEnvelope(envelope, secret);
    assert.equal(res.isValid, true);
    assert.equal(res.error, null);
  });

  test('Tampered payload is rejected', () => {
    const timestamp = Math.floor(Date.now() / 1000);
    const nonce = 'nonce-random-123';
    const payload = { action: 'processEvent', event: { text: 'kopi 18rb' } };
    const sigBase = AuthSecurity.buildSignatureString('1', timestamp, nonce, payload);
    const signature = AuthSecurity.computeHmacSha256(sigBase, secret);

    // Attacker alters payload
    const tamperedPayload = { action: 'processEvent', event: { text: 'transfer 100 juta' } };

    const envelope = {
      version: '1',
      timestamp,
      nonce,
      correlation_id: 'corr_test_2',
      payload: tamperedPayload,
      signature
    };

    const res = AuthSecurity.verifyEnvelope(envelope, secret);
    assert.equal(res.isValid, false);
    assert.match(res.error, /INVALID_SIGNATURE/);
  });

  test('Expired timestamp is rejected', () => {
    const staleTimestamp = Math.floor(Date.now() / 1000) - 400; // 400s ago (> 300s)
    const nonce = 'nonce-random-123';
    const payload = { action: 'processEvent', event: { text: 'kopi 18rb' } };
    const sigBase = AuthSecurity.buildSignatureString('1', staleTimestamp, nonce, payload);
    const signature = AuthSecurity.computeHmacSha256(sigBase, secret);

    const envelope = {
      version: '1',
      timestamp: staleTimestamp,
      nonce,
      correlation_id: 'corr_test_3',
      payload,
      signature
    };

    const res = AuthSecurity.verifyEnvelope(envelope, secret);
    assert.equal(res.isValid, false);
    assert.match(res.error, /EXPIRED_TIMESTAMP/);
  });
});

describe('ApiHandler End-to-End Tests', () => {
  const secret = 'test-secret-key-12345';
  let handler;
  let mockRepos;
  let mockGemini;
  let mockTxService;

  beforeEach(() => {
    mockRepos = {
      Accounts: {
        listActive: () => [
          { account_id: 'acc_bca_debit', account_name: 'BCA Debit', is_active: true },
          { account_id: 'acc_bri_debit', account_name: 'BRI Debit', is_active: true }
        ]
      },
      Categories: {
        listActive: () => [
          { category_id: 'cat_food', category_name: 'Food & Beverage', category_type: 'expense', is_active: true }
        ]
      },
      ProcessedEvents: {
        events: new Map(),
        getEvent(k) { return this.events.get(k) || null; },
        markEvent(record) { this.events.set(record.event_key, record); }
      }
    };

    mockGemini = {
      extractFromText(text) {
        if (text.includes('kopi')) {
          return {
            intent: 'create_transaction',
            transactions: [
              {
                type: 'expense',
                amount: 18000,
                description: 'Kopi',
                category_id: 'cat_food',
                account_id: 'acc_bca_debit',
                confidence: 0.95
              }
            ],
            needs_clarification: false
          };
        }
        if (text.includes('bingung')) {
          return {
            intent: 'create_transaction',
            transactions: [],
            needs_clarification: true,
            clarification_question: 'Ini bayar pakai apa?'
          };
        }
        return { intent: 'unknown', transactions: [], needs_clarification: false };
      }
    };

    mockTxService = {
      saved: [],
      createTransaction(candidate) {
        this.saved.push(candidate);
        return { status: 'saved', transaction: candidate };
      }
    };

    handler = new ApiHandler({
      gemini: mockGemini,
      transactionService: mockTxService,
      repositories: mockRepos
    });
    handler.getSharedSecret = () => secret;
  });

  test('Valid signed event is processed and saved with confirmation text', () => {
    const timestamp = Math.floor(Date.now() / 1000);
    const nonce = 'nonce-456';
    const payload = {
      action: 'processEvent',
      event: {
        channel: 'slack',
        event_id: 'evt_101',
        text: 'Beli kopi 18rb'
      }
    };
    const sigBase = AuthSecurity.buildSignatureString('1', timestamp, nonce, payload);
    const signature = AuthSecurity.computeHmacSha256(sigBase, secret);

    const envelope = {
      version: '1',
      timestamp,
      nonce,
      correlation_id: 'corr_456',
      payload,
      signature
    };

    const res = handler.handlePost({ postData: { contents: JSON.stringify(envelope) } });
    assert.equal(res.success, true);
    assert.equal(res.data.status, 'saved');
    assert.equal(res.data.transactions.length, 1);
    assert.equal(res.data.transactions[0].amount, 18000);
    assert.match(res.data.reply.text, /Sip! Transaksinya sudah tercatat ✨\n\*Kopi\* — Rp18\.000/);
  });

  test('Ambiguous event returns clarification question', () => {
    const timestamp = Math.floor(Date.now() / 1000);
    const nonce = 'nonce-789';
    const payload = {
      action: 'processEvent',
      event: {
        channel: 'telegram',
        event_id: 'evt_102',
        text: 'bingung'
      }
    };
    const sigBase = AuthSecurity.buildSignatureString('1', timestamp, nonce, payload);
    const signature = AuthSecurity.computeHmacSha256(sigBase, secret);

    const envelope = {
      version: '1',
      timestamp,
      nonce,
      correlation_id: 'corr_789',
      payload,
      signature
    };

    const res = handler.handlePost({ postData: { contents: JSON.stringify(envelope) } });
    assert.equal(res.success, true);
    assert.equal(res.data.status, 'needs_clarification');
    assert.equal(res.data.reply.text, 'Ini bayar pakai apa?');
  });

  test('Duplicate event delivery is prevented', () => {
    mockRepos.ProcessedEvents.events.set('slack:evt_dup', {
      event_key: 'slack:evt_dup',
      status: 'completed'
    });

    const timestamp = Math.floor(Date.now() / 1000);
    const nonce = 'nonce-dup';
    const payload = {
      action: 'processEvent',
      event: {
        channel: 'slack',
        event_id: 'evt_dup',
        text: 'Beli kopi 18rb'
      }
    };
    const sigBase = AuthSecurity.buildSignatureString('1', timestamp, nonce, payload);
    const signature = AuthSecurity.computeHmacSha256(sigBase, secret);

    const envelope = {
      version: '1',
      timestamp,
      nonce,
      correlation_id: 'corr_dup',
      payload,
      signature
    };

    const res = handler.handlePost({ postData: { contents: JSON.stringify(envelope) } });
    assert.equal(res.success, true);
    assert.equal(res.data.status, 'duplicate');
    assert.match(res.data.reply.text, /sudah aku catat sebelumnya/);
  });

  test('Natural chat creates and repays utang/piutang without touching Transactions', () => {
    const debts = [];
    const debtPayments = [];
    const debtRepos = Object.assign({}, mockRepos, {
      Debts: {
        listAll: () => debts.map(d => Object.assign({}, d)),
        findById: (id) => debts.find(d => d.debt_id === id) || null,
        insert: (d) => { debts.push(Object.assign({}, d)); return d; },
        update: (id, u) => {
          const t = debts.find(x => x.debt_id === id);
          Object.assign(t, u);
          return Object.assign({}, t);
        }
      },
      DebtPayments: {
        listAll: () => debtPayments.map(p => Object.assign({}, p)),
        listByDebtId: (id) => debtPayments.filter(p => p.debt_id === id).map(p => Object.assign({}, p)),
        insert: (p) => { debtPayments.push(Object.assign({}, p)); return p; }
      }
    });

    const geminiDebt = {
      extractFromText(text) {
        if (text.includes('Budi pinjam')) {
          return {
            intent: 'create_debt',
            transactions: [],
            debts: [{ action: 'create', debt_type: 'receivable', counterparty: 'Budi', amount: 150000, description: 'Talangin makan', confidence: 0.96 }],
            needs_clarification: false
          };
        }
        if (text.includes('Budi lunasin')) {
          return {
            intent: 'record_debt_payment',
            transactions: [],
            debts: [{ action: 'pay', counterparty: 'Budi', amount: null, confidence: 0.95 }],
            needs_clarification: false
          };
        }
        return { intent: 'unknown', transactions: [], debts: [], needs_clarification: true, clarification_question: 'Kurang jelas?' };
      }
    };

    const dh = new ApiHandler({ repositories: debtRepos, gemini: geminiDebt, transactionService: mockTxService, notifications: null });
    dh.getSharedSecret = () => secret;

    const sendChat = (eventId, text) => {
      const ts = Math.floor(Date.now() / 1000);
      const nonce = `nonce-${eventId}`;
      const payload = { action: 'processEvent', event: { channel: 'slack', event_id: eventId, text } };
      const sig = AuthSecurity.computeHmacSha256(AuthSecurity.buildSignatureString('1', ts, nonce, payload), secret);
      return dh.handlePost({ postData: { contents: JSON.stringify({ version: '1', timestamp: ts, nonce, correlation_id: `c_${eventId}`, payload, signature: sig }) } });
    };

    const resCreate = sendChat('evt_d1', 'Budi pinjam 150rb talangin makan');
    assert.equal(resCreate.success, true);
    assert.equal(resCreate.data.status, 'saved');
    assert.match(resCreate.data.reply.text, /Piutang tercatat/);
    assert.equal(debts.length, 1);
    assert.equal(debts[0].remaining_amount, 150000);

    // Duplicate retry must be blocked by ProcessedEvents
    const resDup = sendChat('evt_d1', 'Budi pinjam 150rb talangin makan');
    assert.equal(resDup.data.status, 'duplicate');
    assert.equal(debts.length, 1);

    // Natural chat payoff without explicit amount settles the remaining 150rb
    const resPay = sendChat('evt_d2', 'Budi lunasin utangnya');
    assert.equal(resPay.success, true);
    assert.match(resPay.data.reply.text, /Lunas! ✨/);
    assert.equal(debts[0].status, 'settled');
    assert.equal(debts[0].remaining_amount, 0);
  });

  test('Natural chat disambiguates multiple active debts by description or clarifies without slash command', () => {
    const debts = [
      { debt_id: 'dbt_1', debt_type: 'payable', counterparty: 'Andi', description: 'Parkir bandara', principal_amount: 100000, paid_amount: 0, remaining_amount: 100000, status: 'open', created_at: '2026-12-01T10:00:00Z' },
      { debt_id: 'dbt_2', debt_type: 'payable', counterparty: 'Andi', description: 'Kopi sore', principal_amount: 50000, paid_amount: 0, remaining_amount: 50000, status: 'open', created_at: '2026-12-02T10:00:00Z' }
    ];
    const debtPayments = [];
    const debtRepos = Object.assign({}, mockRepos, {
      Debts: {
        listAll: () => debts.map(d => Object.assign({}, d)),
        findById: (id) => debts.find(d => d.debt_id === id) || null,
        update: (id, u) => {
          const t = debts.find(x => x.debt_id === id);
          Object.assign(t, u);
          return Object.assign({}, t);
        }
      },
      DebtPayments: {
        listAll: () => debtPayments.map(p => Object.assign({}, p)),
        listByDebtId: (id) => debtPayments.filter(p => p.debt_id === id).map(p => Object.assign({}, p)),
        insert: (p) => { debtPayments.push(Object.assign({}, p)); return p; }
      }
    });

    const geminiDebt = {
      extractFromText(text) {
        if (text.includes('kopi')) {
          return {
            intent: 'record_debt_payment',
            transactions: [],
            debts: [{ action: 'pay', debt_type: 'payable', counterparty: 'Andi', amount: null, description: 'Kopi', confidence: 0.95 }],
            needs_clarification: false
          };
        }
        return {
          intent: 'record_debt_payment',
          transactions: [],
          debts: [{ action: 'pay', debt_type: 'payable', counterparty: 'Andi', amount: null, confidence: 0.95 }],
          needs_clarification: false
        };
      }
    };

    const dh = new ApiHandler({ repositories: debtRepos, gemini: geminiDebt, transactionService: mockTxService, notifications: null });
    dh.getSharedSecret = () => secret;

    const sendChat = (eventId, text) => {
      const ts = Math.floor(Date.now() / 1000);
      const nonce = `nonce-${eventId}`;
      const payload = { action: 'processEvent', event: { channel: 'slack', event_id: eventId, text } };
      const sig = AuthSecurity.computeHmacSha256(AuthSecurity.buildSignatureString('1', ts, nonce, payload), secret);
      return dh.handlePost({ postData: { contents: JSON.stringify({ version: '1', timestamp: ts, nonce, correlation_id: `c_${eventId}`, payload, signature: sig }) } });
    };

    const resAmbig = sendChat('evt_m1', 'aku bayar utang ke Andi');
    assert.equal(resAmbig.success, true);
    assert.equal(resAmbig.data.status, 'needs_clarification');
    assert.match(resAmbig.data.reply.text, /Ada 2 catatan aktif untuk \*Andi\*/);
    assert.match(resAmbig.data.reply.text, /Sebutkan keterangannya/);
    assert.doesNotMatch(resAmbig.data.reply.text, /\/numi utang bayar/);

    const resNarrowed = sendChat('evt_m2', 'bayar utang kopi ke Andi');
    assert.equal(resNarrowed.success, true);
    assert.equal(resNarrowed.data.status, 'saved');
    assert.match(resNarrowed.data.reply.text, /Lunas! ✨/);
    assert.equal(debts.find(d => d.debt_id === 'dbt_2').status, 'settled');
    assert.equal(debts.find(d => d.debt_id === 'dbt_1').status, 'open');
  });
});
