/**
 * Numi Gateway - Outbound notifications (daily report, alerts)
 * One dispatcher for every channel, so adding Telegram later only touches this file.
 */
import { sendSlackReply } from './slack.js'

const SLACK_TARGET = /^[CGDU][A-Z0-9]{6,20}$/
const SLACK_TS = /^\d{6,12}\.\d{1,8}$/
const MAX_TEXT = 3500

export function isStaging(env) {
  return String(env.ENVIRONMENT || '').toLowerCase() === 'staging'
}

/** Every staging message is labelled so a test bot is never mistaken for the real one. */
export function labelForEnv(env, text) {
  return isStaging(env) ? `🧪 [STAGING] ${text}` : text
}

/**
 * Delivers one notification. Never throws.
 * @returns {Promise<{ok: boolean, error?: string}>}
 */
export async function deliverNotification(env, notification) {
  const n = notification || {}
  const text = typeof n.text === 'string' ? n.text.slice(0, MAX_TEXT) : ''
  if (!text) return { ok: false, error: 'EMPTY_TEXT' }

  if (n.channel === 'slack') {
    const token = (env.SLACK_BOT_TOKEN || '').trim()
    if (!token) return { ok: false, error: 'SLACK_BOT_TOKEN belum diisi di Worker' }
    if (!SLACK_TARGET.test(String(n.target || ''))) return { ok: false, error: 'ID channel Slack tidak valid' }
    // Chat replies go into the thread of the user's message; reports/alerts have no thread.
    const threadTs = n.thread_ts && SLACK_TS.test(String(n.thread_ts)) ? String(n.thread_ts) : null
    try {
      await sendSlackReply(token, n.target, threadTs, labelForEnv(env, text), n.buttons)
      return { ok: true }
    } catch (err) {
      // e.g. "Slack postMessage failed: not_in_channel"
      return { ok: false, error: String(err && err.message || err).replace(/^Slack postMessage failed: /, 'Slack: ') }
    }
  }
  return { ok: false, error: `Channel "${n.channel}" belum didukung` }
}
