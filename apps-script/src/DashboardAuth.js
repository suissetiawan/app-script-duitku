/**
 * Suis Finance Tracker - Dashboard login (single owner)
 *
 * The Web App must stay "Anyone" so the Cloudflare Worker can POST chat events,
 * which also makes the dashboard URL public. Every dashboard data call therefore
 * requires a session token obtained by logging in with DASHBOARD_PASSWORD.
 *
 * Token: "v1.<expiryEpochSec>.<hmacHex>", HMAC-SHA256 keyed by the password.
 * Stateless: changing DASHBOARD_PASSWORD invalidates every existing session.
 */

const DASHBOARD_SESSION_DAYS = 30;
const DASHBOARD_MIN_PASSWORD_LENGTH = 12;
const DASHBOARD_MAX_FAILURES = 5;
const DASHBOARD_LOCKOUT_SECONDS = 15 * 60;
const DASHBOARD_FAILURE_CACHE_KEY = 'dashboard_login_failures';

function _dashAuthDeps() {
  const config = (typeof Config !== 'undefined') ? Config : require('./Config.js').Config;
  const auth = (typeof AuthSecurity !== 'undefined') ? AuthSecurity : require('./AuthSecurity.js');
  const cache = (typeof CacheService !== 'undefined') ? CacheService.getScriptCache() : null;
  return { config, auth, cache };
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

  /**
   * Returns the configured password, or throws a setup message.
   * Too-short passwords disable login entirely rather than accepting a weak secret.
   */
  _password() {
    const pw = DashboardAuth._deps().config.get('DASHBOARD_PASSWORD');
    if (!pw) {
      throw new Error('LOGIN_NOT_CONFIGURED: Script Property DASHBOARD_PASSWORD belum diisi.');
    }
    if (pw.length < DASHBOARD_MIN_PASSWORD_LENGTH) {
      throw new Error(`LOGIN_NOT_CONFIGURED: DASHBOARD_PASSWORD minimal ${DASHBOARD_MIN_PASSWORD_LENGTH} karakter.`);
    }
    return pw;
  },

  _sign(expiry, password) {
    return DashboardAuth._deps().auth.computeHmacSha256(`dashboard-session|v1|${expiry}`, password);
  },

  _failures() {
    const cache = DashboardAuth._deps().cache;
    if (!cache) return 0;
    return parseInt(cache.get(DASHBOARD_FAILURE_CACHE_KEY) || '0', 10) || 0;
  },

  _recordFailure() {
    const cache = DashboardAuth._deps().cache;
    if (!cache) return;
    cache.put(DASHBOARD_FAILURE_CACHE_KEY, String(DashboardAuth._failures() + 1), DASHBOARD_LOCKOUT_SECONDS);
  },

  _clearFailures() {
    const cache = DashboardAuth._deps().cache;
    if (cache) cache.remove(DASHBOARD_FAILURE_CACHE_KEY);
  },

  /**
   * Verifies the password and returns { token, expires_at }.
   * After DASHBOARD_MAX_FAILURES wrong attempts, login is locked for 15 minutes.
   */
  login(password) {
    const expected = DashboardAuth._password();
    if (DashboardAuth._failures() >= DASHBOARD_MAX_FAILURES) {
      throw new Error('LOGIN_LOCKED: Terlalu banyak percobaan gagal. Coba lagi dalam 15 menit.');
    }

    const auth = DashboardAuth._deps().auth;
    // Compare fixed-length digests so the comparison time does not depend on input length.
    const given = auth.computeHmacSha256(String(password || ''), 'dashboard-login');
    const want = auth.computeHmacSha256(expected, 'dashboard-login');
    if (!auth.timingSafeEqual(given, want)) {
      DashboardAuth._recordFailure();
      throw new Error('LOGIN_FAILED: Password salah.');
    }

    DashboardAuth._clearFailures();
    const expiry = DashboardAuth._nowSec() + DASHBOARD_SESSION_DAYS * 24 * 3600;
    return {
      token: `v1.${expiry}.${DashboardAuth._sign(expiry, expected)}`,
      expires_at: new Date(expiry * 1000).toISOString()
    };
  },

  /**
   * Throws UNAUTHORIZED unless the token is well-formed, unexpired and correctly signed.
   */
  verify(token) {
    const password = DashboardAuth._password();
    const parts = typeof token === 'string' ? token.split('.') : [];
    if (parts.length !== 3 || parts[0] !== 'v1' || !/^\d+$/.test(parts[1]) || !/^[0-9a-f]{64}$/.test(parts[2])) {
      throw new Error('UNAUTHORIZED: Silakan login.');
    }
    const expiry = parseInt(parts[1], 10);
    if (expiry <= DashboardAuth._nowSec()) {
      throw new Error('UNAUTHORIZED: Sesi berakhir, silakan login lagi.');
    }
    const auth = DashboardAuth._deps().auth;
    if (!auth.timingSafeEqual(DashboardAuth._sign(expiry, password), parts[2])) {
      throw new Error('UNAUTHORIZED: Silakan login.');
    }
    return true;
  }
};

/**
 * google.script.run entrypoint for the login form.
 */
function dashboardLogin(password) {
  return DashboardAuth.login(password);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { DashboardAuth, dashboardLogin, DASHBOARD_MAX_FAILURES, DASHBOARD_MIN_PASSWORD_LENGTH };
}
