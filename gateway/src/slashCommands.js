/**
 * Numi Gateway - Slack slash command (/numi)
 *
 * Slack expects an answer within 3 seconds, and Apps Script often needs longer, so:
 * 1. verify Slack's signature and the owner allowlist,
 * 2. answer at once with an ephemeral "⏳" message,
 * 3. in ctx.waitUntil: ask Apps Script (signed envelope, action "slashCommand"),
 *    then replace the "⏳" message through Slack's response_url.
 * Answers are ephemeral: only the person who typed the command sees them.
 */

import { signEnvelope } from './signer.js';
import { labelForEnv } from './notify.js';
import { verifySlackSignature, buildCommandBlocks } from './slack.js';

const COMMAND_TIMEOUT_MS = 25000;
const MAX_TEXT = 200;
const SLACK_TEXT_LIMIT = 3900;

const ephemeral = (text) =>
  new Response(JSON.stringify({ response_type: 'ephemeral', text }), { headers: { 'Content-Type': 'application/json' } });

/** response_url comes from the signed Slack body, but only ever post back to Slack. */
export function isSlackResponseUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && u.hostname === 'hooks.slack.com' && u.pathname.startsWith('/commands/');
  } catch (e) {
    return false;
  }
}

async function postToResponseUrl(responseUrl, text, commands = null) {
  const body = text.length > SLACK_TEXT_LIMIT ? `${text.slice(0, SLACK_TEXT_LIMIT)}\n…` : text;
  const payload = { response_type: 'ephemeral', replace_original: true, text: body };
  const blocks = buildCommandBlocks(body, commands);
  if (blocks) payload.blocks = blocks;
  try {
    const res = await fetch(responseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) console.error(`[slash] response_url HTTP ${res.status}`);
  } catch (err) {
    console.error('[slash] response_url failed:', err.message);
  }
}

/** Asks Apps Script for the answer and posts it back. Never throws. */
export async function runSlashCommand(env, command) {
  const label = (t) => labelForEnv(env, t);
  const webappUrl = (env.APPS_SCRIPT_WEBAPP_URL || '').trim();
  const secret = (env.GATEWAY_SHARED_SECRET || '').trim();
  if (!webappUrl || !secret) {
    await postToResponseUrl(command.response_url, label('⚠️ Gateway belum dikonfigurasi.'));
    return;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), COMMAND_TIMEOUT_MS);
  try {
    const envelope = await signEnvelope({
      action: 'slashCommand',
      command: {
        text: command.text,
        name: command.name || '/numi',
        user_id: command.user_id || '',
        channel_id: command.channel_id || '',
        trigger_id: command.trigger_id || '',
        dashboard_url: (env.DASHBOARD_URL || '').trim(),
        app_version: (env.APP_VERSION || '').trim().slice(0, 60)
      }
    }, secret, `slash_${command.trigger_id || Date.now()}`);
    const startedAt = Date.now();
    const res = await fetch(webappUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(envelope),
      redirect: 'follow',
      signal: controller.signal
    });
    const raw = await res.text();
    console.log(`[slash] "${command.text.split(/\s+/)[0] || 'help'}" → Apps Script HTTP ${res.status} in ${Date.now() - startedAt}ms`);
    let result = null;
    try { result = JSON.parse(raw); } catch (e) { result = null; }
    if (result && result.success && result.data && result.data.reply) {
      await postToResponseUrl(command.response_url, label(result.data.reply.text), result.data.reply.commands);
    } else {
      const msg = (result && result.error && result.error.message) || `Apps Script HTTP ${res.status}`;
      console.error('[slash] Apps Script error:', result && result.error ? result.error.code : res.status);
      await postToResponseUrl(command.response_url, label(`⚠️ ${msg}`));
    }
  } catch (err) {
    const timedOut = err.name === 'AbortError';
    console.error('[slash] failed:', timedOut ? 'timeout' : err.message);
    await postToResponseUrl(command.response_url, label(timedOut
      ? 'Numi butuh waktu lebih lama dari biasanya. Coba lagi sebentar ya.'
      : 'Waduh, ada kendala di gateway. Coba lagi sebentar ya.'));
  } finally {
    clearTimeout(timer);
  }
}

/** POST /webhooks/slack/commands */
export async function handleSlackCommand(request, env, ctx) {
  const rawBody = await request.text();
  const signingSecret = (env.SLACK_SIGNING_SECRET || '').trim();
  if (!signingSecret) {
    console.error('SLACK_SIGNING_SECRET is not configured; rejecting slash command.');
    return new Response('Gateway not configured', { status: 500 });
  }
  const verif = await verifySlackSignature(rawBody, request.headers, signingSecret);
  if (!verif.isValid) {
    console.warn('[slash] signature check failed:', verif.error);
    return new Response(JSON.stringify({ error: verif.error }), { status: 401, headers: { 'Content-Type': 'application/json' } });
  }

  const form = new URLSearchParams(rawBody);
  // Slack's periodic certificate check.
  if (form.get('ssl_check') === '1') return new Response('', { status: 200 });

  const owner = (env.OWNER_SLACK_USER_ID || '').trim();
  const userId = form.get('user_id') || '';
  if (!owner || userId !== owner) {
    console.warn(`[slash] ignored command from non-owner ${userId}`);
    return ephemeral(labelForEnv(env, 'Maaf, perintah ini hanya untuk pemilik akun.'));
  }

  const responseUrl = form.get('response_url') || '';
  if (!isSlackResponseUrl(responseUrl)) {
    console.warn('[slash] invalid response_url');
    return new Response('Bad request', { status: 400 });
  }

  const text = (form.get('text') || '').trim().slice(0, MAX_TEXT);
  // The configured name (/numi, /numi-staging, …) so help text matches what the owner typed.
  const rawName = form.get('command') || '';
  const name = /^\/[a-z0-9_-]{1,32}$/i.test(rawName) ? rawName : '/numi';
  ctx.waitUntil(runSlashCommand(env, {
    text,
    name,
    user_id: userId,
    channel_id: form.get('channel_id') || '',
    response_url: responseUrl,
    trigger_id: form.get('trigger_id') || ''
  }));
  return ephemeral(labelForEnv(env, '⏳ Sebentar, Numi cek dulu…'));
}
