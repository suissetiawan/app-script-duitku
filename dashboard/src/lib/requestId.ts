/** Long enough to retry after a timeout, short enough that a later identical entry is a new one. */
const RETRY_WINDOW_MS = 10 * 60_000

const unconfirmed = new Map<string, { id: string; at: number }>()

/**
 * Sends a save with an ID the server uses to recognise a resend. A save that timed out may
 * still have reached the sheet, so saving the same content again reuses its ID; the ID is
 * forgotten once the server confirms.
 */
export async function withRequestId<I extends object, R>(
  action: string,
  input: I,
  send: (body: I & { request_id: string }) => Promise<R>
): Promise<R> {
  const key = `${action}:${JSON.stringify(input)}`
  const now = Date.now()
  const known = unconfirmed.get(key)
  const entry = known && now - known.at < RETRY_WINDOW_MS ? known : { id: `web_${crypto.randomUUID()}`, at: now }
  unconfirmed.set(key, entry)
  const result = await send({ ...input, request_id: entry.id })
  unconfirmed.delete(key)
  return result
}
