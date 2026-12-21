/**
 * Numi Gateway - Slack interactivity (button clicks)
 *
 * A button carries the answer as its `value` ("BCA Debit", "batal"). Clicking it is
 * handled exactly like the owner typing that text in the same conversation, so the
 * normal pipeline (clarification matching, validation, saving) does all the work and no
 * business logic lives here. This file only:
 *   1. verifies Slack's signature and the owner allowlist,
 *   2. turns the click into a normalized event and hands it to `dispatch`,
 *   3. swaps the buttons for a "you chose …" line so they cannot be clicked twice.
 */

import { verifySlackSignature, BUTTON_ACTION_PREFIX, COMMAND_ACTION_PREFIX } from './slack.js';
import { runSlashCommand } from './slashCommands.js';
import { isStaging, labelForEnv } from './notify.js';

const MAX_VALUE = 80;
const MAX_TEXT = 3500;

/** response_url comes from the signed body, but only ever post back to Slack. */
export function isSlackActionResponseUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && u.hostname === 'hooks.slack.com' && u.pathname.startsWith('/actions/');
  } catch (e) {
    return false;
  }
}

/**
 * Pure: Slack block_actions payload -> { event, choice } or { ignore: reason }.
 * `choice` is the button label, used for the confirmation line.
 */
export function normalizeSlackInteraction(payload, now = new Date()) {
  if (!payload || payload.type !== 'block_actions') return { ignore: 'not_block_actions' };
  const action = Array.isArray(payload.actions) ? payload.actions[0] : null;
  if (!action || action.type !== 'button' || !String(action.action_id || '').startsWith(BUTTON_ACTION_PREFIX)) {
    return { ignore: 'unknown_action' };
  }
  const value = typeof action.value === 'string' ? action.value.trim().slice(0, MAX_VALUE) : '';
  const userId = payload.user && payload.user.id;
  const channelId = payload.channel && payload.channel.id;
  if (!value || !userId || !channelId) return { ignore: 'incomplete' };

  const message = payload.message || {};
  const isDm = String(channelId).startsWith('D');
  const label = action.text && typeof action.text.text === 'string' ? action.text.text : value;
  return {
    choice: label,
    event: {
      schema_version: '1.0',
      // trigger_id is unique per click, so a double delivery of one click is the only duplicate.
      event_id: `int_${payload.trigger_id || `${channelId}_${action.action_ts}`}`,
      channel: 'slack',
      user_id: userId,
      conversation_id: channelId,
      message_id: String(action.action_ts || message.ts || ''),
      message_type: 'text',
      text: value,
      attachments: [],
      received_at: now.toISOString(),
      reply_context: {
        channel: channelId,
        // Stay in the thread the button was posted in (a DM has none).
        thread_ts: isDm ? null : (message.thread_ts || message.ts || null)
      }
    }
  };
}

async function replaceMessage(responseUrl, originalText, choice) {
  const text = `${String(originalText || '').slice(0, MAX_TEXT)}\n✅ Kamu pilih *${choice}*`;
  try {
    const res = await fetch(responseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        replace_original: true,
        text,
        blocks: [{ type: 'section', text: { type: 'mrkdwn', text } }]
      })
    });
    if (!res.ok) console.error(`[interaction] response_url HTTP ${res.status}`);
  } catch (err) {
    console.error('[interaction] response_url failed:', err.message);
  }
}

const COMMAND_VALUE_PATTERN = /^[\p{L}\p{N} _?-]{1,60}$/u;

/** A click on a /numi menu button: { text, ... } to run as a slash command, or null. */
export function commandFromInteraction(payload) {
  if (!payload || payload.type !== 'block_actions') return null;
  const action = Array.isArray(payload.actions) ? payload.actions[0] : null;
  if (!action || action.type !== 'button' || !String(action.action_id || '').startsWith(COMMAND_ACTION_PREFIX)) return null;
  const value = typeof action.value === 'string' ? action.value.trim() : '';
  if (!COMMAND_VALUE_PATTERN.test(value)) return null;
  return {
    text: value,
    user_id: payload.user && payload.user.id,
    channel_id: payload.channel && payload.channel.id || '',
    trigger_id: payload.trigger_id || ''
  };
}

async function postPlain(responseUrl, text) {
  try {
    await fetch(responseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ response_type: 'ephemeral', replace_original: true, text })
    });
  } catch (err) {
    console.error('[interaction] response_url failed:', err.message);
  }
}

/** POST /webhooks/slack/interactions */
export async function handleSlackInteraction(request, env, ctx, dispatch) {
  const rawBody = await request.text();
  const signingSecret = (env.SLACK_SIGNING_SECRET || '').trim();
  if (!signingSecret) {
    console.error('SLACK_SIGNING_SECRET is not configured; rejecting interaction.');
    return new Response('Gateway not configured', { status: 500 });
  }
  const verif = await verifySlackSignature(rawBody, request.headers, signingSecret);
  if (!verif.isValid) {
    console.warn('[interaction] signature check failed:', verif.error);
    return new Response(JSON.stringify({ error: verif.error }), { status: 401, headers: { 'Content-Type': 'application/json' } });
  }

  let payload;
  try {
    payload = JSON.parse(new URLSearchParams(rawBody).get('payload') || '');
  } catch (e) {
    return new Response('Bad request', { status: 400 });
  }

  const owner = (env.OWNER_SLACK_USER_ID || '').trim();
  const clicker = payload && payload.user && payload.user.id;
  if (!owner || clicker !== owner) {
    console.warn(`[interaction] ignored click from non-owner ${clicker}`);
    return new Response('', { status: 200 });
  }

  // /numi menu button: run the command and replace the menu with the answer.
  const cmd = commandFromInteraction(payload);
  if (cmd) {
    if (!isSlackActionResponseUrl(payload.response_url)) {
      console.warn('[interaction] command click without a valid response_url');
      return new Response('', { status: 200 });
    }
    // Same name the owner would type: /numi, or /numi-staging on the staging app.
    const name = (env.SLASH_COMMAND_NAME || '').trim() || (isStaging(env) ? '/numi-staging' : '/numi');
    ctx.waitUntil((async () => {
      // Drop the buttons at once so a second click cannot start the same command twice.
      await postPlain(payload.response_url, labelForEnv(env, '⏳ Sebentar, Numi cek dulu…'));
      await runSlashCommand(env, { ...cmd, name, response_url: payload.response_url });
    })());
    return new Response('', { status: 200 });
  }

  const result = normalizeSlackInteraction(payload);
  if (result.ignore) {
    console.log(`[interaction] ignored: ${result.ignore}`);
    return new Response('', { status: 200 });
  }

  ctx.waitUntil((async () => {
    if (isSlackActionResponseUrl(payload.response_url)) {
      await replaceMessage(payload.response_url, payload.message && payload.message.text, result.choice);
    }
    try {
      await dispatch(result.event);
    } catch (err) {
      console.error('[interaction] dispatch failed:', err.message);
    }
  })());
  return new Response('', { status: 200 });
}
