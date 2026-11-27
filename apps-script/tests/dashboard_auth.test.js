/**
 * Dashboard login: the Web App is public, so these checks are the only thing
 * standing between the internet and the owner's financial data.
 */
const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { DashboardAuth, dashboardLogin, DASHBOARD_MAX_FAILURES } = require('../src/DashboardAuth.js');
const AuthSecurity = require('../src/AuthSecurity.js');

const PASSWORD = 'synthetic-owner-pass-123';

function memoryCache() {
  const store = new Map();
  return {
    get: (k) => (store.has(k) ? store.get(k) : null),
    put: (k, v) => store.set(k, v),
    remove: (k) => store.delete(k)
  };
}

describe('DashboardAuth', () => {
  let now;
  let password;

  beforeEach(() => {
    now = 1_800_000_000;
    password = PASSWORD;
    DashboardAuth.deps = {
      config: { get: (name) => (name === 'DASHBOARD_PASSWORD' ? password : null) },
      auth: AuthSecurity,
      cache: memoryCache(),
      nowSec: () => now
    };
  });

  test('correct password returns a token that verifies', () => {
    const { token, expires_at } = dashboardLogin(PASSWORD);
    assert.match(token, /^v1\.\d+\.[0-9a-f]{64}$/);
    assert.equal(DashboardAuth.verify(token), true);
    assert.equal(expires_at, new Date((now + 30 * 86400) * 1000).toISOString());
  });

  test('wrong, empty or missing password is rejected', () => {
    assert.throws(() => DashboardAuth.login('wrong-password-xyz'), /LOGIN_FAILED/);
    assert.throws(() => DashboardAuth.login(''), /LOGIN_FAILED/);
    assert.throws(() => DashboardAuth.login(undefined), /LOGIN_FAILED/);
  });

  test('login is locked after repeated failures, even for the right password', () => {
    for (let i = 0; i < DASHBOARD_MAX_FAILURES; i++) {
      assert.throws(() => DashboardAuth.login('nope-nope-nope'), /LOGIN_FAILED/);
    }
    assert.throws(() => DashboardAuth.login(PASSWORD), /LOGIN_LOCKED/);
  });

  test('a successful login resets the failure counter', () => {
    for (let i = 0; i < DASHBOARD_MAX_FAILURES - 1; i++) {
      assert.throws(() => DashboardAuth.login('nope-nope-nope'), /LOGIN_FAILED/);
    }
    DashboardAuth.login(PASSWORD);
    for (let i = 0; i < DASHBOARD_MAX_FAILURES - 1; i++) {
      assert.throws(() => DashboardAuth.login('nope-nope-nope'), /LOGIN_FAILED/);
    }
    assert.ok(DashboardAuth.login(PASSWORD).token);
  });

  test('expired token is rejected', () => {
    const { token } = DashboardAuth.login(PASSWORD);
    now += 30 * 86400 + 1;
    assert.throws(() => DashboardAuth.verify(token), /UNAUTHORIZED: Sesi berakhir/);
  });

  test('tampered expiry or signature is rejected', () => {
    const { token } = DashboardAuth.login(PASSWORD);
    const [v, exp, sig] = token.split('.');
    assert.throws(() => DashboardAuth.verify(`${v}.${Number(exp) + 86400}.${sig}`), /UNAUTHORIZED/);
    const flipped = sig.slice(0, -1) + (sig.endsWith('0') ? '1' : '0');
    assert.throws(() => DashboardAuth.verify(`${v}.${exp}.${flipped}`), /UNAUTHORIZED/);
  });

  test('malformed tokens are rejected', () => {
    [undefined, null, '', 'abc', 'v1.123', 'v2.123.' + 'a'.repeat(64), 'v1.abc.' + 'a'.repeat(64), { token: 'x' }]
      .forEach(t => assert.throws(() => DashboardAuth.verify(t), /UNAUTHORIZED/));
  });

  test('changing DASHBOARD_PASSWORD invalidates existing sessions', () => {
    const { token } = DashboardAuth.login(PASSWORD);
    password = 'a-brand-new-password-456';
    assert.throws(() => DashboardAuth.verify(token), /UNAUTHORIZED/);
  });

  test('missing or too-short password disables login and verification (fail closed)', () => {
    password = null;
    assert.throws(() => DashboardAuth.login('anything'), /LOGIN_NOT_CONFIGURED/);
    assert.throws(() => DashboardAuth.verify('v1.1.' + 'a'.repeat(64)), /LOGIN_NOT_CONFIGURED/);
    password = 'short';
    assert.throws(() => DashboardAuth.login('short'), /LOGIN_NOT_CONFIGURED: .*12/);
  });
});
