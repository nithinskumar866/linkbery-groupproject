// Fetch client for the Linkbery API (backend/API.md sections 2 and 5).
// Same-origin "/api" in development (Vite proxy) and production (host rewrite).
// Every failure becomes an ApiError with a friendly message the UI can show as-is.
// This module has no imports, so any lib module can use it.

export const NETWORK_MESSAGE = 'Can’t reach Linkbery right now. Check your connection.'
export const SESSION_EXPIRED_MESSAGE = 'Your session has expired. Please log in again.'

const DEFAULT_MESSAGES = {
  400: 'Please check the details and try again.',
  401: 'Please log in to continue.',
  403: 'You don’t have permission to do that.',
  404: 'We couldn’t find that.',
  409: 'That conflicts with existing data.',
  413: 'That is too large to send.',
  429: 'Too many requests. Please wait a moment and try again.',
  502: 'The service is unavailable right now. Please try again later.',
  503: 'The service is unavailable right now. Please try again later.',
}
const FALLBACK_MESSAGE = 'Something went wrong on our side. Please try again.'

const CODE_BY_STATUS = {
  400: 'VALIDATION',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  429: 'RATE_LIMITED',
  502: 'AI_UNAVAILABLE',
  503: 'AI_UNAVAILABLE',
}

export class ApiError extends Error {
  constructor({ status = 0, code = 'INTERNAL', message = FALLBACK_MESSAGE, fields = null } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.fields = fields
  }
}

export const isNetworkError = (err) => err instanceof ApiError && err.code === 'NETWORK'

/** Friendly text for any error (ApiError, validation Error or something unexpected). */
export function errorMessage(err, fallback = FALLBACK_MESSAGE) {
  if (err && typeof err.message === 'string' && err.message && err.name !== 'AbortError') return err.message
  return fallback
}

// Called when a logged-in request comes back 401 (expired or revoked session).
let unauthenticatedHandler = null
export function onUnauthenticated(handler) {
  unauthenticatedHandler = typeof handler === 'function' ? handler : null
}

function abortError() {
  try {
    return new DOMException('The request was cancelled.', 'AbortError')
  } catch {
    const err = new Error('The request was cancelled.')
    err.name = 'AbortError'
    return err
  }
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/**
 * api(path, { method = "GET", body, signal, timeoutMs = 15000 }) -> parsed JSON (null for 204).
 * Throws ApiError { status, code, message, fields }. A network failure or timeout has
 * code "NETWORK". If the caller's signal aborts, an AbortError is thrown instead.
 */
export async function api(path, { method = 'GET', body, signal, timeoutMs = 15000 } = {}) {
  const verb = String(method).toUpperCase()
  const headers = { Accept: 'application/json' }
  let payload
  // The server's CSRF check wants JSON on every mutating request, even with no body.
  if (MUTATING.has(verb) || body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body === undefined ? {} : body)
  }

  if (signal?.aborted) throw abortError()
  const controller = new AbortController()
  const onAbort = () => controller.abort()
  signal?.addEventListener?.('abort', onAbort, { once: true })
  const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null

  let res
  try {
    res = await fetch(path, { method: verb, headers, body: payload, credentials: 'include', signal: controller.signal })
  } catch {
    if (signal?.aborted) throw abortError()
    throw new ApiError({ status: 0, code: 'NETWORK', message: NETWORK_MESSAGE })
  } finally {
    if (timer) clearTimeout(timer)
    signal?.removeEventListener?.('abort', onAbort)
  }

  if (res.status === 204) return null

  let data = null
  try {
    const text = typeof res.text === 'function' ? await res.text() : JSON.stringify(await res.json())
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }

  if (res.ok) return data

  const info = data && typeof data === 'object' && data.error && typeof data.error === 'object' ? data.error : {}
  const status = res.status
  // A gateway error without the API's own error body means a proxy or host
  // answered because the API itself is down: treat it like a network failure.
  if ((status === 502 || status === 503 || status === 504) && !info.code) {
    throw new ApiError({ status, code: 'NETWORK', message: NETWORK_MESSAGE })
  }
  let code = typeof info.code === 'string' ? info.code : CODE_BY_STATUS[status] || 'INTERNAL'
  let message = typeof info.message === 'string' && info.message.trim() ? info.message : DEFAULT_MESSAGES[status] || FALLBACK_MESSAGE
  const fields = info.fields && typeof info.fields === 'object' ? info.fields : null

  // A request that needed a session got 401: the session is gone. Login itself
  // (wrong password) also answers 401, so auth routes are excluded.
  if (status === 401 && !String(path).startsWith('/api/auth/')) {
    code = 'UNAUTHENTICATED'
    message = SESSION_EXPIRED_MESSAGE
    try {
      unauthenticatedHandler?.()
    } catch (err) {
      console.error(err)
    }
  }
  throw new ApiError({ status, code, message, fields })
}

/** Encode one path segment (course ids, usernames...). */
export const seg = (value) => encodeURIComponent(String(value ?? ''))
