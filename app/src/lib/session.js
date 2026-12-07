// In-memory session: the logged-in user and their account data as last
// received from GET /api/me/state. Nothing here is persisted in the browser;
// the server keeps the session in an httpOnly cookie.
//
// Each piece of state ("slice": saved, progress, notes, plans, watch,
// notifications, publicProfile) keeps its reference until it changes, so the
// stores built on top can return stable snapshots to useSyncExternalStore.
// This module has no imports, so it can be loaded before the course data.

export const STATE_KEYS = Object.freeze(['saved', 'progress', 'notes', 'plans', 'watch', 'notifications', 'publicProfile'])

let user = null
let slices = {}
// Bumped whenever the logged-in account changes, so late responses for the
// previous account are ignored.
let generation = 0

const userListeners = new Set()
const sliceListeners = new Map(STATE_KEYS.map((k) => [k, new Set()]))

function call(listeners, value) {
  for (const l of [...listeners]) {
    try {
      l(value)
    } catch (err) {
      console.error(err)
    }
  }
}

const emitUser = () => call(userListeners, user)
const emitSlice = (key) => call(sliceListeners.get(key) ?? [], slices[key])
const emitAllSlices = () => STATE_KEYS.forEach(emitSlice)

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/** Public user object: { id, name, email, role, avatar, createdAt }. */
function cleanUser(u) {
  if (!isObject(u) || typeof u.id !== 'string' || !u.id) return null
  return {
    id: u.id,
    name: typeof u.name === 'string' ? u.name : '',
    email: typeof u.email === 'string' ? u.email : '',
    role: u.role === 'admin' ? 'admin' : 'student',
    avatar: typeof u.avatar === 'string' && u.avatar ? u.avatar : null,
    createdAt: typeof u.createdAt === 'string' ? u.createdAt : null,
  }
}

const sameUser = (a, b) => JSON.stringify(a) === JSON.stringify(b)

export const getUser = () => user
export const getGeneration = () => generation

export function subscribeUser(listener) {
  userListeners.add(listener)
  return () => userListeners.delete(listener)
}

/**
 * Set the logged-in user (or null). Switching accounts clears the cached
 * state; the same account with new details (name, avatar) keeps it.
 */
export function setUser(next) {
  const clean = cleanUser(next)
  const switched = (clean?.id ?? null) !== (user?.id ?? null)
  if (!switched && (clean === user || sameUser(clean, user))) return user
  user = clean
  if (switched) {
    generation++
    slices = {}
    emitUser()
    emitAllSlices()
  } else {
    emitUser()
  }
  return user
}

/** Apply a full /api/me/state (or /api/me/import "state") response. */
export function applyState(state) {
  if (!isObject(state)) return
  if (state.user) setUser(state.user)
  if (!user) return
  for (const key of STATE_KEYS) {
    if (key in state && state[key] !== slices[key]) {
      slices = { ...slices, [key]: state[key] }
      emitSlice(key)
    }
  }
}

export const getSlice = (key) => slices[key]

export function setSlice(key, value) {
  if (!user || slices[key] === value) return
  slices = { ...slices, [key]: value }
  emitSlice(key)
}

/** Listener is called when the slice changes and when the account changes. */
export function subscribeSlice(key, listener) {
  const set = sliceListeners.get(key)
  if (!set) throw new Error(`Unknown state key "${key}".`)
  set.add(listener)
  return () => set.delete(listener)
}

/** Tests only: forget everything. */
export function resetSession() {
  user = null
  slices = {}
  generation++
  emitUser()
  emitAllSlices()
}
