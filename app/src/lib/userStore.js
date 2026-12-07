// Shared plumbing for the per-user stores (saved, progress, notes, plans,
// watchlist, notifications, public profile settings).
//
// Reads are synchronous: they come from the in-memory copy of GET /api/me/state
// (session.js) and return a stable snapshot until that data changes, as
// useSyncExternalStore requires. Guests get `empty`.
//
// Writes are optimistic: the cache changes at once, the request goes to the
// API, and the returned Promise resolves with the server's answer. On an error
// the change is rolled back and the Promise rejects with a friendly message.
import { getGeneration, getSlice, getUser, setSlice, subscribeSlice } from './session.js'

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

export const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/** Throws (synchronously inside an async write, so it rejects) when nobody is logged in. */
export function requireUser(message) {
  const user = getUser()
  if (!user) throw new Error(message)
  return user
}

function withEntry(raw, id, value) {
  const next = isObject(raw) ? { ...raw } : {}
  if (value === undefined) delete next[id]
  else next[id] = value
  return next
}

function withMember(raw, id, present) {
  const list = Array.isArray(raw) ? raw.filter((x) => x !== id) : []
  return present ? [...list, id] : list
}

/**
 * createUserStore({ key, parse, empty })
 *   key: the /api/me/state field this store reads ("saved", "progress", ...)
 *   parse(rawOrUndefined) -> clean value (return `empty` when there is nothing)
 */
export function createUserStore({ key, parse, empty }) {
  let snapUserId = null
  let snapRaw
  let snap = empty

  function get() {
    const user = getUser()
    if (!user) {
      snapUserId = null
      snapRaw = undefined
      snap = empty
      return empty
    }
    const raw = getSlice(key)
    if (user.id === snapUserId && raw === snapRaw && snap !== undefined) return snap
    let value
    try {
      value = raw === undefined ? empty : parse(raw)
    } catch {
      value = empty
    }
    snapUserId = user.id
    snapRaw = raw
    snap = value ?? empty
    return snap
  }

  const subscribe = (listener) => subscribeSlice(key, () => listener(get()))

  // One counter per item: when two writes to the same item overlap, only the
  // latest one may apply its answer or roll back.
  const tokens = new Map()

  function run(token, { optimistic, request, apply, revert }) {
    const generation = getGeneration()
    const n = (tokens.get(token) ?? 0) + 1
    tokens.set(token, n)
    const mine = () => generation === getGeneration() && tokens.get(token) === n
    setSlice(key, optimistic(getSlice(key)))
    let promise
    try {
      promise = Promise.resolve(request())
    } catch (err) {
      promise = Promise.reject(err)
    }
    return promise.then(
      (res) => {
        if (mine()) setSlice(key, apply(getSlice(key), res))
        return res
      },
      (err) => {
        if (mine()) setSlice(key, revert(getSlice(key)))
        throw err
      },
    )
  }

  /** Map slice ({ [id]: entry }): set (or delete with `undefined`) one entry. */
  function writeEntry(id, value, request, pick) {
    const raw = getSlice(key)
    const prev = isObject(raw) ? raw[id] : undefined
    return run(id, {
      optimistic: (r) => withEntry(r, id, value),
      request,
      apply: (r, res) => {
        const map = pick(res)
        return isObject(map) ? withEntry(r, id, map[id]) : r
      },
      revert: (r) => withEntry(r, id, prev),
    })
  }

  /** Array slice ([id]): add or remove one id. */
  function writeMember(id, present, request, pick) {
    const raw = getSlice(key)
    const prev = Array.isArray(raw) && raw.includes(id)
    return run(id, {
      optimistic: (r) => withMember(r, id, present),
      request,
      apply: (r, res) => {
        const list = pick(res)
        return Array.isArray(list) ? withMember(r, id, list.includes(id)) : r
      },
      revert: (r) => withMember(r, id, prev),
    })
  }

  /** Replace the whole slice; the server's answer replaces it again. */
  function writeAll(value, request, pick) {
    const prev = getSlice(key)
    return run('*', {
      optimistic: () => value,
      request,
      apply: (r, res) => {
        const next = pick(res)
        return next === undefined ? r : next
      },
      revert: () => prev,
    })
  }

  /** Set the slice from the server without a request (e.g. a refresh). */
  const replace = (value) => setSlice(key, value)
  const raw = () => getSlice(key)

  return { get, subscribe, writeEntry, writeMember, writeAll, replace, raw }
}
