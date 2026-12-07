// Shared plumbing for per-user localStorage stores (plans, notes, watchlist,
// notifications, public profile settings). Same pattern as saved.js and
// progress.js: key "<prefix><userId>", stable snapshots between changes,
// re-read when the logged-in user changes, cross-tab sync, guests get `empty`.
import { getCurrentUser, subscribeAuth } from './auth.js'

export const IS_DEV = (() => {
  try {
    return Boolean(import.meta.env?.DEV)
  } catch {
    return false
  }
})()

/** Development-only warning for misspelled option keys (CONTRACT.md integration rule). */
export function warnUnknownKeys(fnName, options, allowed) {
  if (!IS_DEV || !options || typeof options !== 'object') return
  const unknown = Object.keys(options).filter((k) => !allowed.includes(k))
  if (unknown.length) {
    console.warn(`[linkbery] ${fnName}: unknown option(s) ${unknown.map((k) => `"${k}"`).join(', ')} ignored. Allowed: ${allowed.join(', ')}.`)
  }
}

export function storage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) return globalThis.localStorage
  } catch {
    // Access can throw (e.g. blocked storage); treat as unavailable.
  }
  return null
}

export function readRaw(key) {
  try {
    return storage()?.getItem(key) ?? null
  } catch {
    return null
  }
}

export function writeRaw(key, value, failMessage = 'Could not save your data in this browser.') {
  const s = storage()
  if (!s) throw new Error('Saving is not available in this browser.')
  try {
    s.setItem(key, value)
  } catch {
    throw new Error(failMessage)
  }
}

export function parseJson(raw) {
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

export function newId(prefix = 'id') {
  const c = globalThis.crypto
  if (typeof c?.randomUUID === 'function') return c.randomUUID()
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function onStorageKey(match, callback) {
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('storage', (e) => {
      if (e.key === null || (e.key && match(e.key))) callback()
    })
  }
}

/**
 * createUserStore({ prefix, parse, empty, failMessage })
 *   parse(parsedJsonOrNull) -> value (return `empty` when there is nothing)
 * Returns { get, write(userId, value), emit, subscribe, key(userId) }.
 */
export function createUserStore({ prefix, parse, empty, failMessage }) {
  let snapUserId = null
  let snapRaw
  let snap = empty

  function get() {
    const user = getCurrentUser()
    if (!user) {
      snapUserId = null
      snapRaw = undefined
      snap = empty
      return empty
    }
    const raw = readRaw(prefix + user.id)
    if (user.id === snapUserId && raw === snapRaw) return snap
    let value
    try {
      value = parse(parseJson(raw))
    } catch {
      value = empty
    }
    snapUserId = user.id
    snapRaw = raw
    snap = value ?? empty
    return snap
  }

  const listeners = new Set()
  function emit() {
    const value = get()
    for (const l of [...listeners]) {
      try {
        l(value)
      } catch (err) {
        console.error(err)
      }
    }
  }

  function write(userId, value) {
    writeRaw(prefix + userId, JSON.stringify(value), failMessage)
    emit()
  }

  function subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  let lastUserId = getCurrentUser()?.id ?? null
  subscribeAuth((user) => {
    const id = user?.id ?? null
    if (id === lastUserId) return
    lastUserId = id
    emit()
  })

  onStorageKey((k) => k.startsWith(prefix), emit)

  return { get, write, emit, subscribe, key: (userId) => prefix + userId }
}
