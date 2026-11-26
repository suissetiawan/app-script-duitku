/**
 * Suis Finance Tracker - Inbound API Handler & doPost Webhook Router
 * Receives signed gateway payloads, coordinates AI extraction, validates, commits to Sheets, and generates channel replies.
 */

const _AuthSecurity = typeof AuthSecurity !== 'undefined' ? AuthSecurity : (typeof require !== 'undefined' ? require('./AuthSecurity.js') : null);
const _GeminiClient = typeof GeminiClient !== 'undefined' ? GeminiClient : (typeof require !== 'undefined' ? require('./GeminiClient.js') : null);
const _TransactionService = typeof TransactionService !== 'undefined' ? TransactionService : (typeof require !== 'undefined' ? require('./TransactionService.js') : null);
const _RepositoriesModule = typeof Repositories !== 'undefined' ? Repositories : (typeof require !== 'undefined' ? require('./Repositories.js') : null);
const _UtilsMod = typeof Utils !== 'undefined' ? Utils : (typeof require !== 'undefined' ? require('./Utils.js') : null);

class ApiHandler {
  constructor(options = {}) {
    this.gemini = options.gemini || (_GeminiClient ? new _GeminiClient() : null);
    this.txService = options.transactionService || (_TransactionService ? (typeof _TransactionService === 'function' ? new _TransactionService() : _TransactionService) : null);
    this.repos = options.repositories || (_RepositoriesModule ? _RepositoriesModule.Repositories || _RepositoriesModule : null);
  }

  getSharedSecret() {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getScriptProperties) {
      const s = PropertiesService.getScriptProperties().getProperty('GATEWAY_SHARED_SECRET');
      if (s) return s;
    }
    if (typeof process !== 'undefined' && process.env && process.env.GATEWAY_SHARED_SECRET) {
      return process.env.GATEWAY_SHARED_SECRET;
    }
    return 'dev-gateway-shared-secret';
  }

  /**
   * Main entrypoint for incoming POST HTTP requests
   */
  handlePost(e) {
    let rawBody = '';
    if (e && e.postData && e.postData.contents) {
      rawBody = e.postData.contents;
    } else if (typeof e === 'string') {
      rawBody = e;
    } else if (e && e.body) {
      rawBody = typeof e.body === 'string' ? e.body : JSON.stringify(e.body);
    }

    let envelope;
    try {
      envelope = JSON.parse(rawBody);
    } catch (err) {
      return this._formatResponse(false, null, { code: 'INVALID_JSON', message: 'Malformed JSON payload' }, 'corr_err');
    }

    const correlationId = envelope.correlation_id || (_UtilsMod ? _UtilsMod.Ids.correlationId() : 'corr_unknown');

    // 1. Signature Verification
    const secret = this.getSharedSecret();
    const verification = _AuthSecurity.verifyEnvelope(envelope, secret);
    if (!verification.isValid) {
      return this._formatResponse(false, null, { code: 'INVALID_SIGNATURE', message: verification.error }, correlationId);
    }

    // 2. Action Routing
    const action = envelope.payload ? envelope.payload.action : null;
    if (action === 'processEvent') {
      return this.processEvent(envelope.payload.event, correlationId);
    }

    return this._formatResponse(false, null, { code: 'UNKNOWN_ACTION', message: `Unknown action: ${action}` }, correlationId);
  }

  /**
   * Process a normalized chat event from Slack / Telegram
   */
  processEvent(event, correlationId) {
    if (!event || typeof event !== 'object') {
      return this._formatResponse(false, null, { code: 'INVALID_EVENT', message: 'Event object is required' }, correlationId);
    }

    const eventKey = `${event.channel}:${event.event_id || event.message_id || Date.now()}`;
    const accounts = this.repos && this.repos.Accounts ? this.repos.Accounts.listActive() : [];
    const categories = this.repos && this.repos.Categories ? this.repos.Categories.listActive() : [];

    // Idempotency check via ProcessedEvents
    if (this.repos && this.repos.ProcessedEvents) {
      const existing = this.repos.ProcessedEvents.getEvent(eventKey);
      if (existing && existing.status === 'completed') {
        return this._formatResponse(true, {
          status: 'duplicate',
          message: 'Event already processed',
          reply: {
            type: 'duplicate_event',
            text: 'Transaksi untuk pesan ini sudah tersimpan sebelumnya.'
          }
        }, null, correlationId);
      }
    }

    // 1. AI Extraction
    let candidateData;
    try {
      if (event.attachments && event.attachments.length > 0 && event.attachments[0].base64) {
        // Receipt image extraction
        const att = event.attachments[0];
        candidateData = this.gemini.extractFromImage(att.base64, att.mime_type || 'image/jpeg', {
          accounts,
          categories,
          received_at: event.received_at
        });
      } else {
        // Natural language text extraction
        candidateData = this.gemini.extractFromText(event.text || '', {
          accounts,
          categories,
          received_at: event.received_at
        });
      }
    } catch (aiErr) {
      return this._formatResponse(false, null, { code: 'AI_UNAVAILABLE', message: aiErr.message }, correlationId);
    }

    // 2. Handle clarification required
    if (candidateData.needs_clarification || !candidateData.transactions || candidateData.transactions.length === 0) {
      const question = candidateData.clarification_question || 'Bisa tolong sebutkan nominal atau rekening pembayaran untuk transaksi ini?';
      return this._formatResponse(true, {
        status: 'needs_clarification',
        question: question,
        reply: {
          type: 'clarification_needed',
          text: question
        }
      }, null, correlationId);
    }

    // 3. Commit Transactions to Sheets
    const savedTransactions = [];
    const accountsMap = new Map(accounts.map(a => [a.account_id, a.account_name]));
    const categoriesMap = new Map(categories.map(c => [c.category_id, c.category_name]));

    try {
      for (const candidate of candidateData.transactions) {
        const enriched = Object.assign({}, candidate, {
          source_channel: event.channel || 'manual',
          source_event_id: event.event_id || '',
          source_message_id: event.message_id || '',
          correlation_id: correlationId
        });

        const saved = this.txService.createTransaction(enriched, { accounts, categories }, { event_key: eventKey, correlation_id: correlationId });
        const txnObj = saved.transaction || saved;
        savedTransactions.push(txnObj);
      }
    } catch (valErr) {
      return this._formatResponse(false, null, { code: 'VALIDATION_FAILED', message: valErr.message }, correlationId);
    }

    // 4. Build Outbound Confirmation Text
    const replyText = this._formatConfirmationMessage(savedTransactions, accountsMap, categoriesMap);

    return this._formatResponse(true, {
      status: 'saved',
      transactions: savedTransactions,
      reply: {
        type: 'transaction_saved',
        text: replyText
      }
    }, null, correlationId);
  }

  _formatConfirmationMessage(transactions, accountsMap, categoriesMap) {
    if (!transactions || transactions.length === 0) return 'Tidak ada transaksi yang disimpan.';

    if (transactions.length === 1) {
      const t = transactions[0];
      const accName = accountsMap.get(t.account_id) || t.account_id || 'Rekening';
      const catName = categoriesMap.get(t.category_id) || t.category_id || '';
      const amountStr = _UtilsMod ? _UtilsMod.Money.formatIdr(t.amount) : `Rp${t.amount}`;

      if (t.type === 'transfer') {
        const toAccName = accountsMap.get(t.to_account_id) || t.to_account_id || 'Tujuan';
        return `✅ *Tersimpan:* Transfer ${amountStr} dari ${accName} ke ${toAccName}.`;
      } else if (t.type === 'income') {
        return `✅ *Tersimpan:* ${t.description} — ${amountStr} masuk ke ${accName} (${catName}).`;
      } else {
        return `✅ *Tersimpan:* ${t.description} — ${amountStr} pakai ${accName} (${catName}).`;
      }
    } else {
      let total = 0;
      const lines = transactions.map((t, idx) => {
        total += t.amount;
        const amountStr = _UtilsMod ? _UtilsMod.Money.formatIdr(t.amount) : `Rp${t.amount}`;
        const catName = categoriesMap.get(t.category_id) || '';
        return `${idx + 1}. ${t.description} — ${amountStr}${catName ? ` (${catName})` : ''}`;
      });
      const totalStr = _UtilsMod ? _UtilsMod.Money.formatIdr(total) : `Rp${total}`;
      return `✅ *Tersimpan ${transactions.length} transaksi:*\n${lines.join('\n')}\n*Total:* ${totalStr}`;
    }
  }

  _formatResponse(success, data, error, correlationId) {
    return {
      success,
      data,
      error,
      correlation_id: correlationId
    };
  }
}

/**
 * Standard Google Apps Script Web App entrypoint
 */
function doPost(e) {
  const handler = new ApiHandler();
  const result = handler.handlePost(e);

  if (typeof ContentService !== 'undefined' && ContentService.createTextOutput) {
    return ContentService.createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);
  }
  return result;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    ApiHandler,
    doPost
  };
}
