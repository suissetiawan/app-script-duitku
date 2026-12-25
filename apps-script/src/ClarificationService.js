/**
 * Numi - Multi-turn clarification
 *
 * When Numi has to ask a question ("Bayarnya pakai rekening apa?") the half-extracted
 * candidate is parked in the PendingClarifications tab. The owner's next message in the
 * same conversation is then read as the answer: it is sent to the AI together with the
 * parked candidate, and the completed candidate goes through the normal validation and
 * save path. Nothing here writes a transaction; it only remembers and matches.
 *
 * Matching is strict: same channel, same user, same conversation (a Slack thread in a
 * channel, the whole chat in a DM or Telegram), still pending, and not expired. Anything
 * else is a brand-new message.
 */

const CLARIFY_MAX_TURNS = 3;
const CLARIFY_DEFAULT_TTL_MINUTES = 30;
const CLARIFY_ORIGINAL_MAX = 300;
const CLARIFY_STATE_MAX = 8000;
const CLARIFY_SWEEP_MAX = 5; // each one is a sheet write while the owner waits

const CLARIFY_CANCEL_PHRASES = [
  'batal', 'batalkan', 'batalin', 'cancel', 'skip', 'lupakan', 'lupain',
  'gak jadi', 'ga jadi', 'gk jadi', 'nggak jadi', 'ngga jadi', 'enggak jadi',
  'tidak jadi', 'gajadi', 'gak usah', 'ga usah', 'nggak usah', 'tidak usah'
];

function _clConfig() {
  if (typeof Config !== 'undefined') return Config;
  return typeof require !== 'undefined' ? require('./Config.js').Config : null;
}

function _clRepo() {
  const repos = typeof Repositories !== 'undefined' ? Repositories : (typeof require !== 'undefined' ? require('./Repositories.js').Repositories : null);
  return repos ? repos.PendingClarifications : null;
}

function _clIds() {
  const utils = typeof Utils !== 'undefined' ? Utils : (typeof require !== 'undefined' ? require('./Utils.js') : null);
  return utils && utils.Ids ? utils.Ids : { pendingId: () => `pending_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}` };
}

class ClarificationService {
  /**
   * @param {Object} [options]
   * @param {Object} [options.repo] PendingClarifications repository
   * @param {Function} [options.now] () => epoch ms (tests)
   * @param {number} [options.ttlMinutes] overrides CLARIFICATION_TTL_MINUTES
   */
  constructor(options = {}) {
    this.repo = options.repo || _clRepo();
    this.now = options.now || (() => Date.now());
    this._ttlMinutes = options.ttlMinutes;
    this.maxTurns = options.maxTurns || CLARIFY_MAX_TURNS;
  }

  ttlMinutes() {
    if (Number.isInteger(this._ttlMinutes) && this._ttlMinutes > 0) return this._ttlMinutes;
    const cfg = _clConfig();
    const raw = cfg ? Number(cfg.get('CLARIFICATION_TTL_MINUTES')) : NaN;
    return Number.isInteger(raw) && raw >= 1 && raw <= 1440 ? raw : CLARIFY_DEFAULT_TTL_MINUTES;
  }

  /**
   * Identifies "this conversation". A channel message gets its own Slack thread, so the
   * thread is part of the key there; DMs and Telegram chats are one running conversation.
   * Returns null when the event cannot be pinned down, which disables matching for it.
   */
  conversationKey(event) {
    if (!event || !event.conversation_id) return null;
    const conv = String(event.conversation_id);
    if (event.channel === 'slack' && !conv.startsWith('D')) {
      const rc = event.reply_context || {};
      return `${conv}:${rc.thread_ts || ''}`;
    }
    return conv;
  }

  /** True for "batal", "gak jadi", ... (the whole message, ignoring case and punctuation). */
  isCancel(text) {
    const t = String(text || '').toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
    return t !== '' && CLARIFY_CANCEL_PHRASES.indexOf(t) !== -1;
  }

  /**
   * The open question for this sender in this conversation, or null. Stale ones are
   * marked expired on the way, so an old question never swallows a fresh message.
   */
  findActive(event) {
    if (!this.repo || !event || !event.channel || !event.user_id) return null;
    const key = this.conversationKey(event);
    if (!key) return null;
    const now = this.now();
    let live = null;
    this.repo.listActive(event.channel, event.user_id, key).forEach(row => {
      if (new Date(row.expires_at).getTime() > now) {
        live = row;
      } else {
        this.repo.update(row.pending_id, { status: 'expired', updated_at: new Date(now).toISOString() });
      }
    });
    if (!live) return null;
    return Object.assign({}, live, { state: this._parseState(live.candidate_json) });
  }

  _parseState(json) {
    try {
      const s = JSON.parse(json || '{}');
      return s && typeof s === 'object' ? s : {};
    } catch (e) {
      return {};
    }
  }

  /** What the AI needs to read the owner's reply as an answer. */
  contextFor(pending) {
    const st = pending.state || this._parseState(pending.candidate_json);
    const previous = {};
    if (st.intent) previous.intent = st.intent;
    if (Array.isArray(st.transactions)) previous.transactions = st.transactions;
    if (Array.isArray(st.debts)) previous.debts = st.debts;
    return {
      question_asked: pending.question,
      original_message: st.original_text || null,
      previous_candidate: previous
    };
  }

  /**
   * The parked candidate completed with the account the owner named, or null when the AI
   * has to read the answer. Only for the plain case: the reply is exactly one active
   * account's name (what a button sends) and the account is the only thing missing.
   */
  completeWithAccount(pending, text, accounts) {
    const st = pending.state || this._parseState(pending.candidate_json);
    const txs = Array.isArray(st.transactions) ? st.transactions : [];
    const debts = Array.isArray(st.debts) ? st.debts : [];
    if (st.intent !== 'create_transaction' || !txs.length || debts.length) return null;
    if (!/rekening|akun|account|dompet|kartu|pakai apa|pakai mana/i.test(String(pending.question || ''))) return null;

    const norm = (v) => String(v || '').trim().toLowerCase();
    const answer = norm(text);
    const named = (accounts || []).filter(a => a && a.account_id && norm(a.account_name) === answer);
    if (!answer || named.length !== 1) return null;

    const onlyAccountMissing = txs.every(t => t && (t.type === 'expense' || t.type === 'income') &&
      Number.isInteger(t.amount) && t.amount > 0 && t.description && t.category_id &&
      [].concat(t.missing_fields || []).every(f => f === 'account_id' || f === 'account'));
    if (!onlyAccountMissing || txs.every(t => t.account_id)) return null;

    return {
      intent: st.intent,
      needs_clarification: false,
      transactions: txs.map(t => Object.assign({}, t, { account_id: t.account_id || named[0].account_id, missing_fields: [] }))
    };
  }

  /**
   * Parks the question. A reply that needs yet another answer updates the same row;
   * a first question replaces any other open one in this conversation.
   * @returns {{ row: Object, turn: number }}
   */
  save({ event, eventKey, candidate, question, pending }) {
    const nowIso = new Date(this.now()).toISOString();
    const expiresAt = new Date(this.now() + this.ttlMinutes() * 60000).toISOString();
    const prev = pending ? (pending.state || this._parseState(pending.candidate_json)) : {};
    const turn = (prev.turn || 0) + 1;

    const state = {
      intent: candidate && candidate.intent ? String(candidate.intent) : '',
      transactions: candidate && Array.isArray(candidate.transactions) ? candidate.transactions : [],
      debts: candidate && Array.isArray(candidate.debts) ? candidate.debts : [],
      original_text: prev.original_text || String((event && event.text) || '').slice(0, CLARIFY_ORIGINAL_MAX),
      turn
    };
    let json = JSON.stringify(state);
    if (json.length > CLARIFY_STATE_MAX) {
      // Oversized candidate: keep only the wording, the AI re-reads it from there.
      json = JSON.stringify({ intent: state.intent, original_text: state.original_text, turn });
    }

    if (pending) {
      const row = this.repo.update(pending.pending_id, {
        event_key: eventKey, candidate_json: json, question, expires_at: expiresAt, updated_at: nowIso
      });
      return { row, turn };
    }

    this.repo.listActive(event.channel, event.user_id, this.conversationKey(event)).forEach(old => {
      this.repo.update(old.pending_id, { status: 'cancelled', updated_at: nowIso });
    });
    // Unanswered questions in other threads are never looked up again, so close them here.
    this.repo.listExpired(this.now()).slice(0, CLARIFY_SWEEP_MAX).forEach(old => {
      this.repo.update(old.pending_id, { status: 'expired', updated_at: nowIso });
    });
    const row = this.repo.create({
      pending_id: _clIds().pendingId(),
      event_key: eventKey,
      channel: event.channel,
      user_id: event.user_id,
      conversation_id: this.conversationKey(event),
      candidate_json: json,
      question,
      status: 'pending',
      expires_at: expiresAt,
      created_at: nowIso,
      updated_at: nowIso
    });
    return { row, turn };
  }

  resolve(pending) {
    return this.repo.update(pending.pending_id, { status: 'resolved', updated_at: new Date(this.now()).toISOString() });
  }

  cancel(pending) {
    return this.repo.update(pending.pending_id, { status: 'cancelled', updated_at: new Date(this.now()).toISOString() });
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { ClarificationService, CLARIFY_MAX_TURNS, CLARIFY_DEFAULT_TTL_MINUTES, CLARIFY_CANCEL_PHRASES };
}
