import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, NETWORK_MESSAGE, SESSION_EXPIRED_MESSAGE, api, errorMessage, isNetworkError, onUnauthenticated } from './api.js'
import { jsonResponse } from './test-utils.js'

afterEach(() => {
  vi.unstubAllGlobals()
  onUnauthenticated(null)
})

const stubFetch = (impl) => {
  const fn = vi.fn(impl)
  vi.stubGlobal('fetch', fn)
  return fn
}

describe('api()', () => {
  it('sends JSON with credentials and returns the parsed body', async () => {
    const fetch = stubFetch(async () => jsonResponse(200, { saved: ['a'] }))
    await expect(api('/api/me/saved/a', { method: 'PUT', body: { x: 1 } })).resolves.toEqual({ saved: ['a'] })
    const [path, init] = fetch.mock.calls[0]
    expect(path).toBe('/api/me/saved/a')
    expect(init).toMatchObject({ method: 'PUT', credentials: 'include', body: '{"x":1}' })
    expect(init.headers['Content-Type']).toBe('application/json')
  })

  it('always sends a JSON content type (and "{}") on mutating requests, never on GET', async () => {
    const fetch = stubFetch(async () => jsonResponse(204))
    await expect(api('/api/auth/logout', { method: 'POST' })).resolves.toBeNull()
    expect(fetch.mock.calls[0][1]).toMatchObject({ body: '{}', headers: { 'Content-Type': 'application/json' } })
    await api('/api/me/saved/a', { method: 'delete' })
    expect(fetch.mock.calls[1][1].method).toBe('DELETE')
    await api('/api/auth/me')
    expect(fetch.mock.calls[2][1].body).toBeUndefined()
    expect(fetch.mock.calls[2][1].headers['Content-Type']).toBeUndefined()
  })

  it('turns error bodies into ApiError with status, code, message and fields', async () => {
    stubFetch(async () => jsonResponse(409, { error: { code: 'CONFLICT', message: 'That username is taken.', fields: { username: 'Taken' } } }))
    const err = await api('/api/me/public-profile', { method: 'PUT', body: {} }).catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 409, code: 'CONFLICT', message: 'That username is taken.', fields: { username: 'Taken' } })
    expect(errorMessage(err)).toBe('That username is taken.')
  })

  it('falls back to a friendly message when the body is missing or not JSON', async () => {
    stubFetch(async () => ({ status: 500, ok: false, text: async () => '<html>oops</html>' }))
    await expect(api('/api/x')).rejects.toMatchObject({ status: 500, code: 'INTERNAL', message: expect.stringMatching(/went wrong/) })
    stubFetch(async () => jsonResponse(429, {}))
    await expect(api('/api/x')).rejects.toMatchObject({ code: 'RATE_LIMITED', message: expect.stringMatching(/Too many requests/) })
  })

  it('reports a network failure with code NETWORK and the agreed message', async () => {
    stubFetch(async () => {
      throw new TypeError('Failed to fetch')
    })
    const err = await api('/api/auth/me').catch((e) => e)
    expect(err).toMatchObject({ status: 0, code: 'NETWORK', message: NETWORK_MESSAGE })
    expect(isNetworkError(err)).toBe(true)
  })

  it('treats a bare gateway error from a proxy as the API being unreachable', async () => {
    stubFetch(async () => ({ status: 502, ok: false, text: async () => '' }))
    const err = await api('/api/auth/me').catch((e) => e)
    expect(err).toMatchObject({ status: 502, code: 'NETWORK', message: NETWORK_MESSAGE })
    expect(isNetworkError(err)).toBe(true)
    // The API's own 503 (with its error body) stays as it is.
    stubFetch(async () => jsonResponse(503, { error: { code: 'UNAVAILABLE', message: 'Database is starting.' } }))
    await expect(api('/api/x')).rejects.toMatchObject({ status: 503, code: 'UNAVAILABLE', message: 'Database is starting.' })
  })

  it('times out as a network error, but a caller abort stays an AbortError', async () => {
    stubFetch((path, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))))
    await expect(api('/api/slow', { timeoutMs: 20 })).rejects.toMatchObject({ code: 'NETWORK' })
    const controller = new AbortController()
    const pending = api('/api/slow', { signal: controller.signal, timeoutMs: 0 })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    await expect(api('/api/slow', { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('a 401 outside /api/auth calls the session-expired handler; login failures do not', async () => {
    const handler = vi.fn()
    onUnauthenticated(handler)
    stubFetch(async () => jsonResponse(401, { error: { code: 'UNAUTHENTICATED', message: 'Please log in.' } }))
    await expect(api('/api/me/saved/a', { method: 'PUT' })).rejects.toMatchObject({ code: 'UNAUTHENTICATED', message: SESSION_EXPIRED_MESSAGE })
    expect(handler).toHaveBeenCalledTimes(1)
    await expect(api('/api/auth/login', { method: 'POST', body: {} })).rejects.toMatchObject({ message: 'Please log in.' })
    expect(handler).toHaveBeenCalledTimes(1)
  })
})
