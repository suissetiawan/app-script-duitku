/**
 * Numi Gateway - Cloudflare Worker & Queue Consumer
 * Handles public webhooks, signature validation, queueing, and Apps Script execution.
 */

import { signEnvelope, verifyEnvelope } from './signer.js';
import { deliverNotification, isStaging, labelForEnv } from './notify.js';
import { verifySlackSignature, normalizeSlackEvent, sendSlackReply } from './slack.js';
import { handleSlackCommand } from './slashCommands.js';
import { handleSlackInteraction } from './interactions.js';
import { verifyTelegramSecret, normalizeTelegramUpdate, sendTelegramReply } from './telegram.js';

// Apps Script must answer before the Worker's waitUntil budget (~30s) runs out,
// otherwise the runtime kills the task silently and the user never gets a reply.
const GAS_TIMEOUT_MS = 25000;

/**
 * Posts a Slack message without letting a Slack API failure crash the caller.
 * Slack errors (missing_scope, not_in_channel, invalid_auth) are logged so they show up in `wrangler tail`.
 */
async function safeSlackReply(token, replyCtx, text, buttons = null) {
  if (!token) {
    console.error('[Slack] SLACK_BOT_TOKEN is not configured; cannot reply.');
    return false;
  }
  try {
    await sendSlackReply(token, replyCtx.channel, replyCtx.thread_ts, text, buttons);
    console.log('[Slack] Reply posted.');
    return true;
  } catch (err) {
    console.error('[Slack] Reply failed:', err.message);
    return false;
  }
}

const MAX_NOTIFICATIONS_PER_EVENT = 5;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * Best-effort replay protection for /internal/notify: remembers nonces in the
 * colo-local Cache API for the signature validity window. Not available in tests.
 */
async function nonceSeenBefore(nonce) {
  if (typeof caches === 'undefined' || !caches.default) return false;
  const key = new Request(`https://nonce.internal/${encodeURIComponent(nonce)}`);
  if (await caches.default.match(key)) return true;
  await caches.default.put(key, new Response('1', { headers: { 'Cache-Control': 'max-age=600' } }));
  return false;
}

/**
 * POST /internal/notify — called by Apps Script (daily report, test message).
 * Body: envelope signed with GATEWAY_SHARED_SECRET, payload { action: 'notify', notification }.
 */
async function handleInternalNotify(request, env) {
  let envelope;
  try {
    envelope = await request.json();
  } catch (e) {
    return json({ ok: false, error: 'INVALID_JSON' }, 400);
  }
  const verif = await verifyEnvelope(envelope, (env.GATEWAY_SHARED_SECRET || '').trim());
  if (!verif.isValid) {
    console.warn('[notify] Rejected:', verif.error);
    return json({ ok: false, error: verif.error }, verif.error === 'NOT_CONFIGURED' ? 500 : 401);
  }
  if (await nonceSeenBefore(envelope.nonce)) {
    return json({ ok: false, error: 'REPLAYED' }, 409);
  }
  const payload = envelope.payload || {};
  if (payload.action !== 'notify') return json({ ok: false, error: 'UNKNOWN_ACTION' }, 400);

  const result = await deliverNotification(env, payload.notification);
  const t = payload.notification && payload.notification.timings;
  const timing = t && typeof t === 'object'
    ? ' ' + ['load', 'ai', 'save', 'alerts', 'elapsed'].filter(k => Number.isFinite(t[`${k}_ms`])).map(k => `${k}=${t[`${k}_ms`]}ms`).join(' ')
    : '';
  console.log(`[notify] ${payload.notification && payload.notification.kind} → ${result.ok ? 'sent' : result.error}${timing}`);
  return json(result, result.ok ? 200 : 502);
}

const gateway = {
  /**
   * HTTP Webhook Ingestion Router
   */
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // 1. Health check
    if (url.pathname === '/health' && request.method === 'GET') {
      return new Response(JSON.stringify({
        status: 'healthy',
        service: 'numi-gateway',
        environment: isStaging(env) ? 'staging' : 'production',
        version: env.APP_VERSION || 'unversioned'
      }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Short link to the dashboard PWA on Cloudflare Pages.
    if ((url.pathname === '/' || url.pathname === '/dashboard') && request.method === 'GET') {
      const target = (env.DASHBOARD_URL || '').trim();
      if (!target) {
        return new Response('Dashboard belum dikonfigurasi', { status: 503 });
      }
      return new Response(null, {
        status: 302,
        headers: { Location: target, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }
      });
    }

    // 2. Slack Webhook
    if (url.pathname === '/webhooks/slack/events' && request.method === 'POST') {
      const rawBody = await request.text();
      const signingSecret = (env.SLACK_SIGNING_SECRET || '').trim();
      if (!signingSecret) {
        console.error('SLACK_SIGNING_SECRET is not configured; rejecting Slack request.');
        return new Response('Gateway not configured', { status: 500 });
      }

      // Verify Slack Request Signature
      const verif = await verifySlackSignature(rawBody, request.headers, signingSecret);
      if (!verif.isValid) {
        console.warn('Slack signature check failed:', verif.error);
        return new Response(JSON.stringify({ error: verif.error }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' }
        });
      }

      let parsed;
      try {
        parsed = JSON.parse(rawBody);
      } catch (e) {
        return new Response('Invalid JSON', { status: 400 });
      }

      const normResult = normalizeSlackEvent(parsed);

      // Handle URL Verification Challenge
      if (normResult.isChallenge) {
        return new Response(JSON.stringify({ challenge: normResult.challenge }), {
          headers: { 'Content-Type': 'application/json' }
        });
      }

      if (normResult.ignore) {
        console.log(`[Slack] Ignored event: ${normResult.reason}`);
        return new Response('OK', { status: 200 });
      }

      // Slack re-sends an event when it thinks the first delivery failed.
      // The first delivery is already being processed, so drop retries to avoid double-saving.
      const retryNum = request.headers.get('x-slack-retry-num');
      if (retryNum) {
        console.log(`[Slack] Dropped retry #${retryNum} (${request.headers.get('x-slack-retry-reason') || 'unknown'}) for ${normResult.normalized.event_id}`);
        return new Response('OK', { status: 200, headers: { 'X-Slack-No-Retry': '1' } });
      }

      // Owner allowlist enforcement
      const ownerSlackId = (env.OWNER_SLACK_USER_ID || '').trim();
      if (!ownerSlackId) {
        console.error('OWNER_SLACK_USER_ID is not configured; ignoring all Slack messages.');
        return new Response('OK', { status: 200 });
      }
      if (normResult.normalized.user_id !== ownerSlackId) {
        console.warn(`Ignored message from unauthorized Slack user: ${normResult.normalized.user_id} (expected ${ownerSlackId})`);
        return new Response('OK', { status: 200 });
      }

      // Enqueue for async processing
      if (env.INBOUND_QUEUE) {
        await env.INBOUND_QUEUE.send(normResult.normalized);
      } else {
        // Direct execution fallback if running without Cloudflare Queues
        console.log(`[Slack] Dispatching direct event: ${normResult.normalized.event_id}`);
        ctx.waitUntil(processEventDirect(normResult.normalized, env));
      }

      // Fast ACK to Slack (< 3 seconds platform requirement)
      return new Response('OK', { status: 200 });
    }

    // Slack slash command (/numi): read-only summaries, answered ephemerally
    if (url.pathname === '/webhooks/slack/commands' && request.method === 'POST') {
      return handleSlackCommand(request, env, ctx);
    }

    // Slack buttons (Interactivity): a click is handled like the owner typing the button's value
    if (url.pathname === '/webhooks/slack/interactions' && request.method === 'POST') {
      return handleSlackInteraction(request, env, ctx, async (event) => {
        if (env.INBOUND_QUEUE) await env.INBOUND_QUEUE.send(event);
        else ctx.waitUntil(processEventDirect(event, env));
      });
    }

    // Apps Script → Worker: daily report / test notifications
    if (url.pathname === '/internal/notify' && request.method === 'POST') {
      return handleInternalNotify(request, env);
    }

    // 3. Telegram Webhook
    if (url.pathname === '/webhooks/telegram' && request.method === 'POST') {
      const secretToken = env.TELEGRAM_WEBHOOK_SECRET;
      const verif = verifyTelegramSecret(request.headers, secretToken);
      if (!verif.isValid) {
        return new Response('Unauthorized', { status: 401 });
      }

      const update = await request.json();
      const normResult = normalizeTelegramUpdate(update);

      if (normResult.ignore) {
        return new Response('OK', { status: 200 });
      }

      // Owner allowlist enforcement
      const ownerTelegramId = (env.OWNER_TELEGRAM_USER_ID || '').trim();
      if (!ownerTelegramId || String(normResult.normalized.user_id) !== ownerTelegramId) {
        console.warn(`Ignored message from unauthorized Telegram user: ${normResult.normalized.user_id}`);
        return new Response('OK', { status: 200 });
      }

      if (env.INBOUND_QUEUE) {
        await env.INBOUND_QUEUE.send(normResult.normalized);
      } else {
        ctx.waitUntil(processEventDirect(normResult.normalized, env));
      }

      return new Response('OK', { status: 200 });
    }

    return new Response('Not Found', { status: 404 });
  },

  /**
   * Cloudflare Queue Consumer
   */
  async queue(batch, env, ctx) {
    for (const msg of batch.messages) {
      try {
        await processEventDirect(msg.body, env);
        msg.ack();
      } catch (err) {
        console.error('Failed to process message from queue:', err);
        msg.retry();
      }
    }
  },

  processEventDirect
};

/**
 * Bridge: Signs envelope, posts to Apps Script, and delivers reply to chat platform
 */
async function processEventDirect(normalizedEvent, env) {
  const webappUrl = (env.APPS_SCRIPT_WEBAPP_URL || '').trim();
  const gatewaySecret = (env.GATEWAY_SHARED_SECRET || '').trim();
  const slackBotToken = (env.SLACK_BOT_TOKEN || '').trim();
  const telegramBotToken = (env.TELEGRAM_BOT_TOKEN || '').trim();
  const replyCtx = normalizedEvent.reply_context || {};
  const isSlack = normalizedEvent.channel === 'slack';
  // Every staging reply is labelled so a test bot can never be mistaken for the real one.
  const label = (text) => labelForEnv(env, text);

  const replyError = async (text) => {
    if (isSlack) await safeSlackReply(slackBotToken, replyCtx, label(text));
  };

  const missing = [!webappUrl && 'APPS_SCRIPT_WEBAPP_URL', !gatewaySecret && 'GATEWAY_SHARED_SECRET'].filter(Boolean);
  if (missing.length) {
    console.error(`Gateway secrets not configured: ${missing.join(', ')}`);
    await replyError(`⚠️ Gateway belum dikonfigurasi: ${missing.join(', ')} kosong.`);
    return;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GAS_TIMEOUT_MS);

  try {
    const payload = { action: 'processEvent', event: normalizedEvent };
    const envelope = await signEnvelope(payload, gatewaySecret, normalizedEvent.event_id);
    const startedAt = Date.now();
    console.log(`[processEventDirect] Posting ${normalizedEvent.event_id} to Apps Script`);

    const gasResponse = await fetch(webappUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(envelope),
      redirect: 'follow',
      signal: controller.signal
    });

    const rawText = await gasResponse.text();
    console.log(`[processEventDirect] Apps Script HTTP ${gasResponse.status} in ${Date.now() - startedAt}ms`);

    if (!gasResponse.ok) {
      console.error(`Apps Script error body:`, rawText.substring(0, 300));
      let msg = `⚠️ Gagal menghubungi server Apps Script (HTTP ${gasResponse.status}).`;
      if (gasResponse.status === 401 || gasResponse.status === 403) {
        msg += `\nPastikan Web App Apps Script di-deploy dengan *Who has access: Anyone*.`;
      }
      await replyError(msg);
      return;
    }

    let gasResult;
    try {
      gasResult = JSON.parse(rawText);
    } catch (e) {
      // Apps Script returns an HTML page (login / error) when the deployment URL or access is wrong.
      console.error('Apps Script returned non-JSON:', rawText.substring(0, 300));
      await replyError('⚠️ Apps Script membalas bukan JSON. Cek URL deployment Web App dan aksesnya (Anyone).');
      return;
    }

    const t = (gasResult && (gasResult.timings || (gasResult.data && gasResult.data.timings))) || null;
    if (t) {
      const parts = ['load', 'ai', 'save', 'alerts', 'deliver', 'total'].filter(k => Number.isFinite(t[`${k}_ms`])).map(k => `${k}=${t[`${k}_ms`]}ms`);
      console.log(`[processEventDirect] timings ${parts.join(' ')}`);
    }

    // Apps Script already posted the reply (and alerts) itself via /internal/notify.
    if (gasResult && gasResult.reply_delivered) {
      console.log('[processEventDirect] Reply delivered by Apps Script.');
      return;
    }

    if (gasResult && gasResult.success && gasResult.data && gasResult.data.reply) {
      const replyText = label(gasResult.data.reply.text);
      if (isSlack) {
        await safeSlackReply(slackBotToken, replyCtx, replyText, gasResult.data.reply.buttons);
      } else if (normalizedEvent.channel === 'telegram' && telegramBotToken) {
        await sendTelegramReply(telegramBotToken, replyCtx.chat_id, replyText, replyCtx.message_id);
      }

      // Daily-limit alerts go to the configured alert channel, after the chat reply.
      const notifications = Array.isArray(gasResult.data.notifications) ? gasResult.data.notifications : [];
      for (const n of notifications.slice(0, MAX_NOTIFICATIONS_PER_EVENT)) {
        const res = await deliverNotification(env, n);
        if (!res.ok) console.error(`[notify] Alert not delivered: ${res.error}`);
      }
    } else {
      const errInfo = (gasResult && gasResult.error) || {};
      console.error('Apps Script returned error:', errInfo.code, errInfo.message);
      await replyError(`Waduh, ada kendala: ${errInfo.message || 'tidak diketahui'}`);
    }
  } catch (err) {
    if (err.name === 'AbortError') {
      console.error(`Apps Script did not answer within ${GAS_TIMEOUT_MS}ms`);
      // Apps Script keeps running after we stop waiting, so the message may still be saved.
      // Never suggest resending blindly: that creates a duplicate transaction.
      // Apps Script posts the reply itself when it is done (ApiHandler._deliverToChat), but
      // Google stops a run at 6 minutes, so say what to do if nothing arrives by then.
      const command = (env.SLASH_COMMAND_NAME || '').trim() || (isStaging(env) ? '/numi-staging' : '/numi');
      await replyError('⏳ Numi masih memproses pesanmu, balasannya menyusul di sini ya. Jangan kirim ulang dulu supaya tidak tercatat dua kali.' +
        `\nKalau lebih dari 6 menit belum ada balasan, cek \`${command} terakhir\`. Belum ada di sana? Kirim ulang saja.`);
    } else {
      console.error('Error in processEventDirect:', err);
      await replyError(`⚠️ Terjadi error internal gateway: ${err.message}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

export default gateway;
