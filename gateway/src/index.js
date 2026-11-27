/**
 * Suis Finance Tracker Gateway - Cloudflare Worker & Queue Consumer
 * Handles public webhooks, signature validation, queueing, and Apps Script execution.
 */

import { signEnvelope } from './signer.js';
import { verifySlackSignature, normalizeSlackEvent, sendSlackReply } from './slack.js';
import { verifyTelegramSecret, normalizeTelegramUpdate, sendTelegramReply } from './telegram.js';

// Apps Script must answer before the Worker's waitUntil budget (~30s) runs out,
// otherwise the runtime kills the task silently and the user never gets a reply.
const GAS_TIMEOUT_MS = 25000;

/**
 * Posts a Slack message without letting a Slack API failure crash the caller.
 * Slack errors (missing_scope, not_in_channel, invalid_auth) are logged so they show up in `wrangler tail`.
 */
async function safeSlackReply(token, replyCtx, text) {
  if (!token) {
    console.error('[Slack] SLACK_BOT_TOKEN is not configured; cannot reply.');
    return false;
  }
  try {
    await sendSlackReply(token, replyCtx.channel, replyCtx.thread_ts, text);
    console.log('[Slack] Reply posted.');
    return true;
  } catch (err) {
    console.error('[Slack] Reply failed:', err.message);
    return false;
  }
}

function isStaging(env) {
  return String(env.ENVIRONMENT || '').toLowerCase() === 'staging';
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
        service: 'suis-finance-gateway',
        environment: isStaging(env) ? 'staging' : 'production',
        version: env.APP_VERSION || 'unversioned'
      }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Short link to the dashboard. The dashboard lives on the Apps Script Web App
    // (same URL the gateway posts to) and has its own login, so this is only a redirect.
    if ((url.pathname === '/' || url.pathname === '/dashboard') && request.method === 'GET') {
      const target = (env.APPS_SCRIPT_WEBAPP_URL || '').trim();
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
  const label = (text) => (isStaging(env) ? `🧪 [STAGING] ${text}` : text);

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

    if (gasResult && gasResult.success && gasResult.data && gasResult.data.reply) {
      const replyText = label(gasResult.data.reply.text);
      if (isSlack) {
        await safeSlackReply(slackBotToken, replyCtx, replyText);
      } else if (normalizedEvent.channel === 'telegram' && telegramBotToken) {
        await sendTelegramReply(telegramBotToken, replyCtx.chat_id, replyText, replyCtx.message_id);
      }
    } else {
      const errInfo = (gasResult && gasResult.error) || {};
      console.error('Apps Script returned error:', errInfo.code, errInfo.message);
      await replyError(`⚠️ Terjadi kendala: ${errInfo.message || 'Unknown error'}`);
    }
  } catch (err) {
    if (err.name === 'AbortError') {
      console.error(`Apps Script did not answer within ${GAS_TIMEOUT_MS}ms`);
      await replyError('⚠️ Server terlalu lama merespons (kemungkinan Gemini lambat). Coba kirim ulang sebentar lagi.');
    } else {
      console.error('Error in processEventDirect:', err);
      await replyError(`⚠️ Terjadi error internal gateway: ${err.message}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

export default gateway;
