/**
 * Dashboard PIN login. The Web App is public, so these checks are the only thing
 * between the internet and the owner's financial data. A 6-digit PIN is weak on
 * its own, so the tests pin the compensating controls: rate limiting, a separate
 * random signing secret, and revocation on PIN change.
 */
const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const {
  DashboardAuth, dashboardLogin, dashboardChangePin, validatePinFormat,
  DASHBOARD_SHORT_MAX_FAILURES, DASHBOARD_LONG_MAX_FAILURES
} = require('../src/DashboardAuth.js');
const AuthSecurity = require('../src/AuthSecurity.js');

const PIN = '480913';

function memoryCache() {
  const store = new Map();
  return {
    store,
    get: (k) => (store.has(k) ? store.get(k) : null),
    put: (k, v) => store.set(k, v),
    remove: (k) => store.delete(k)
  };
}

describe('validatePinFormat', () => {
  test('accepts a non-trivial 6-digit PIN', () => {
    assert.equal(validatePinFormat('480913'), null);
  });
  test('rejects wrong length, non-digits, repeated and sequential PINs', () => {
    ['', '12345', '1234567', '12a456', ' 48091', '000000', '777777', '123456', '654321', '345678', null, undefined]
      .forEach(p => assert.ok(validatePinFormat(p), `should reject ${p}`));
  });
});

describe('DashboardAuth (PIN)', () => {
  let now, pin, secret, cache;

  beforeEach(() => {
    now = 1_800_000_000;
    pin = PIN;
    secret = null;
    cache = memoryCache();
    DashboardAuth.deps = {
      config: { get: (name) => (name === 'DASHBOARD_PIN' ? pin : null) },
      auth: AuthSecurity,
      cache,
      nowSec: () => now,
      getSecret: () => secret,
      setSecret: (v) => { secret = v; },
      setPin: (v) => { pin = v; },
      randomHex: () => require('crypto').randomBytes(32).toString('hex')
    };
  });

  test('correct PIN returns a 30-day token that verifies', () => {
    const { token, expires_at } = dashboardLogin(PIN);
    assert.match(token, /^v2\.\d+\.[0-9a-f]{64}$/);
    assert.equal(DashboardAuth.verify(token), true);
    assert.equal(expires_at, new Date((now + 30 * 86400) * 1000).toISOString());
  });

  test('signing secret is random, created once, and not derived from the PIN', () => {
    dashboardLogin(PIN);
    const first = secret;
    assert.match(first, /^[0-9a-f]{64}$/);
    dashboardLogin(PIN);
    assert.equal(secret, first);
  });

  test('token cannot be verified with a guessed PIN-only key (offline brute force resistance)', () => {
    const { token } = dashboardLogin(PIN);
    const [, exp, sig] = token.split('.');
    const naive = AuthSecurity.computeHmacSha256(`dashboard-session|v2|${exp}`, PIN);
    assert.notEqual(naive, sig);
  });

  test('wrong PIN is rejected and reports remaining attempts', () => {
    assert.throws(() => DashboardAuth.login('111222'), /LOGIN_FAILED: PIN salah\. Sisa 4/);
    assert.throws(() => DashboardAuth.login(''), /LOGIN_FAILED/);
    assert.throws(() => DashboardAuth.login(undefined), /LOGIN_FAILED/);
  });

  test('5 wrong PINs lock login for 15 minutes, even for the right PIN', () => {
    for (let i = 0; i < DASHBOARD_SHORT_MAX_FAILURES - 1; i++) {
      assert.throws(() => DashboardAuth.login('111222'), /LOGIN_FAILED/);
    }
    assert.throws(() => DashboardAuth.login('111222'), /LOGIN_LOCKED.*15 menit/);
    assert.throws(() => DashboardAuth.login(PIN), /LOGIN_LOCKED.*15 menit/);
  });

  test('15 wrong PINs within 6 hours lock login for 6 hours', () => {
    cache.put('dashboard_pin_failures_6h', String(DASHBOARD_LONG_MAX_FAILURES));
    assert.throws(() => DashboardAuth.login(PIN), /LOGIN_LOCKED.*6 jam/);
  });

  test('a successful login resets the short failure counter', () => {
    for (let i = 0; i < DASHBOARD_SHORT_MAX_FAILURES - 1; i++) {
      assert.throws(() => DashboardAuth.login('111222'), /LOGIN_FAILED/);
    }
    assert.ok(DashboardAuth.login(PIN).token);
    assert.throws(() => DashboardAuth.login('111222'), /Sisa 4/);
  });

  test('expired, tampered and malformed tokens are rejected', () => {
    const { token } = DashboardAuth.login(PIN);
    const [v, exp, sig] = token.split('.');
    assert.throws(() => DashboardAuth.verify(`${v}.${Number(exp) + 86400}.${sig}`), /UNAUTHORIZED/);
    [undefined, null, '', 'abc', 'v1.1.' + 'a'.repeat(64), 'v2.x.' + 'a'.repeat(64), { t: 1 }]
      .forEach(t => assert.throws(() => DashboardAuth.verify(t), /UNAUTHORIZED/));
    now += 30 * 86400 + 1;
    assert.throws(() => DashboardAuth.verify(token), /Sesi berakhir/);
  });

  test('deleting the session secret revokes existing sessions', () => {
    const { token } = DashboardAuth.login(PIN);
    secret = null;
    assert.throws(() => DashboardAuth.verify(token), /UNAUTHORIZED/);
  });

  test('missing or trivial DASHBOARD_PIN disables login (fail closed)', () => {
    pin = null;
    assert.throws(() => DashboardAuth.login('480913'), /LOGIN_NOT_CONFIGURED/);
    pin = '123456';
    assert.throws(() => DashboardAuth.login('123456'), /LOGIN_NOT_CONFIGURED.*berurutan/);
  });

  test('changePin needs a valid session and the current PIN, and revokes old sessions', () => {
    const { token } = DashboardAuth.login(PIN);
    const other = DashboardAuth.login(PIN).token;

    assert.throws(() => dashboardChangePin('bad', PIN, '592047'), /UNAUTHORIZED/);
    assert.throws(() => dashboardChangePin(token, '111222', '592047'), /LOGIN_FAILED/);
    assert.throws(() => dashboardChangePin(token, PIN, '123456'), /INVALID_PIN.*berurutan/);
    assert.throws(() => dashboardChangePin(token, PIN, PIN), /INVALID_PIN.*berbeda/);

    const fresh = dashboardChangePin(token, PIN, '592047');
    assert.equal(pin, '592047');
    assert.equal(DashboardAuth.verify(fresh.token), true);
    assert.throws(() => DashboardAuth.verify(other), /UNAUTHORIZED/);
    assert.throws(() => DashboardAuth.login(PIN), /LOGIN_FAILED/);
  });
});
