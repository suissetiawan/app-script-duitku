/**
 * Suis Finance Tracker Gateway - Cloudflare Worker & Queue Consumer
 * Handles public webhooks, signature validation, queueing, and Apps Script execution.
 */

import { signEnvelope } from './signer.js';
import { verifySlackSignature, normalizeSlackEvent, sendSlackReply } from './slack.js';
import { verifyTelegramSecret, normalizeTelegramUpdate, sendTelegramReply } from './telegram.js';

const gateway = {
  /**
   * HTTP Webhook Ingestion Router
   */
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // 1. Health check
    if (url.pathname === '/health' && request.method === 'GET') {
      return new Response(JSON.stringify({ status: 'healthy', service: 'suis-finance-gateway' }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // 2. Slack Webhook
    if (url.pathname === '/webhooks/slack/events' && request.method === 'POST') {
      const rawBody = await request.text();
      const signingSecret = env.SLACK_SIGNING_SECRET || 'dev_slack_secret';

      // Verify Slack Request Signature
      const verif = await verifySlackSignature(rawBody, request.headers, signingSecret);
      if (!verif.isValid) {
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
        return new Response('OK', { status: 200 });
      }

      // Owner allowlist enforcement
      if (env.OWNER_SLACK_USER_ID && normResult.normalized.user_id !== env.OWNER_SLACK_USER_ID) {
        console.warn(`Ignored message from unauthorized Slack user: ${normResult.normalized.user_id}`);
        return new Response('OK', { status: 200 });
      }

      // Enqueue for async processing
      if (env.INBOUND_QUEUE) {
        await env.INBOUND_QUEUE.send(normResult.normalized);
      } else {
        // Direct execution fallback if running without Cloudflare Queues
        ctx.waitUntil(this.processEventDirect(normResult.normalized, env));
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
      if (env.OWNER_TELEGRAM_USER_ID && normResult.normalized.user_id !== env.OWNER_TELEGRAM_USER_ID) {
        console.warn(`Ignored message from unauthorized Telegram user: ${normResult.normalized.user_id}`);
        return new Response('OK', { status: 200 });
      }

      if (env.INBOUND_QUEUE) {
        await env.INBOUND_QUEUE.send(normResult.normalized);
      } else {
        ctx.waitUntil(this.processEventDirect(normResult.normalized, env));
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
        await this.processEventDirect(msg.body, env);
        msg.ack();
      } catch (err) {
        console.error('Failed to process message from queue:', err);
        msg.retry();
      }
    }
  },

  /**
   * Bridge: Signs envelope, posts to Apps Script, and delivers reply to chat platform
   */
  async processEventDirect(normalizedEvent, env) {
    const webappUrl = env.APPS_SCRIPT_WEBAPP_URL;
    const gatewaySecret = env.GATEWAY_SHARED_SECRET || 'dev-gateway-shared-secret';

    if (!webappUrl) {
      console.warn('APPS_SCRIPT_WEBAPP_URL is not configured.');
      return;
    }

    try {
      const payload = {
        action: 'processEvent',
        event: normalizedEvent
      };

      const envelope = await signEnvelope(payload, gatewaySecret, normalizedEvent.event_id);

      const gasResponse = await fetch(webappUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(envelope),
        redirect: 'follow'
      });

      if (!gasResponse.ok) {
        const errBody = await gasResponse.text();
        console.error(`Google Apps Script error HTTP ${gasResponse.status}:`, errBody.substring(0, 300));
        if (normalizedEvent.channel === 'slack' && env.SLACK_BOT_TOKEN) {
          const replyCtx = normalizedEvent.reply_context || {};
          let msg = `⚠️ Gagal menghubungi server Apps Script (HTTP ${gasResponse.status}).`;
          if (gasResponse.status === 401) {
            msg += `\nPastikan setting Web App Apps Script diatur ke: *Who has access: Anyone*.`;
          }
          await sendSlackReply(env.SLACK_BOT_TOKEN, replyCtx.channel, replyCtx.thread_ts, msg);
        }
        return;
      }

      const gasResult = await gasResponse.json();

      // Outbound reply delivery
      if (gasResult && gasResult.success && gasResult.data && gasResult.data.reply) {
        const replyText = gasResult.data.reply.text;
        const channel = normalizedEvent.channel;

        if (channel === 'slack' && env.SLACK_BOT_TOKEN) {
          const replyCtx = normalizedEvent.reply_context || {};
          await sendSlackReply(env.SLACK_BOT_TOKEN, replyCtx.channel, replyCtx.thread_ts, replyText);
        } else if (channel === 'telegram' && env.TELEGRAM_BOT_TOKEN) {
          const replyCtx = normalizedEvent.reply_context || {};
          await sendTelegramReply(env.TELEGRAM_BOT_TOKEN, replyCtx.chat_id, replyText, replyCtx.message_id);
        }
      } else if (gasResult && !gasResult.success) {
        console.error('GAS returned error:', gasResult.error);
        if (normalizedEvent.channel === 'slack' && env.SLACK_BOT_TOKEN) {
          const replyCtx = normalizedEvent.reply_context || {};
          const errMsg = `⚠️ Terjadi kendala: ${gasResult.error ? gasResult.error.message : 'Unknown error'}`;
          await sendSlackReply(env.SLACK_BOT_TOKEN, replyCtx.channel, replyCtx.thread_ts, errMsg);
        }
      }
    } catch (err) {
      console.error('Error in processEventDirect:', err);
      if (normalizedEvent.channel === 'slack' && env.SLACK_BOT_TOKEN) {
        const replyCtx = normalizedEvent.reply_context || {};
        await sendSlackReply(env.SLACK_BOT_TOKEN, replyCtx.channel, replyCtx.thread_ts, `⚠️ Terjadi error internal gateway: ${err.message}`);
      }
    }
  }
};

export default gateway;
