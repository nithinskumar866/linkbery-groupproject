// One-time import of round 1–3 browser data into the logged-in account
// (backend/API.md section 5, "Migration").
//
// Before the server existed, each browser kept its own accounts in localStorage:
//   linkbery.users = [{ id, email, ... }], and per local account id:
//   linkbery.saved.<id>, linkbery.progress.<id>, linkbery.notes.<id>,
//   linkbery.plans.<id>, linkbery.watch.<id> (plus notifications and public settings).
// After login we look for the old account with the same email (or the only old
// account on this device) and offer to import it via POST /api/me/import.
// Importing removes the old keys; dismissing remembers the choice for this account.
import { api } from './api.js'
import { applyState, getUser } from './session.js'

const LEGACY = Object.freeze({
  saved: 'linkbery.saved.',
  progress: 'linkbery.progress.',
  notes: 'linkbery.notes.',
  plans: 'linkbery.plans.',
  watch: 'linkbery.watch.',
})
// Old keys that are removed after an import but not sent (the server rebuilds them).
const LEGACY_EXTRA = Object.freeze(['linkbery.notifications.', 'linkbery.public.'])
const USERS_KEY = 'linkbery.users'
const SESSION_KEY = 'linkbery.session'
const DISMISSED_PREFIX = 'linkbery.migration.done.'

function storage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) return globalThis.localStorage
  } catch {
    // Blocked storage: nothing to migrate.
  }
  return null
}

function keys(s) {
  const out = []
  try {
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i)
      if (k) out.push(k)
    }
  } catch {
    // ignore
  }
  return out
}

function readJson(s, key) {
  try {
    const raw = s.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

function cleanData(kind, value) {
  if (kind === 'saved') return Array.isArray(value) ? value.filter((id) => typeof id === 'string') : []
  return isObject(value) ? value : {}
}

const countOf = (value) => (Array.isArray(value) ? value.length : Object.keys(value).length)

function localAccountIds(s) {
  const ids = new Set()
  for (const k of keys(s)) {
    for (const prefix of Object.values(LEGACY)) {
      if (k.startsWith(prefix) && k.length > prefix.length) ids.add(k.slice(prefix.length))
    }
  }
  return [...ids]
}

function dataFor(s, localId) {
  const data = {}
  const counts = {}
  let total = 0
  for (const [kind, prefix] of Object.entries(LEGACY)) {
    const value = cleanData(kind, readJson(s, prefix + localId))
    const n = countOf(value)
    if (!n) continue
    data[kind] = value
    counts[kind] = n
    total += n
  }
  return { data, counts, total }
}

/**
 * Old browser data for the logged-in user, or null when there is none (or the
 * banner was already answered). Returns { localId, data, counts, total }.
 */
export function findLegacyData(user = getUser()) {
  const s = storage()
  if (!s || !user) return null
  if (s.getItem(DISMISSED_PREFIX + user.id)) return null

  const candidates = localAccountIds(s)
    .map((localId) => ({ localId, ...dataFor(s, localId) }))
    .filter((c) => c.total > 0)
  if (!candidates.length) return null

  const localUsers = readJson(s, USERS_KEY)
  const email = String(user.email ?? '').toLowerCase()
  const byEmail = Array.isArray(localUsers)
    ? localUsers.find((u) => isObject(u) && typeof u.email === 'string' && u.email.toLowerCase() === email)
    : null
  const match = byEmail ? candidates.find((c) => c.localId === byEmail.id) : null
  if (match) return match
  // No account with this email: only offer the data when this device had a single account.
  return candidates.length === 1 ? candidates[0] : null
}

function removeLocalAccount(s, localId) {
  for (const prefix of [...Object.values(LEGACY), ...LEGACY_EXTRA]) {
    try {
      s.removeItem(prefix + localId)
    } catch {
      // ignore
    }
  }
  try {
    const users = readJson(s, USERS_KEY)
    const rest = Array.isArray(users) ? users.filter((u) => !(isObject(u) && u.id === localId)) : []
    if (rest.length) s.setItem(USERS_KEY, JSON.stringify(rest))
    else s.removeItem(USERS_KEY)
    const session = readJson(s, SESSION_KEY)
    if (!rest.length || session?.userId === localId) s.removeItem(SESSION_KEY)
  } catch {
    // ignore
  }
}

/**
 * Send the old data to POST /api/me/import, apply the merged state and remove
 * the old keys. Resolves to the server's { saved: n, ... } counts.
 */
export async function importLegacyData(found = findLegacyData()) {
  const user = getUser()
  if (!user) throw new Error('Please log in to import your data.')
  if (!found) return {}
  const res = await api('/api/me/import', { method: 'POST', body: found.data })
  if (res?.state && getUser()?.id === user.id) applyState(res.state)
  const s = storage()
  if (s) {
    removeLocalAccount(s, found.localId)
    try {
      s.setItem(DISMISSED_PREFIX + user.id, '1')
    } catch {
      // ignore
    }
  }
  return isObject(res?.imported) ? res.imported : {}
}

/** "Not now": don't offer it again for this account on this device. The old data is kept. */
export function dismissLegacyData(user = getUser()) {
  if (!user) return
  try {
    storage()?.setItem(DISMISSED_PREFIX + user.id, '1')
  } catch {
    // ignore
  }
}
