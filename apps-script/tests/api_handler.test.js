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
});
