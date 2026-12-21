/**
 * Numi Gateway - Slack Channel Adapter
 * Handles Slack signature verification, event normalization, and outbound Block Kit replies.
 */

import { computeHmacSha256 } from './signer.js';

async function verifySlackSignature(rawBody, headers, signingSecret, maxSkewSeconds = 300) {
  const secret = (signingSecret || '').trim();
  const signature = headers.get ? headers.get('x-slack-signature') : headers['x-slack-signature'];
  const timestamp = headers.get ? headers.get('x-slack-request-timestamp') : headers['x-slack-request-timestamp'];

  if (!signature || !timestamp) {
    return { isValid: false, error: 'MISSING_SLACK_HEADERS' };
  }

  const now = Math.floor(Date.now() / 1000);
  const ts = parseInt(timestamp, 10);
  if (isNaN(ts) || Math.abs(now - ts) > maxSkewSeconds) {
    return { isValid: false, error: 'STALE_SLACK_TIMESTAMP' };
  }

  const sigBase = `v0:${ts}:${rawBody}`;
  const computedHex = await computeHmacSha256(sigBase, secret);
  const expectedSig = `v0=${computedHex}`;

  if (signature.toLowerCase() !== expectedSig.toLowerCase()) {
    return { isValid: false, error: 'INVALID_SLACK_SIGNATURE' };
  }

  return { isValid: true, error: null };
}

function normalizeSlackEvent(body) {
  // 1. URL verification challenge
  if (body.type === 'url_verification') {
    return { isChallenge: true, challenge: body.challenge };
  }

  // 2. Ignore bot messages and unsupported subtypes
  const event = body.event;
  if (!event || event.bot_id || event.subtype === 'bot_message') {
    return { ignore: true, reason: 'bot_or_unsupported' };
  }
  // Edits, deletes, joins, etc. are not new user input. file_share carries a receipt upload.
  if (event.subtype && event.subtype !== 'file_share') {
    return { ignore: true, reason: `subtype_${event.subtype}` };
  }
  if (!event.user) {
    return { ignore: true, reason: 'no_user' };
  }

  // 3. Normalize supported message event
  const attachments = [];
  if (event.files && Array.isArray(event.files)) {
    event.files.forEach(f => {
      if (f.mimetype && f.mimetype.startsWith('image/')) {
        attachments.push({
          type: 'image',
          provider_file_id: f.id,
          mime_type: f.mimetype,
          file_name: f.name,
          url_private_download: f.url_private_download
        });
      }
    });
  }

  return {
    isChallenge: false,
    ignore: false,
    normalized: {
      schema_version: '1.0',
      event_id: body.event_id || event.client_msg_id || `${event.channel}_${event.ts}`,
      channel: 'slack',
      user_id: event.user,
      conversation_id: event.channel,
      message_id: event.ts,
      message_type: attachments.length > 0 ? 'image' : 'text',
      text: event.text || '',
      attachments,
      received_at: new Date().toISOString(),
      reply_context: {
        channel: event.channel,
        thread_ts: event.thread_ts || (event.channel && event.channel.startsWith('D') ? null : event.ts)
      }
    }
  };
}

const MAX_BUTTONS = 8;
const BUTTON_LABEL_MAX = 40;
const BUTTON_VALUE_MAX = 80;
export const BUTTON_ACTION_PREFIX = 'numi_choice_';

/**
 * Quick-reply buttons. Clicking one sends `value` back as if the owner had typed it.
 * Anything malformed is dropped so a bad payload can never break the plain-text reply.
 */
function sanitizeButtons(buttons) {
  if (!Array.isArray(buttons)) return [];
  const out = [];
  for (const b of buttons) {
    if (!b || typeof b.label !== 'string' || typeof b.value !== 'string') continue;
    const label = b.label.trim().slice(0, BUTTON_LABEL_MAX);
    const value = b.value.trim().slice(0, BUTTON_VALUE_MAX);
    if (!label || !value) continue;
    out.push({ label, value });
    if (out.length >= MAX_BUTTONS + 1) break; // + one "Batal"
  }
  return out;
}

/** Block Kit for a reply with buttons. `text` stays as the notification/fallback text. */
function buildReplyBlocks(text, buttons) {
  const clean = sanitizeButtons(buttons);
  if (!clean.length) return null;
  return [
    { type: 'section', text: { type: 'mrkdwn', text: String(text).slice(0, 2900) } },
    {
      type: 'actions',
      block_id: 'numi_choices',
      elements: clean.map((b, i) => ({
        type: 'button',
        action_id: `${BUTTON_ACTION_PREFIX}${i}`,
        text: { type: 'plain_text', text: b.label, emoji: true },
        value: b.value
      }))
    }
  ];
}

const MAX_COMMAND_ROWS = 6;
const MAX_COMMANDS_PER_ROW = 5;
const COMMAND_VALUE_MAX = 60;
const COMMAND_VALUE_PATTERN = /^[\p{L}\p{N} _?-]{1,60}$/u;
export const COMMAND_ACTION_PREFIX = 'numi_cmd_';

/**
 * Rows of slash-command buttons ("/numi" menu). `value` is the command text that is run
 * when clicked, so it is limited to plain words, digits, spaces, "_" and "-".
 */
function sanitizeCommandRows(rows) {
  if (!Array.isArray(rows)) return [];
  const out = [];
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const clean = [];
    for (const b of row) {
      if (!b || typeof b.label !== 'string' || typeof b.value !== 'string') continue;
      const label = b.label.trim().slice(0, BUTTON_LABEL_MAX);
      const value = b.value.trim();
      if (!label || value.length > COMMAND_VALUE_MAX || !COMMAND_VALUE_PATTERN.test(value)) continue;
      clean.push({ label, value });
      if (clean.length >= MAX_COMMANDS_PER_ROW) break;
    }
    if (clean.length) out.push(clean);
    if (out.length >= MAX_COMMAND_ROWS) break;
  }
  return out;
}

/** Block Kit for a slash-command answer: the text, then one actions block per row. */
function buildCommandBlocks(text, rows) {
  const clean = sanitizeCommandRows(rows);
  if (!clean.length) return null;
  return [
    { type: 'section', text: { type: 'mrkdwn', text: String(text).slice(0, 2900) } },
    ...clean.map((row, r) => ({
      type: 'actions',
      block_id: `numi_cmds_${r}`,
      elements: row.map((b, i) => ({
        type: 'button',
        action_id: `${COMMAND_ACTION_PREFIX}${r}_${i}`,
        text: { type: 'plain_text', text: b.label, emoji: true },
        value: b.value
      }))
    }))
  ];
}

async function sendSlackReply(botToken, channelId, threadTs, replyText, buttons = null) {
  const url = 'https://slack.com/api/chat.postMessage';
  const payload = {
    channel: channelId,
    text: replyText
  };
  const blocks = buildReplyBlocks(replyText, buttons);
  if (blocks) payload.blocks = blocks;
  if (threadTs) {
    payload.thread_ts = threadTs;
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Authorization': `Bearer ${botToken}`
    },
    body: JSON.stringify(payload)
  });

  const resData = await response.json();
  if (!resData.ok) {
    throw new Error(`Slack postMessage failed: ${resData.error}`);
  }
  return resData;
}

export {
  verifySlackSignature,
  normalizeSlackEvent,
  sendSlackReply,
  sanitizeButtons,
  buildReplyBlocks,
  sanitizeCommandRows,
  buildCommandBlocks
};
