/**
 * Apps Script ApiHandler `dashboardCall` action for Cloudflare Pages RPC bridge.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const AuthSecurity = require('../src/AuthSecurity.js');
const { ApiHandler } = require('../src/ApiHandler.js');

const SECRET = 'rpc-test-secret';

function makeHandler(dashboardFns = {}) {
  const h = new ApiHandler({
    repositories: {},
    gemini: {},
    transactionService: {},
    notifications: null,
    dashboardFns
  });
  h.getSharedSecret = () => SECRET;
  return h;
}

const signed = (payload, secret = SECRET) =>
  JSON.stringify(AuthSecurity.signEnvelope(payload, secret, 'corr_rpc'));

describe('ApiHandler dashboardCall action', () => {
  test('executes allowlisted dashboard function with signed envelope', () => {
    const calls = [];
    const h = makeHandler({
      getOverview: (token, filters) => {
        calls.push({ token, filters });
        return { month: filters.month, summary: { total_expense: 50000 } };
      }
    });
    const res = h.handlePost(signed({
      action: 'dashboardCall',
      fn: 'getOverview',
      args: ['tok_123', { month: '2026-12' }]
    }));
    assert.equal(res.success, true);
    assert.deepEqual(res.data, { month: '2026-12', summary: { total_expense: 50000 } });
    assert.deepEqual(calls, [{ token: 'tok_123', filters: { month: '2026-12' } }]);
  });

  test('getCoffeeStats is allowlisted and receives the token and filters', () => {
    const calls = [];
    const h = makeHandler({ getCoffeeStats: (token, filters) => { calls.push({ token, filters }); return { total: 0 }; } });
    const res = h.handlePost(signed({ action: 'dashboardCall', fn: 'getCoffeeStats', args: ['tok_1', { month: '2026-11' }] }));
    assert.equal(res.success, true);
    assert.deepEqual(calls, [{ token: 'tok_1', filters: { month: '2026-11' } }]);
  });

  test('getCreditCardBills is allowlisted, resolves from CreditCardService.js and demands a valid session', () => {
    const calls = [];
    const stub = makeHandler({ getCreditCardBills: (token) => { calls.push(token); return { has_cards: false }; } });
    assert.equal(stub.handlePost(signed({ action: 'dashboardCall', fn: 'getCreditCardBills', args: ['tok_1'] })).success, true);
    assert.deepEqual(calls, ['tok_1']);
    const real = makeHandler();
    const res = real.handlePost(signed({ action: 'dashboardCall', fn: 'getCreditCardBills', args: ['bad-token'] }));
    assert.equal(res.success, false);
    assert.match(res.error.code, /^(UNAUTHORIZED|LOGIN_NOT_CONFIGURED)$/);
  });

  test('getCoffeeStats resolves from CoffeeService.js and still demands a valid session', () => {
    const h = makeHandler();
    const res = h.handlePost(signed({ action: 'dashboardCall', fn: 'getCoffeeStats', args: ['bad-token', {}] }));
    assert.equal(res.success, false);
    // Found (not FUNCTION_UNAVAILABLE) and refused: no login is configured here, so it fails closed.
    assert.match(res.error.code, /^(UNAUTHORIZED|LOGIN_NOT_CONFIGURED)$/);
  });

  test('rejects bad signature, non-allowlisted function, and invalid args', () => {
    let ran = false;
    const h = makeHandler({
      setupDatabaseSchema: () => { ran = true; },
      getAppInfo: () => ({ env: 'staging' })
    });

    assert.equal(
      h.handlePost(signed({ action: 'dashboardCall', fn: 'getAppInfo', args: [] }, 'wrong')).error.code,
      'INVALID_SIGNATURE'
    );
    assert.equal(
      h.handlePost(signed({ action: 'dashboardCall', fn: 'setupDatabaseSchema', args: [] })).error.code,
      'UNKNOWN_FUNCTION'
    );
    assert.equal(
      h.handlePost(signed({ action: 'dashboardCall', fn: 'getAppInfo', args: 'bad' })).error.code,
      'INVALID_ARGS'
    );
    assert.equal(
      h.handlePost(signed({ action: 'dashboardCall', fn: 'getAppInfo', args: [1, 2, 3, 4, 5, 6] })).error.code,
      'INVALID_ARGS'
    );
    assert.equal(ran, false);
  });

  test('maps thrown UNAUTHORIZED errors cleanly into envelope error', () => {
    const h = makeHandler({
      getSettings: () => { throw new Error('UNAUTHORIZED: Sesi berakhir.'); }
    });
    const res = h.handlePost(signed({ action: 'dashboardCall', fn: 'getSettings', args: ['expired'] }));
    assert.equal(res.success, false);
    assert.equal(res.error.code, 'UNAUTHORIZED');
    assert.equal(res.error.message, 'UNAUTHORIZED: Sesi berakhir.');
  });
});
