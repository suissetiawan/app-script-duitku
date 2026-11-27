/**
 * Suis Finance Tracker - Dashboard login with a 6-digit PIN (single owner)
 *
 * The Web App must stay "Anyone" so the Cloudflare Worker can POST chat events,
 * which also makes the dashboard URL public. Every dashboard data call therefore
 * requires a session token obtained by logging in with DASHBOARD_PIN.
 *
 * A PIN has little entropy, so it is never used as a signing key:
 * - sessions are signed with DASHBOARD_SESSION_SECRET, a random value created
 *   automatically in Script Properties on first use;
 * - the token embeds only a keyed fingerprint of the PIN, so changing the PIN
 *   (or deleting the secret) revokes every session;
 * - wrong PINs are rate limited: 5 → locked 15 minutes, 15 within 6 hours → locked 6 hours.
 *
 * Token: "v2.<expiryEpochSec>.<hmacHex>".
 */

const DASHBOARD_SESSION_DAYS = 30;
const DASHBOARD_PIN_LENGTH = 6;
const DASHBOARD_SHORT_MAX_FAILURES = 5;
const DASHBOARD_SHORT_LOCK_SECONDS = 15 * 60;
const DASHBOARD_LONG_MAX_FAILURES = 15;
const DASHBOARD_LONG_LOCK_SECONDS = 6 * 60 * 60; // CacheService maximum
const DASHBOARD_SHORT_KEY = 'dashboard_pin_failures_15m';
const DASHBOARD_LONG_KEY = 'dashboard_pin_failures_6h';

function _dashAuthDeps() {
  const config = (typeof Config !== 'undefined') ? Config : require('./Config.js').Config;
  const auth = (typeof AuthSecurity !== 'undefined') ? AuthSecurity : require('./AuthSecurity.js');
  const cache = (typeof CacheService !== 'undefined') ? CacheService.getScriptCache() : null;
  const props = (typeof PropertiesService !== 'undefined') ? PropertiesService.getScriptProperties() : null;
  return {
    config,
    auth,
    cache,
    getSecret: () => (props ? props.getProperty('DASHBOARD_SESSION_SECRET') : null),
    setSecret: (v) => props && props.setProperty('DASHBOARD_SESSION_SECRET', v),
    setPin: (v) => props && props.setProperty('DASHBOARD_PIN', v),
    randomHex: () => (typeof Utilities !== 'undefined'
      ? (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '')
      : require('crypto').randomBytes(32).toString('hex'))
  };
}

/**
 * Returns null when the PIN is acceptable, otherwise a reason in Indonesian.
 */
function validatePinFormat(pin) {
  const p = String(pin === undefined || pin === null ? '' : pin);
  if (!new RegExp(`^\\d{${DASHBOARD_PIN_LENGTH}}$`).test(p)) return `PIN harus ${DASHBOARD_PIN_LENGTH} digit angka.`;
  if (/^(\d)\1+$/.test(p)) return 'PIN tidak boleh angka yang sama semua.';
  const digits = p.split('').map(Number);
  const steps = digits.slice(1).map((d, i) => d - digits[i]);
  if (steps.every(s => s === 1) || steps.every(s => s === -1)) return 'PIN tidak boleh angka berurutan.';
  return null;
}

const DashboardAuth = {
  /** Overridable in tests. */
  deps: null,

  _deps() {
    return DashboardAuth.deps || _dashAuthDeps();
  },

  _nowSec() {
    const d = DashboardAuth._deps();
    return d.nowSec ? d.nowSec() : Math.floor(Date.now() / 1000);
  },

  _pin() {
    const pin = DashboardAuth._deps().config.get('DASHBOARD_PIN');
    if (!pin) throw new Error('LOGIN_NOT_CONFIGURED: Script Property DASHBOARD_PIN belum diisi.');
    const problem = validatePinFormat(pin);
    if (problem) throw new Error(`LOGIN_NOT_CONFIGURED: DASHBOARD_PIN tidak valid. ${problem}`);
    return pin;
  },

  /** Random server-side signing secret, created on first use. */
  _secret() {
    const d = DashboardAuth._deps();
    let secret = d.getSecret();
    if (!secret || secret.length < 32) {
      secret = d.randomHex();
      d.setSecret(secret);
    }
    return secret;
  },

  _sign(expiry, pin) {
    const { auth } = DashboardAuth._deps();
    const secret = DashboardAuth._secret();
    const pinFingerprint = auth.computeHmacSha256(`pin|${pin}`, secret);
    return auth.computeHmacSha256(`dashboard-session|v2|${expiry}|${pinFingerprint}`, secret);
  },

  _count(key) {
    const cache = DashboardAuth._deps().cache;
    return cache ? (parseInt(cache.get(key) || '0', 10) || 0) : 0;
  },

  _recordFailure() {
    const cache = DashboardAuth._deps().cache;
    if (!cache) return;
    cache.put(DASHBOARD_SHORT_KEY, String(DashboardAuth._count(DASHBOARD_SHORT_KEY) + 1), DASHBOARD_SHORT_LOCK_SECONDS);
    cache.put(DASHBOARD_LONG_KEY, String(DashboardAuth._count(DASHBOARD_LONG_KEY) + 1), DASHBOARD_LONG_LOCK_SECONDS);
  },

  _clearFailures() {
    const cache = DashboardAuth._deps().cache;
    if (!cache) return;
    cache.remove(DASHBOARD_SHORT_KEY);
    cache.remove(DASHBOARD_LONG_KEY);
  },

  _assertNotLocked() {
    if (DashboardAuth._count(DASHBOARD_LONG_KEY) >= DASHBOARD_LONG_MAX_FAILURES) {
      throw new Error('LOGIN_LOCKED: Terlalu banyak PIN salah. Coba lagi dalam 6 jam.');
    }
    if (DashboardAuth._count(DASHBOARD_SHORT_KEY) >= DASHBOARD_SHORT_MAX_FAILURES) {
      throw new Error('LOGIN_LOCKED: Terlalu banyak PIN salah. Coba lagi dalam 15 menit.');
    }
  },

  /** Constant-time PIN check that also feeds the rate limiter. */
  _checkPin(candidate, expected) {
    DashboardAuth._assertNotLocked();
    const { auth } = DashboardAuth._deps();
    const given = auth.computeHmacSha256(String(candidate === undefined || candidate === null ? '' : candidate), 'dashboard-pin');
    const want = auth.computeHmacSha256(expected, 'dashboard-pin');
    if (!auth.timingSafeEqual(given, want)) {
      DashboardAuth._recordFailure();
      const left = DASHBOARD_SHORT_MAX_FAILURES - DashboardAuth._count(DASHBOARD_SHORT_KEY);
      throw new Error(left > 0 ? `LOGIN_FAILED: PIN salah. Sisa ${left} percobaan.` : 'LOGIN_LOCKED: Terlalu banyak PIN salah. Coba lagi dalam 15 menit.');
    }
    DashboardAuth._clearFailures();
  },

  _issue(pin) {
    const expiry = DashboardAuth._nowSec() + DASHBOARD_SESSION_DAYS * 24 * 3600;
    return {
      token: `v2.${expiry}.${DashboardAuth._sign(expiry, pin)}`,
      expires_at: new Date(expiry * 1000).toISOString()
    };
  },

  login(pin) {
    const expected = DashboardAuth._pin();
    DashboardAuth._checkPin(pin, expected);
    return DashboardAuth._issue(expected);
  },

  /** Throws UNAUTHORIZED unless the token is well-formed, unexpired and correctly signed. */
  verify(token) {
    const pin = DashboardAuth._pin();
    const parts = typeof token === 'string' ? token.split('.') : [];
    if (parts.length !== 3 || parts[0] !== 'v2' || !/^\d+$/.test(parts[1]) || !/^[0-9a-f]{64}$/.test(parts[2])) {
      throw new Error('UNAUTHORIZED: Silakan masuk dengan PIN.');
    }
    const expiry = parseInt(parts[1], 10);
    if (expiry <= DashboardAuth._nowSec()) {
      throw new Error('UNAUTHORIZED: Sesi berakhir, silakan masuk lagi.');
    }
    if (!DashboardAuth._deps().auth.timingSafeEqual(DashboardAuth._sign(expiry, pin), parts[2])) {
      throw new Error('UNAUTHORIZED: Silakan masuk dengan PIN.');
    }
    return true;
  },

  /**
   * Changes DASHBOARD_PIN. Requires a valid session AND the current PIN.
   * Returns a fresh token; every other session is revoked by the PIN change.
   */
  changePin(token, currentPin, newPin) {
    DashboardAuth.verify(token);
    const expected = DashboardAuth._pin();
    DashboardAuth._checkPin(currentPin, expected);
    const problem = validatePinFormat(newPin);
    if (problem) throw new Error(`INVALID_PIN: ${problem}`);
    if (String(newPin) === expected) throw new Error('INVALID_PIN: PIN baru harus berbeda dari PIN lama.');
    DashboardAuth._deps().setPin(String(newPin));
    return DashboardAuth._issue(String(newPin));
  }
};

/** google.script.run entrypoints. */
function dashboardLogin(pin) {
  return DashboardAuth.login(pin);
}

function dashboardChangePin(token, currentPin, newPin) {
  return DashboardAuth.changePin(token, currentPin, newPin);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    DashboardAuth,
    dashboardLogin,
    dashboardChangePin,
    validatePinFormat,
    DASHBOARD_SHORT_MAX_FAILURES,
    DASHBOARD_LONG_MAX_FAILURES
  };
}
