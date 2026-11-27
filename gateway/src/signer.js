/**
 * Suis Finance Tracker Gateway - Envelope Signer
 * Uses Web Crypto API (compatible with Cloudflare Workers & Node 18+)
 */

function canonicalJson(obj) {
  if (obj === null || typeof obj !== 'object') {
    return JSON.stringify(obj);
  }
  if (Array.isArray(obj)) {
    return '[' + obj.map(item => canonicalJson(item)).join(',') + ']';
  }
  const keys = Object.keys(obj).sort();
  const keyVals = keys.map(k => `"${k}":${canonicalJson(obj[k])}`);
  return '{' + keyVals.join(',') + '}';
}

async function computeHmacSha256(data, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signatureBytes = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  const hex = Array.from(new Uint8Array(signatureBytes))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
  return hex;
}

async function signEnvelope(payload, secret, correlationId = null) {
  const version = '1';
  const timestamp = Math.floor(Date.now() / 1000);
  const nonce = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15);
  const corrId = correlationId || `corr_${Math.random().toString(36).substring(2, 8)}`;

  const canonicalPayload = canonicalJson(payload);
  const sigBase = `${version}\n${timestamp}\n${nonce}\n${canonicalPayload}`;
  const signature = await computeHmacSha256(sigBase, secret);

  return {
    version,
    timestamp,
    nonce,
    correlation_id: corrId,
    payload,
    signature
  };
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Verifies an envelope signed by Apps Script (same format as signEnvelope).
 * @returns {Promise<{isValid: boolean, error: string|null}>}
 */
async function verifyEnvelope(envelope, secret, maxSkewSeconds = 300) {
  if (!secret) return { isValid: false, error: 'NOT_CONFIGURED' };
  if (!envelope || typeof envelope !== 'object') return { isValid: false, error: 'MISSING_ENVELOPE' };
  const { version, timestamp, nonce, payload, signature } = envelope;
  if (String(version) !== '1' || !timestamp || !nonce || !payload || !signature) {
    return { isValid: false, error: 'MALFORMED_ENVELOPE' };
  }
  const ts = parseInt(timestamp, 10);
  if (isNaN(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > maxSkewSeconds) {
    return { isValid: false, error: 'STALE_TIMESTAMP' };
  }
  const expected = await computeHmacSha256(`${version}\n${ts}\n${nonce}\n${canonicalJson(payload)}`, secret);
  if (!timingSafeEqual(expected, String(signature).toLowerCase())) {
    return { isValid: false, error: 'INVALID_SIGNATURE' };
  }
  return { isValid: true, error: null };
}

export {
  canonicalJson,
  computeHmacSha256,
  signEnvelope,
  verifyEnvelope
};
