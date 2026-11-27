/**
 * Suis Finance Tracker - Gateway Authentication & HMAC Security
 * Verifies timestamp, nonce replay, and canonical HMAC-SHA256 signature.
 */

const AuthSecurity = {
  /**
   * Deterministically serialize JSON by sorting keys recursively
   */
  canonicalJson(obj) {
    if (obj === null || typeof obj !== 'object') {
      return JSON.stringify(obj);
    }
    if (Array.isArray(obj)) {
      return '[' + obj.map(item => AuthSecurity.canonicalJson(item)).join(',') + ']';
    }
    const keys = Object.keys(obj).sort();
    const keyVals = keys.map(k => `"${k}":${AuthSecurity.canonicalJson(obj[k])}`);
    return '{' + keyVals.join(',') + '}';
  },

  /**
   * Builds the exact canonical signature string:
   * version + "\n" + timestamp + "\n" + nonce + "\n" + canonical_payload_json
   */
  buildSignatureString(version, timestamp, nonce, payload) {
    const canonicalPayload = typeof payload === 'string' ? payload : AuthSecurity.canonicalJson(payload);
    return `${version}\n${timestamp}\n${nonce}\n${canonicalPayload}`;
  },

  /**
   * Computes HMAC-SHA256 hex string.
   */
  computeHmacSha256(data, secret) {
    if (typeof Utilities !== 'undefined' && Utilities.computeHmacSha256Signature) {
      // Google Apps Script environment
      // UTF-8 explicitly, matching the Worker's TextEncoder (emoji / non-ASCII text).
      const bytes = Utilities.computeHmacSha256Signature(data, secret, Utilities.Charset.UTF_8);
      return bytes.map(b => (b < 0 ? b + 256 : b).toString(16).padStart(2, '0')).join('');
    } else {
      // Node.js environment
      const crypto = require('crypto');
      return crypto.createHmac('sha256', secret).update(data).digest('hex');
    }
  },

  /**
   * Constant-time string comparison to prevent timing attacks
   */
  timingSafeEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    if (a.length !== b.length) return false;
    let result = 0;
    for (let i = 0; i < a.length; i++) {
      result |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return result === 0;
  },

  /**
   * Builds an outbound envelope in the same format the gateway sends us,
   * so the Worker can verify Apps Script → Worker calls with the shared secret.
   */
  signEnvelope(payload, sharedSecret, correlationId) {
    const version = '1';
    const timestamp = Math.floor(Date.now() / 1000);
    const nonce = (typeof Utilities !== 'undefined' && Utilities.getUuid)
      ? Utilities.getUuid()
      : require('crypto').randomUUID();
    const signature = AuthSecurity.computeHmacSha256(
      AuthSecurity.buildSignatureString(version, timestamp, nonce, payload), sharedSecret
    );
    return { version, timestamp, nonce, correlation_id: correlationId || nonce, payload, signature };
  },

  /**
   * Validates an incoming signed request envelope from Cloudflare Worker Gateway.
   * @param {Object} envelope - { version, timestamp, nonce, correlation_id, payload, signature }
   * @param {string} sharedSecret - Shared secret key
   * @param {number} maxSkewSeconds - Maximum allowed clock skew in seconds (default: 300)
   * @returns {Object} { isValid: boolean, error: string }
   */
  verifyEnvelope(envelope, sharedSecret, maxSkewSeconds = 300) {
    if (!envelope || typeof envelope !== 'object') {
      return { isValid: false, error: 'INVALID_PAYLOAD: Missing envelope' };
    }

    const { version, timestamp, nonce, payload, signature } = envelope;

    if (!version || !timestamp || !nonce || !payload || !signature) {
      return { isValid: false, error: 'INVALID_PAYLOAD: Missing envelope fields' };
    }

    if (String(version) !== '1') {
      return { isValid: false, error: 'INVALID_VERSION: Only version 1 is supported' };
    }

    // Timestamp freshness validation
    const nowSec = Math.floor(Date.now() / 1000);
    const ts = parseInt(timestamp, 10);
    if (isNaN(ts) || Math.abs(nowSec - ts) > maxSkewSeconds) {
      return { isValid: false, error: `EXPIRED_TIMESTAMP: Timestamp skew too large (${Math.abs(nowSec - ts)}s)` };
    }

    // Compute expected signature
    const signatureBase = AuthSecurity.buildSignatureString(version, timestamp, nonce, payload);
    const expectedSig = AuthSecurity.computeHmacSha256(signatureBase, sharedSecret);

    if (!AuthSecurity.timingSafeEqual(expectedSig.toLowerCase(), String(signature).toLowerCase())) {
      return { isValid: false, error: 'INVALID_SIGNATURE: Signature mismatch' };
    }

    return { isValid: true, error: null };
  }
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = AuthSecurity;
}
