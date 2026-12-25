/**
 * Numi - Inbound API Handler & doPost Webhook Router
 * Receives signed gateway payloads, coordinates AI extraction, validates, commits to Sheets, and generates channel replies.
 */

function _apiGetAuth() {
  if (typeof AuthSecurity !== 'undefined') return AuthSecurity;
  return typeof require !== 'undefined' ? require('./AuthSecurity.js') : null;
}
function _apiGetGemini() {
  if (typeof GeminiClient !== 'undefined') return GeminiClient;
  return typeof require !== 'undefined' ? require('./GeminiClient.js') : null;
}
function _apiGetTxService() {
  if (typeof TransactionService !== 'undefined') return TransactionService;
  return typeof require !== 'undefined' ? require('./TransactionService.js') : null;
}
function _apiGetRepos() {
  if (typeof Repositories !== 'undefined') return Repositories;
  return typeof require !== 'undefined' ? require('./Repositories.js') : null;
}
function _apiGetNotifications() {
  // Only auto-wired inside Apps Script; Node tests inject it explicitly.
  return (typeof NotificationService !== 'undefined') ? NotificationService : null;
}
function _apiGetSlashCommands() {
  if (typeof SlashCommandService !== 'undefined') return SlashCommandService;
  return require('./SlashCommandService.js').SlashCommandService;
}
function _apiGetUtils() {
  if (typeof Utils !== 'undefined') return Utils;
  return typeof require !== 'undefined' ? require('./Utils.js') : null;
}
function _apiGetDebtService() {
  if (typeof DebtService !== 'undefined') return DebtService;
  return typeof require !== 'undefined' ? require('./DebtService.js') : null;
}

function _apiGetClarifications() {
  // Only auto-wired inside Apps Script; Node tests inject it explicitly.
  return (typeof ClarificationService !== 'undefined') ? new ClarificationService() : null;
}

function _apiConfig() {
  if (typeof Config !== 'undefined') return Config;
  return require('./Config.js').Config;
}

const NONCE_TTL_SECONDS = 11 * 60;
// The Worker stops waiting at 25 s; close to that, nobody else can post the reply.
const WORKER_GONE_AFTER_MS = 20000;
const DELIVERY_RETRY_WAITS_MS = [2000, 5000];

const DASHBOARD_ALLOWED_FNS = [
  'getAppInfo', 'dashboardLogin', 'dashboardChangePin',
  'getOverview', 'getDashboardSummary', 'getMonthlyReview', 'getReport',
  'listTransactions', 'createTransaction', 'updateTransaction', 'reverseTransaction',
  'listAccounts', 'listCategories', 'listBudgets', 'saveBudget',
  'listDebts', 'createDebt', 'recordDebtPayment', 'cancelDebt',
  'getCoffeeStats', 'saveCoffeeSettings', 'getCreditCardBills',
  'getSettings', 'saveAccount', 'saveCategory', 'listBudgetSettings',
  'saveBudgetSetting', 'savePeriodSettings',
  'saveNotificationSettings', 'sendTestReport', 'sendTestMonthlyReport'
];

class ApiHandler {
  constructor(options = {}) {
    const geminiMod = _apiGetGemini();
    const txMod = _apiGetTxService();
    const repoMod = _apiGetRepos();

    this.repos = options.repositories || (repoMod ? (repoMod.Repositories || repoMod) : null);
    this.auth = options.authSecurity || _apiGetAuth();
    this.gemini = options.gemini || (geminiMod ? (typeof geminiMod === 'function' ? new geminiMod() : geminiMod) : null);
    this.txService = options.transactionService || (txMod ? (typeof txMod === 'function' ? new txMod(this.repos) : txMod) : null);
    this.utils = options.utils || _apiGetUtils();
    this.debtService = options.debtService || _apiGetDebtService();
    this.notifications = options.notifications !== undefined ? options.notifications : _apiGetNotifications();
    this.slashCommands = options.slashCommands || null;
    this.clarifications = options.clarifications !== undefined ? options.clarifications : _apiGetClarifications();
    this.dashboardFns = options.dashboardFns || null;
    this.nonceCache = options.nonceCache !== undefined
      ? options.nonceCache
      : ((typeof CacheService !== 'undefined') ? CacheService.getScriptCache() : null);
  }

  getSharedSecret() {
    // Fail closed: no secret means no request can be verified.
    return _apiConfig().require('GATEWAY_SHARED_SECRET');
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

    const utils = this.utils || _apiGetUtils();
    const correlationId = envelope.correlation_id || (utils ? utils.Ids.correlationId() : 'corr_unknown');

    // 1. Signature Verification
    const secret = this.getSharedSecret();
    const auth = this.auth || _apiGetAuth();
    const verification = auth ? auth.verifyEnvelope(envelope, secret) : { isValid: false, error: 'AUTH_MODULE_MISSING' };
    if (!verification.isValid) {
      return this._formatResponse(false, null, { code: 'INVALID_SIGNATURE', message: verification.error }, correlationId);
    }

    if (!this._claimNonce(envelope.nonce, correlationId)) {
      return this._formatResponse(false, null, { code: 'REPLAYED_NONCE', message: 'Permintaan ini sudah pernah diproses.' }, correlationId);
    }

    // 2. Action Routing
    const action = envelope.payload ? envelope.payload.action : null;
    if (action === 'processEvent') {
      const startedAt = Date.now();
      let result;
      try {
        result = this.processEvent(envelope.payload.event, correlationId);
      } catch (err) {
        // Must become a chat reply: the Worker may no longer be there to report it.
        console.error(`[${correlationId}] processEvent failed:`, err && err.stack);
        result = this._formatResponse(false, null, {
          code: 'INTERNAL_ERROR',
          message: 'Numi belum bisa memastikan pesan ini tercatat. Cek transaksi terakhir dulu, lalu kirim ulang kalau belum ada ya.'
        }, correlationId);
      }
      const delivered = this._deliverToChat(envelope.payload.event, result, correlationId, startedAt);
      // Timings on every outcome (saved, clarification, error) so slow requests can be diagnosed.
      delivered.timings = Object.assign({}, this._timings, { total_ms: Date.now() - startedAt });
      return delivered;
    }
    if (action === 'slashCommand') {
      return this.handleSlashCommand(envelope.payload.command, correlationId);
    }
    if (action === 'dashboardCall') {
      return this.handleDashboardCall(envelope.payload, correlationId);
    }

    return this._formatResponse(false, null, { code: 'UNKNOWN_ACTION', message: `Unknown action: ${action}` }, correlationId);
  }

  /**
   * Accepts each signed envelope once. Only called after the signature is verified, so
   * strangers cannot fill the cache. Entries outlive the ±300 s timestamp window.
   * Best effort: CacheService has no atomic "add", and if the cache is down the request
   * still passes on its signature; saves are protected separately by their own IDs.
   */
  _claimNonce(nonce, correlationId) {
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(String(nonce))) return false;
    if (!this.nonceCache) return true;
    try {
      const key = `nonce:${nonce}`;
      if (this.nonceCache.get(key)) return false;
      this.nonceCache.put(key, '1', NONCE_TTL_SECONDS);
    } catch (err) {
      console.error(`[${correlationId}] Nonce check unavailable: ${String(err && err.message || err).slice(0, 200)}`);
    }
    return true;
  }

  /**
   * Process a normalized chat event from Slack / Telegram.
   * Wraps the extraction/save pipeline with the multi-turn clarification state: a message
   * that answers an open question is read together with that question, and a question
   * that still lacks something is parked for the next message.
   */
  processEvent(event, correlationId) {
    const svc = this.clarifications;
    if (!svc || !event || typeof event !== 'object') {
      return this._processEventCore(event, correlationId, null);
    }

    const eventKey = this._eventKey(event);
    const hasImage = !!(event.attachments && event.attachments.length > 0 && event.attachments[0].base64);
    let pending = null;
    try {
      pending = svc.findActive(event);
    } catch (err) {
      // A broken pending tab must never stop a normal message from being recorded.
      console.error(`[${correlationId}] Pending clarification lookup failed: ${err && err.message}`);
    }

    if (pending && !hasImage) {
      // Same event again (platform retry): repeat the question, do not ask twice.
      if (pending.event_key === eventKey) return this._clarify(pending.question, correlationId);
      if (svc.isCancel(event.text)) {
        try { svc.cancel(pending); } catch (err) { console.error(`[${correlationId}] Cancel pending failed: ${err && err.message}`); }
        return this._formatResponse(true, {
          status: 'cancelled',
          reply: { type: 'clarification_cancelled', text: 'Oke, nggak jadi aku catat ya 👌' }
        }, null, correlationId);
      }
    }

    const answering = pending && !hasImage ? pending : null;
    this._candidate = null;
    const result = this._processEventCore(event, correlationId, answering ? svc.contextFor(answering) : null, answering);

    try {
      const status = result && result.success && result.data ? result.data.status : null;
      if (status === 'needs_clarification') {
        const turn = answering && answering.state ? (answering.state.turn || 0) + 1 : 1;
        if (turn > svc.maxTurns) {
          if (answering) svc.cancel(answering);
          return this._formatResponse(true, {
            status: 'clarification_abandoned',
            reply: {
              type: 'clarification_abandoned',
              text: 'Aku belum berhasil menangkap detailnya nih. Coba kirim ulang dalam satu pesan lengkap (nominal, apa, dan rekening) ya 🙏'
            }
          }, null, correlationId);
        }
        svc.save({ event, eventKey, candidate: this._candidate, question: result.data.question, pending: answering });
      } else if (answering && status) {
        svc.resolve(answering);
      }
    } catch (err) {
      console.error(`[${correlationId}] Saving clarification state failed: ${err && err.message}`);
    }
    return result;
  }

  _eventKey(event) {
    return `${event.channel}:${event.event_id || event.message_id || Date.now()}`;
  }

  _processEventCore(event, correlationId, clarification, answering = null) {
    if (!event || typeof event !== 'object') {
      return this._formatResponse(false, null, { code: 'INVALID_EVENT', message: 'Event object is required' }, correlationId);
    }

    this._timings = {};
    const loadStart = Date.now();
    const eventKey = this._eventKey(event);
    const accounts = this.repos && this.repos.Accounts ? this.repos.Accounts.listActive() : [];
    const categories = this.repos && this.repos.Categories ? this.repos.Categories.listActive() : [];

    // Idempotency check via ProcessedEvents
    if (this.repos && this.repos.ProcessedEvents) {
      const existing = this.repos.ProcessedEvents.getEvent(eventKey);
      const saved = Boolean(existing) && (existing.status === 'completed' ||
        (this.txService && typeof this.txService.findSavedForEvent === 'function' &&
          this.txService.findSavedForEvent(event.channel || 'manual', event.event_id, event.message_id).length > 0));
      if (saved) {
        return this._formatResponse(true, {
          status: 'duplicate',
          message: 'Event already processed',
          reply: {
            type: 'duplicate_event',
            text: 'Pesan ini sudah aku catat sebelumnya kok 👀'
          }
        }, null, correlationId);
      }
    }

    this._timings.load_ms = Date.now() - loadStart;
    const aiStart = Date.now();
    // 1. AI Extraction
    let candidateData = answering ? this.clarifications.completeWithAccount(answering, event.text, accounts) : null;
    if (!candidateData) try {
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
        candidateData = this.gemini.extractFromText(event.text || '', Object.assign({
          accounts,
          categories,
          received_at: event.received_at
        }, clarification ? { clarification } : {}));
      }
    } catch (aiErr) {
      this._timings.ai_ms = Date.now() - aiStart;
      console.error(`[${correlationId}] AI extraction failed: ${String(aiErr && aiErr.message || aiErr).slice(0, 300)}`);
      let friendlyMsg = 'Numi belum bisa membaca pesanmu sekarang, jadi belum ada yang dicatat. Coba kirim lagi sebentar lagi ya.';
      if (aiErr.message && (aiErr.message.includes('429') || aiErr.message.includes('RESOURCE_EXHAUSTED') || aiErr.message.includes('Quota exceeded'))) {
        friendlyMsg = 'Numi lagi kehabisan kuota AI nih. Coba kirim lagi beberapa saat lagi ya.';
      }
      return this._formatResponse(false, null, { code: 'AI_UNAVAILABLE', message: friendlyMsg }, correlationId);
    }

    const aiMs = Date.now() - aiStart;
    this._timings.ai_ms = aiMs;
    this._candidate = candidateData; // read by processEvent to park an open question

    // 2. Handle debt / receivable events from natural chat before transaction fallback
    const debtCandidates = Array.isArray(candidateData.debts) ? candidateData.debts : [];
    const isDebtIntent = candidateData.intent === 'create_debt' || candidateData.intent === 'record_debt_payment';
    if (!candidateData.needs_clarification && debtCandidates.length > 0 && (isDebtIntent || !candidateData.transactions || candidateData.transactions.length === 0)) {
      return this._processDebtEvent(candidateData, debtCandidates, event, eventKey, correlationId);
    }

    // 3. Handle clarification required
    if (candidateData.needs_clarification || !candidateData.transactions || candidateData.transactions.length === 0) {
      const question = candidateData.clarification_question || 'Boleh sebutkan nominal atau rekening yang dipakai? 👀';
      const reply = { type: 'clarification_needed', text: question };
      const buttons = event.channel === 'slack' ? this._accountButtons(candidateData, accounts, question) : null;
      if (buttons) reply.buttons = buttons;
      return this._formatResponse(true, {
        status: 'needs_clarification',
        question: question,
        reply
      }, null, correlationId);
    }

    // 3. Commit Transactions to Sheets
    const saveStart = Date.now();
    const savedTransactions = [];
    const accountsMap = new Map(accounts.map(a => [a.account_id, a.account_name]));
    const categoriesMap = new Map(categories.map(c => [c.category_id, c.category_name]));

    const enrichedList = candidateData.transactions.map(candidate => Object.assign({}, candidate, {
      source_channel: event.channel || 'manual',
      source_event_id: event.event_id || '',
      source_message_id: event.message_id || '',
      correlation_id: correlationId
    }));
    const saveContext = { accounts, categories, event_key: eventKey, correlation_id: correlationId };

    try {
      if (typeof this.txService.processTransactionBatch === 'function') {
        // One message = one atomic save (validate all, then write all, one idempotency key).
        const res = this.txService.processTransactionBatch(enrichedList, saveContext);
        if (res.status === 'duplicate') {
          return this._formatResponse(true, {
            status: 'duplicate',
            message: 'Event already processed',
            reply: { type: 'duplicate_event', text: 'Pesan ini sudah aku catat sebelumnya kok 👀' }
          }, null, correlationId);
        }
        (res.transactions || []).forEach(t => savedTransactions.push(t));
      } else {
        for (const enriched of enrichedList) {
          const saved = this.txService.createTransaction(enriched, { accounts, categories }, { event_key: eventKey, correlation_id: correlationId });
          const txnObj = saved.transaction || saved;
          if (txnObj && txnObj.amount !== undefined) savedTransactions.push(txnObj);
        }
      }
    } catch (valErr) {
      const failed = /^SAVE_FAILED:\s*(.+)$/.exec(String(valErr && valErr.message));
      if (failed) return this._formatResponse(false, null, { code: 'SAVE_FAILED', message: failed[1] }, correlationId);
      return this._formatResponse(false, null, { code: 'VALIDATION_FAILED', message: valErr.message }, correlationId);
    }

    this._timings.save_ms = Date.now() - saveStart;

    // 4. Build Outbound Confirmation Text
    let replyText = this._formatConfirmationMessage(savedTransactions, accountsMap, categoriesMap);

    // 5. Daily-limit alerts. Never let this break the already-committed save.
    const alertStart = Date.now();
    let notifications = [];
    if (this.notifications) {
      try {
        const alerts = this.notifications.checkDailyLimits(savedTransactions);
        if (alerts.length && this.notifications.getSettings().alerts_enabled) {
          notifications = this.notifications.alertNotifications(alerts);
          // No alert channel configured: tell the user in the chat reply instead.
          if (!notifications.length) replyText += '\n' + alerts.join('\n');
        }
      } catch (alertErr) {
        console.error(`[${correlationId}] Daily-limit check failed: ${alertErr && alertErr.message}`);
      }
    }

    return this._formatResponse(true, {
      status: 'saved',
      transactions: savedTransactions,
      reply: {
        type: 'transaction_saved',
        text: replyText
      },
      notifications,
      timings: Object.assign(this._timings, { alerts_ms: Date.now() - alertStart })
    }, null, correlationId);
  }

  /**
   * Quick-reply buttons for "pakai rekening apa?": one per active account plus "Batal".
   * A click comes back as the account name typed by the owner, so it goes through the
   * same clarification path. Only offered when the question really is about the account
   * and a transaction is missing one; otherwise the owner just types the answer.
   */
  _accountButtons(candidateData, accounts, question) {
    const txs = Array.isArray(candidateData.transactions) ? candidateData.transactions : [];
    const missingAccount = txs.some(t => t && Number(t.amount) > 0 && !t.account_id);
    if (!missingAccount || !/rekening|akun|account|dompet|kartu|pakai apa|pakai mana/i.test(String(question || ''))) return null;
    const list = Array.isArray(accounts) ? accounts.filter(a => a && a.account_name) : [];
    if (list.length === 0 || list.length > 8) return null;
    const buttons = list.map(a => ({ label: String(a.account_name).slice(0, 40), value: String(a.account_name).slice(0, 80) }));
    buttons.push({ label: 'Batal', value: 'batal' });
    return buttons;
  }

  _clarify(question, correlationId) {
    return this._formatResponse(true, {
      status: 'needs_clarification',
      question,
      reply: { type: 'clarification_needed', text: question }
    }, null, correlationId);
  }

  _processDebtEvent(candidateData, debtCandidates, event, eventKey, correlationId) {
    const debtSvc = this.debtService || _apiGetDebtService();
    const utils = this.utils || _apiGetUtils();
    if (!debtSvc || typeof debtSvc._createDebtCore !== 'function') {
      return this._formatResponse(false, null, { code: 'SERVICE_UNAVAILABLE', message: 'Layanan utang piutang belum tersedia.' }, correlationId);
    }

    const actor = { type: 'owner', id: event.channel || 'chat' };
    const saveStart = Date.now();
    const money = (v) => (utils && utils.Money ? utils.Money.formatIdr(v) : `Rp${v}`);
    const results = [];

    // One stable ID per item, so the same message processed again never records a debt twice.
    const requestIdFor = (i) => `${eventKey}_${i}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(-100);

    for (const [index, c] of debtCandidates.entries()) {
      const action = c.action === 'pay' || candidateData.intent === 'record_debt_payment' ? 'pay' : 'create';
      const counterparty = String(c.counterparty || '').trim();
      if (!counterparty) {
        return this._clarify('Ini utang/piutang sama siapa ya? Sebutkan namanya biar bisa aku catat 👀', correlationId);
      }
      if (typeof c.confidence === 'number' && c.confidence < 0.7) {
        return this._clarify(`Boleh diperjelas catatan utang/piutang untuk *${counterparty}*? Misalnya siapa yang meminjam dan nominalnya berapa 👀`, correlationId);
      }

      if (action === 'pay') {
        const view = debtSvc._buildDebtsView(this.repos, utils);
        const open = view.items.filter(x => x.status === 'open' || x.status === 'partial');
        const q = counterparty.toLowerCase();
        let matched = open.filter(x => x.counterparty.toLowerCase().includes(q) && (!c.debt_type || x.debt_type === c.debt_type));
        if (!matched.length && c.debt_type) {
          matched = open.filter(x => x.counterparty.toLowerCase().includes(q));
        }
        if (!matched.length) {
          return this._clarify(`Belum ada catatan utang/piutang aktif atas nama *${counterparty}* nih 👀`, correlationId);
        }
        if (matched.length > 1 && c.description) {
          const dq = String(c.description).trim().toLowerCase();
          if (dq) {
            const byDesc = matched.filter(x => String(x.description || '').toLowerCase().includes(dq));
            if (byDesc.length >= 1) matched = byDesc;
          }
        }
        if (matched.length > 1) {
          const sampleDesc = matched[0] && matched[0].description ? ` (mis. "${counterparty} bayar ${matched[0].description}")` : '';
          const lines = matched.slice(0, 6).map(x =>
            `• *${x.counterparty}* (${x.debt_type === 'receivable' ? 'Piutang' : 'Utang'}) — sisa ${money(x.remaining_amount)} _(${x.description})_`
          );
          return this._clarify([
            `👀 Ada ${matched.length} catatan aktif untuk *${counterparty}*. Sebutkan keterangannya saat chat${sampleDesc} atau lunasi di Dashboard ya:`,
            ...lines
          ].join('\n'), correlationId);
        }
        const target = matched[0];
        const payAmount = (typeof c.amount === 'number' && Number.isInteger(c.amount) && c.amount > 0)
          ? c.amount
          : target.remaining_amount;
        try {
          const paid = debtSvc._recordDebtPaymentCore(this.repos, utils, { debt_id: target.debt_id, amount: payAmount, request_id: requestIdFor(index) }, actor);
          results.push({ kind: 'pay', debt: paid.debt, payment: paid.payment });
        } catch (err) {
          return this._formatResponse(false, null, { code: 'VALIDATION_FAILED', message: err.message }, correlationId);
        }
      } else {
        if (c.debt_type !== 'payable' && c.debt_type !== 'receivable') {
          return this._clarify(`Untuk *${counterparty}*, ini utangmu ke dia atau piutang (dia pinjam ke kamu)? 👀`, correlationId);
        }
        if (typeof c.amount !== 'number' || !Number.isInteger(c.amount) || c.amount <= 0) {
          return this._clarify(`Nominal untuk *${counterparty}* berapa rupiah ya? 👀`, correlationId);
        }
        try {
          const created = debtSvc._createDebtCore(this.repos, utils, {
            debt_type: c.debt_type,
            counterparty,
            description: c.description || '',
            principal_amount: c.amount,
            due_date: c.due_date || '',
            request_id: requestIdFor(index)
          }, actor);
          results.push({ kind: 'create', debt: created });
        } catch (err) {
          return this._formatResponse(false, null, { code: 'VALIDATION_FAILED', message: err.message }, correlationId);
        }
      }
    }

    if (eventKey && this.repos && this.repos.ProcessedEvents && typeof this.repos.ProcessedEvents.markEvent === 'function') {
      try {
        this.repos.ProcessedEvents.markEvent({
          event_key: eventKey,
          status: 'completed',
          transaction_ids: JSON.stringify(results.map(r => (r.payment ? r.payment.payment_id : r.debt.debt_id))),
          processed_at: utils && utils.Dates ? utils.Dates.nowIso() : new Date().toISOString()
        });
      } catch (err) {
        // The debts are already saved, so the owner must still be told so.
        console.error(`[${correlationId}] Event ledger failed after commit: ${String(err && err.message || err).slice(0, 200)}`);
      }
    }

    this._timings.save_ms = Date.now() - saveStart;
    return this._formatResponse(true, {
      status: 'saved',
      debts: results.map(r => r.debt),
      reply: {
        type: 'debt_saved',
        text: this._formatDebtConfirmation(results, utils)
      }
    }, null, correlationId);
  }

  _formatDebtConfirmation(results, utils) {
    const money = (v) => (utils && utils.Money ? utils.Money.formatIdr(v) : `Rp${v}`);
    if (results.length === 1) {
      const r = results[0];
      const d = r.debt;
      if (r.kind === 'pay') {
        const tail = d.status === 'settled' ? 'Lunas! ✨' : `Sisa tagihan: *${money(d.remaining_amount)}*`;
        return `Sip! Pembayaran *${d.counterparty}* (${money(r.payment.amount)}) tercatat · ${tail}`;
      }
      const title = d.debt_type === 'receivable' ? 'Piutang tercatat' : 'Utang tercatat';
      return [
        `Sip! ${title} ✨`,
        `*${d.counterparty}* — ${money(d.principal_amount)}`,
        `_${d.description}_ · ID: \`${d.debt_id}\``
      ].join('\n');
    }
    const lines = results.map((r, i) => {
      const d = r.debt;
      if (r.kind === 'pay') {
        return `${i + 1}. Bayar *${d.counterparty}* — ${money(r.payment.amount)} (${d.status === 'settled' ? 'Lunas' : `sisa ${money(d.remaining_amount)}`})`;
      }
      return `${i + 1}. ${d.debt_type === 'receivable' ? 'Piutang' : 'Utang'} *${d.counterparty}* — ${money(d.principal_amount)}`;
    });
    return `Sip! ${results.length} catatan utang/piutang tersimpan ✨\n${lines.join('\n')}`;
  }

  /**
   * Posts the chat reply (and any daily-limit alerts) to the Slack thread ourselves,
   * through the Worker's signed /internal/notify. The Worker stops waiting after
   * 25 s but Apps Script keeps running, so this is the only way a slow message
   * still gets its confirmation instead of a "please resend" that would save it twice.
   * Returns the result with reply_delivered = true so the Worker does not post again.
   * Any failure (no GATEWAY_URL, Slack error) falls back to the Worker posting.
   */
  _deliverToChat(event, result, correlationId, startedAt) {
    const notify = this.notifications;
    const rc = event && event.reply_context;
    if (!notify || typeof notify.send !== 'function' || !event || event.channel !== 'slack' || !rc || !rc.channel) {
      return result;
    }
    const text = result && result.success && result.data && result.data.reply
      ? result.data.reply.text
      : `Waduh, ada kendala: ${(result && result.error && result.error.message) || 'tidak diketahui'}`;
    const deliverStart = Date.now();
    try {
      // Timings ride along so the Worker can log them even when it already stopped waiting.
      const timings = Object.assign({}, this._timings, { elapsed_ms: Date.now() - startedAt });
      const notification = { channel: 'slack', target: rc.channel, thread_ts: rc.thread_ts || null, text, kind: 'chat_reply', timings };
      const buttons = result && result.success && result.data && result.data.reply ? result.data.reply.buttons : null;
      if (Array.isArray(buttons) && buttons.length) notification.buttons = buttons;
      this._sendReply(notify, notification, startedAt, correlationId);
    } catch (err) {
      console.error(`[${correlationId}] Reply via gateway failed, Worker will post: ${err && err.message}`);
      return result;
    }
    // Alerts go to their own channel after the reply. A failed alert never fails the reply.
    const alerts = (result.data && Array.isArray(result.data.notifications)) ? result.data.notifications : [];
    alerts.forEach(n => {
      try { notify.send(n); } catch (err) { console.error(`[${correlationId}] Alert not delivered: ${err && err.message}`); }
    });
    if (result.data) result.data.notifications = [];
    this._timings = Object.assign(this._timings || {}, { deliver_ms: Date.now() - deliverStart });
    result.reply_delivered = true;
    return result;
  }

  /** Sends the reply; retries only once the Worker has stopped waiting and cannot post it instead. */
  _sendReply(notify, notification, startedAt, correlationId) {
    for (let attempt = 0; ; attempt++) {
      try {
        return notify.send(notification);
      } catch (err) {
        if (attempt >= DELIVERY_RETRY_WAITS_MS.length || Date.now() - startedAt < WORKER_GONE_AFTER_MS) throw err;
        console.error(`[${correlationId}] Reply attempt ${attempt + 1} failed: ${err && err.message}`);
        if (typeof Utilities !== 'undefined' && Utilities.sleep) Utilities.sleep(DELIVERY_RETRY_WAITS_MS[attempt]);
      }
    }
  }

  /**
   * Slack /numi command. The Worker already verified Slack's signature and the
   * owner allowlist; this envelope's HMAC proves the request came from the Worker.
   */
  handleSlashCommand(command, correlationId) {
    if (!command || typeof command !== 'object' || typeof command.text !== 'string' || command.text.length > 200) {
      return this._formatResponse(false, null, { code: 'INVALID_COMMAND', message: 'Perintah tidak valid.' }, correlationId);
    }
    const service = this.slashCommands || _apiGetSlashCommands();
    try {
      const payload = Object.assign({}, command, {
        name: typeof command.name === 'string' ? command.name : '',
        reverseTransaction: (txnId, reason) => {
          if (!this.txService || typeof this.txService.reverseTransaction !== 'function') {
            throw new Error('TransactionService unavailable');
          }
          return this.txService.reverseTransaction(txnId, reason, { type: 'owner', id: 'slack_slash' });
        }
      });
      const reply = { type: 'slash_command', text: '' };
      if (typeof service.handleWithButtons === 'function') {
        const out = service.handleWithButtons(payload);
        reply.text = out.text;
        if (Array.isArray(out.commands) && out.commands.length) reply.commands = out.commands;
      } else {
        reply.text = service.handle(payload);
      }
      return this._formatResponse(true, { reply }, null, correlationId);
    } catch (err) {
      console.error(`[${correlationId}] Slash command failed: ${err && err.message}`);
      return this._formatResponse(false, null, { code: 'COMMAND_FAILED', message: 'Data belum bisa diambil. Coba lagi sebentar.' }, correlationId);
    }
  }

  /**
   * Dashboard RPC bridge for Cloudflare Pages proxy.
   * Only allowlisted dashboard functions can run; every sensitive function still enforces
   * DashboardAuth.verify(token) inside its own implementation.
   */
  handleDashboardCall(payload, correlationId) {
    const fn = payload && typeof payload.fn === 'string' ? payload.fn : '';
    if (DASHBOARD_ALLOWED_FNS.indexOf(fn) === -1) {
      return this._formatResponse(false, null, { code: 'UNKNOWN_FUNCTION', message: 'Fungsi dashboard tidak dikenal.' }, correlationId);
    }
    const args = payload && payload.args !== undefined ? payload.args : [];
    if (!Array.isArray(args) || args.length > 5) {
      return this._formatResponse(false, null, { code: 'INVALID_ARGS', message: 'Argumen dashboard tidak valid.' }, correlationId);
    }
    let target = this.dashboardFns && typeof this.dashboardFns[fn] === 'function' ? this.dashboardFns[fn] : null;
    if (!target && typeof globalThis !== 'undefined' && typeof globalThis[fn] === 'function') {
      target = globalThis[fn];
    }
    if (!target && typeof require !== 'undefined') {
      const mods = ['./DashboardService.js', './DebtService.js', './CoffeeService.js', './CreditCardService.js', './DashboardAuth.js', './SettingsService.js', './NotificationService.js'];
      for (let i = 0; i < mods.length && !target; i++) {
        const mod = require(mods[i]);
        if (mod && typeof mod[fn] === 'function') target = mod[fn];
      }
    }
    if (typeof target !== 'function') {
      return this._formatResponse(false, null, { code: 'FUNCTION_UNAVAILABLE', message: `Fungsi ${fn} belum tersedia.` }, correlationId);
    }
    try {
      const result = target.apply(null, args);
      return this._formatResponse(true, result, null, correlationId);
    } catch (err) {
      const msg = String((err && err.message) || err || 'Terjadi kesalahan.');
      const match = /^([A-Z_]+):\s*(.+)$/.exec(msg);
      const code = match ? match[1] : 'DASHBOARD_ERROR';
      console.error(`[${correlationId}] Dashboard call ${fn} failed (${code}): ${msg.slice(0, 200)}`);
      return this._formatResponse(false, null, { code, message: msg }, correlationId);
    }
  }

  _formatConfirmationMessage(transactions, accountsMap, categoriesMap) {
    if (!transactions || transactions.length === 0) return 'Tidak ada transaksi yang disimpan.';
    const utils = this.utils || _apiGetUtils();

    if (transactions.length === 1) {
      const t = transactions[0];
      const accName = accountsMap.get(t.account_id) || t.account_id || 'Rekening';
      const catName = categoriesMap.get(t.category_id) || t.category_id || '';
      const amountStr = utils ? utils.Money.formatIdr(t.amount) : `Rp${t.amount}`;

      if (t.type === 'transfer') {
        const toAccName = accountsMap.get(t.to_account_id) || t.to_account_id || 'Tujuan';
        return `Sip! Transfer sudah tercatat ✨\n${amountStr} dari ${accName} ke ${toAccName}`;
      } else if (t.type === 'income') {
        return `Asik, pemasukan tercatat ✨\n*${t.description}* — ${amountStr}\n${catName ? `Kategori: ${catName} · ` : ''}Masuk ke: ${accName}`;
      } else {
        return `Sip! Transaksinya sudah tercatat ✨\n*${t.description}* — ${amountStr}\n${catName ? `Kategori: ${catName} · ` : ''}Rekening: ${accName}`;
      }
    } else {
      let total = 0;
      const lines = transactions.map((t, idx) => {
        total += t.amount;
        const amountStr = utils ? utils.Money.formatIdr(t.amount) : `Rp${t.amount}`;
        const catName = categoriesMap.get(t.category_id) || '';
        return `${idx + 1}. ${t.description} — ${amountStr}${catName ? ` (${catName})` : ''}`;
      });
      const totalStr = utils ? utils.Money.formatIdr(total) : `Rp${total}`;
      return `Sip! ${transactions.length} transaksi sudah tercatat ✨\n${lines.join('\n')}\n*Total:* ${totalStr}`;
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
  try {
    const handler = new ApiHandler();
    const result = handler.handlePost(e);

    if (typeof ContentService !== 'undefined' && ContentService.createTextOutput) {
      return ContentService.createTextOutput(JSON.stringify(result))
        .setMimeType(ContentService.MimeType.JSON);
    }
    return result;
  } catch (err) {
    // Stack traces stay in Apps Script logs; only the short message is relayed to chat.
    console.error('doPost failed:', err && err.stack);
    if (typeof ContentService !== 'undefined' && ContentService.createTextOutput) {
      return ContentService.createTextOutput(JSON.stringify({
        success: false,
        error: { code: 'INTERNAL_ERROR', message: err.message }
      })).setMimeType(ContentService.MimeType.JSON);
    }
    throw err;
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    ApiHandler,
    doPost
  };
}
