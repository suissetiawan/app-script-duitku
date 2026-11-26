/**
 * Suis Finance Tracker Gateway - Telegram Channel Adapter
 * Handles Telegram secret token verification, update normalization, and replies.
 */

function verifyTelegramSecret(headers, secretToken) {
  // Fail closed: without a configured secret anyone could post fake updates.
  if (!secretToken) return { isValid: false, error: 'TELEGRAM_NOT_CONFIGURED' };
  const headerToken = headers.get ? headers.get('x-telegram-bot-api-secret-token') : headers['x-telegram-bot-api-secret-token'];
  if (!headerToken || headerToken !== secretToken) {
    return { isValid: false, error: 'INVALID_TELEGRAM_SECRET_TOKEN' };
  }
  return { isValid: true };
}

function normalizeTelegramUpdate(update) {
  const msg = update.message;
  if (!msg) {
    return { ignore: true, reason: 'unsupported_update_type' };
  }

  const attachments = [];
  if (msg.photo && Array.isArray(msg.photo) && msg.photo.length > 0) {
    // Select highest resolution photo
    const highestRes = msg.photo[msg.photo.length - 1];
    attachments.push({
      type: 'image',
      provider_file_id: highestRes.file_id,
      file_size: highestRes.file_size
    });
  }

  return {
    ignore: false,
    normalized: {
      schema_version: '1.0',
      event_id: `tg_${update.update_id}`,
      channel: 'telegram',
      user_id: String(msg.from ? msg.from.id : ''),
      conversation_id: String(msg.chat ? msg.chat.id : ''),
      message_id: String(msg.message_id),
      message_type: attachments.length > 0 ? 'image' : 'text',
      text: msg.caption || msg.text || '',
      attachments,
      received_at: (Number.isFinite(msg.date) ? new Date(msg.date * 1000) : new Date()).toISOString(),
      reply_context: {
        chat_id: msg.chat ? msg.chat.id : null,
        message_id: msg.message_id
      }
    }
  };
}

async function sendTelegramReply(botToken, chatId, replyText, replyToMessageId = null) {
  const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
  const payload = {
    chat_id: chatId,
    text: replyText,
    parse_mode: 'Markdown'
  };
  if (replyToMessageId) {
    payload.reply_to_message_id = replyToMessageId;
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  const resData = await response.json();
  if (!resData.ok) {
    throw new Error(`Telegram sendMessage failed: ${resData.description}`);
  }
  return resData;
}

export {
  verifyTelegramSecret,
  normalizeTelegramUpdate,
  sendTelegramReply
};
