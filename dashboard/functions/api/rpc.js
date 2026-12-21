/**
 * Cloudflare Pages Function: POST /api/rpc
 * Same-origin proxy from the Numi PWA to Apps Script `doPost` (`action: "dashboardCall"`).
 * Keeps `APPS_SCRIPT_WEBAPP_URL` and `GATEWAY_SHARED_SECRET` strictly on the server.
 */

const ALLOWED_FUNCTIONS = new Set([
  'getAppInfo', 'dashboardLogin', 'dashboardChangePin',
  'getOverview', 'getDashboardSummary', 'getMonthlyReview', 'getReport',
  'listTransactions', 'createTransaction', 'updateTransaction', 'reverseTransaction',
  'listAccounts', 'listCategories', 'listBudgets', 'saveBudget',
  'listDebts', 'createDebt', 'recordDebtPayment', 'cancelDebt',
  'getCoffeeStats', 'saveCoffeeSettings', 'getCreditCardBills',
  'getSettings', 'saveAccount', 'saveCategory', 'listBudgetSettings',
  'saveBudgetSetting', 'savePeriodSettings',
  'saveNotificationSettings', 'sendTestReport', 'sendTestMonthlyReport'
]);

const GAS_TIMEOUT_MS = 28000;

export function canonicalJson(obj) {
  if (obj === null || typeof obj !== 'object') return JSON.stringify(obj);
  if (Array.isArray(obj)) return '[' + obj.map((item) => canonicalJson(item)).join(',') + ']';
  const keys = Object.keys(obj).sort();
  return '{' + keys.map((k) => `"${k}":${canonicalJson(obj[k])}`).join(',') + '}';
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
  const sigBytes = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return Array.from(new Uint8Array(sigBytes)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function signEnvelope(payload, secret) {
  const version = '1';
  const timestamp = Math.floor(Date.now() / 1000);
  const nonce = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2, 14);
  const correlation_id = `corr_${Math.random().toString(36).slice(2, 8)}`;
  const signature = await computeHmacSha256(`${version}\n${timestamp}\n${nonce}\n${canonicalJson(payload)}`, secret);
  return { version, timestamp, nonce, correlation_id, payload, signature };
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store'
    }
  });
}

export async function handleRpcRequest(request, env, fetchImpl = fetch) {
  if (request.method !== 'POST') {
    return json({ ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Gunakan POST.' } }, 405);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: { code: 'INVALID_JSON', message: 'Body JSON tidak valid.' } }, 400);
  }

  const fn = body && typeof body.fn === 'string' ? body.fn : '';
  if (!ALLOWED_FUNCTIONS.has(fn)) {
    return json({ ok: false, error: { code: 'UNKNOWN_FUNCTION', message: 'Fungsi dashboard tidak dikenal.' } }, 400);
  }

  const args = body && body.args !== undefined ? body.args : [];
  if (!Array.isArray(args) || args.length > 5) {
    return json({ ok: false, error: { code: 'INVALID_ARGS', message: 'Argumen tidak valid.' } }, 400);
  }

  const webappUrl = String((env && env.APPS_SCRIPT_WEBAPP_URL) || '').trim();
  const secret = String((env && env.GATEWAY_SHARED_SECRET) || '').trim();
  if (!webappUrl || !secret) {
    return json({
      ok: false,
      error: { code: 'SERVER_NOT_CONFIGURED', message: 'Server dashboard belum dikonfigurasi (APPS_SCRIPT_WEBAPP_URL / GATEWAY_SHARED_SECRET).' }
    }, 500);
  }

  const envelope = await signEnvelope({ action: 'dashboardCall', fn, args }, secret);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GAS_TIMEOUT_MS);

  try {
    const res = await fetchImpl(webappUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(envelope),
      redirect: 'follow',
      signal: controller.signal
    });

    const raw = await res.text();
    if (!res.ok) {
      return json({
        ok: false,
        error: { code: 'UPSTREAM_ERROR', message: `Apps Script mengembalikan HTTP ${res.status}.` }
      }, 502);
    }

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return json({
        ok: false,
        error: { code: 'UPSTREAM_INVALID_JSON', message: 'Apps Script tidak mengembalikan JSON. Pastikan Web App diakses Anyone.' }
      }, 502);
    }

    if (parsed && parsed.success) {
      return json({ ok: true, data: parsed.data }, 200);
    }

    const err = (parsed && parsed.error) || {};
    const msg = String(err.message || 'Terjadi kesalahan.');
    const status = /UNAUTHORIZED|LOGIN_NOT_CONFIGURED|LOGIN_FAILED|LOGIN_LOCKED/.test(msg) ? 401 : 400;
    return json({ ok: false, error: { code: err.code || 'DASHBOARD_ERROR', message: msg } }, status);
  } catch (err) {
    const isAbort = err && err.name === 'AbortError';
    return json({
      ok: false,
      error: {
        code: isAbort ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNREACHABLE',
        message: isAbort ? 'Permintaan ke Apps Script habis waktu, coba lagi.' : 'Gagal menghubungi server Apps Script.'
      }
    }, 502);
  } finally {
    clearTimeout(timer);
  }
}

export async function onRequestPost(context) {
  return handleRpcRequest(context.request, context.env);
}
