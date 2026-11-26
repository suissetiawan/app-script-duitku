/**
 * Suis Finance Tracker Gateway - Slack Channel Adapter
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

async function sendSlackReply(botToken, channelId, threadTs, replyText) {
  const url = 'https://slack.com/api/chat.postMessage';
  const payload = {
    channel: channelId,
    text: replyText
  };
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
  sendSlackReply
};
