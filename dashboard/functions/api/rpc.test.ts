import { describe, expect, test } from 'vitest'
// @ts-expect-error JS module without .d.ts
import { canonicalJson, handleRpcRequest } from './rpc.js'

async function verifySignature(envelope: {
  version: string
  timestamp: number
  nonce: string
  payload: unknown
  signature: string
}, secret: string) {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sigBase = `${envelope.version}\n${envelope.timestamp}\n${envelope.nonce}\n${canonicalJson(envelope.payload)}`
  const bytes = await crypto.subtle.sign('HMAC', key, enc.encode(sigBase))
  const hex = Array.from(new Uint8Array(bytes)).map(b => b.toString(16).padStart(2, '0')).join('')
  return hex === envelope.signature
}

describe('Cloudflare Pages /api/rpc proxy', () => {
  const env = {
    APPS_SCRIPT_WEBAPP_URL: 'https://script.google.com/macros/s/test/exec',
    GATEWAY_SHARED_SECRET: 'super-secret'
  }

  test('rejects non-POST, invalid JSON, unknown function, and missing config', async () => {
    const rGet = await handleRpcRequest(new Request('https://app.example/api/rpc', { method: 'GET' }), env)
    expect(rGet.status).toBe(405)

    const rBadJson = await handleRpcRequest(new Request('https://app.example/api/rpc', { method: 'POST', body: '{' }), env)
    expect(rBadJson.status).toBe(400)

    const rUnknown = await handleRpcRequest(new Request('https://app.example/api/rpc', {
      method: 'POST',
      body: JSON.stringify({ fn: 'setupDatabaseSchema', args: [] })
    }), env)
    expect(rUnknown.status).toBe(400)
    expect((await rUnknown.json()).error.code).toBe('UNKNOWN_FUNCTION')

    const rNoEnv = await handleRpcRequest(new Request('https://app.example/api/rpc', {
      method: 'POST',
      body: JSON.stringify({ fn: 'getAppInfo', args: [] })
    }), {})
    expect(rNoEnv.status).toBe(500)
  })

  test('signs envelope with GATEWAY_SHARED_SECRET and returns Apps Script data', async () => {
    let forwardedEnvelope: Record<string, unknown> | null = null
    const fakeFetch = async (_url: string, init: RequestInit) => {
      forwardedEnvelope = JSON.parse(String(init.body))
      return new Response(JSON.stringify({
        success: true,
        data: { env: 'staging' },
        error: null,
        correlation_id: 'corr_1'
      }), { status: 200 })
    }

    const res = await handleRpcRequest(new Request('https://app.example/api/rpc', {
      method: 'POST',
      body: JSON.stringify({ fn: 'getAppInfo', args: [] })
    }), env, fakeFetch)

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, data: { env: 'staging' } })
    expect(forwardedEnvelope).not.toBeNull()
    expect(await verifySignature(forwardedEnvelope as never, env.GATEWAY_SHARED_SECRET)).toBe(true)
  })

  test('forwards getCoffeeStats like any other allowlisted dashboard function', async () => {
    let forwardedEnvelope: { payload: { fn: string; args: unknown[] } } | null = null
    const fakeFetch = async (_url: string, init: RequestInit) => {
      forwardedEnvelope = JSON.parse(String(init.body))
      return new Response(JSON.stringify({ success: true, data: { total: 0 }, error: null, correlation_id: 'corr_2' }), { status: 200 })
    }
    const res = await handleRpcRequest(new Request('https://app.example/api/rpc', {
      method: 'POST',
      body: JSON.stringify({ fn: 'getCoffeeStats', args: ['tok', { month: '2026-11' }] })
    }), env, fakeFetch)
    expect(res.status).toBe(200)
    expect(forwardedEnvelope?.payload.fn).toBe('getCoffeeStats')
  })

  test('forwards getCreditCardBills like any other allowlisted dashboard function', async () => {
    let forwardedEnvelope: { payload: { fn: string; args: unknown[] } } | null = null
    const fakeFetch = async (_url: string, init: RequestInit) => {
      forwardedEnvelope = JSON.parse(String(init.body))
      return new Response(JSON.stringify({ success: true, data: { has_cards: false, cards: [] }, error: null, correlation_id: 'corr_3' }), { status: 200 })
    }
    const res = await handleRpcRequest(new Request('https://app.example/api/rpc', {
      method: 'POST',
      body: JSON.stringify({ fn: 'getCreditCardBills', args: ['tok'] })
    }), env, fakeFetch)
    expect(res.status).toBe(200)
    expect(forwardedEnvelope?.payload.fn).toBe('getCreditCardBills')
  })

  test('maps UNAUTHORIZED errors to HTTP 401 without exposing secrets', async () => {
    const fakeFetch = async () => new Response(JSON.stringify({
      success: false,
      data: null,
      error: { code: 'UNAUTHORIZED', message: 'UNAUTHORIZED: Token tidak valid.' }
    }), { status: 200 })

    const res = await handleRpcRequest(new Request('https://app.example/api/rpc', {
      method: 'POST',
      body: JSON.stringify({ fn: 'getOverview', args: ['bad-token', {}] })
    }), env, fakeFetch)

    expect(res.status).toBe(401)
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.error.code).toBe('UNAUTHORIZED')
  })
})
