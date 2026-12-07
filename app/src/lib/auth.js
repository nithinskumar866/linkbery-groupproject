// Accounts, backed by the Linkbery API (/api/auth/*, /api/me). CONTRACT.md
// section 4 with the round 4 changes in backend/API.md section 5.
// The session lives in an httpOnly cookie set by the server; this module only
// keeps the current user in memory (see session.js). getCurrentUser() stays sync.
import { ApiError, SESSION_EXPIRED_MESSAGE, api, isNetworkError, onUnauthenticated } from './api.js'
import { applyState, getUser, setUser, subscribeUser } from './session.js'

export const MIN_PASSWORD = 8
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
export const STARTUP_TIMEOUT_MS = 4000

// --- Validation (the server checks again; this gives instant, friendly errors) ---
const normalizeEmail = (email) => String(email ?? '').trim().toLowerCase()

function checkEmail(email) {
  if (!email) throw new Error('Please enter your email address.')
  if (!EMAIL_RE.test(email)) throw new Error('Please enter a valid email address.')
}

function checkName(name) {
  if (!name) throw new Error('Please enter your name.')
  if (name.length > 80) throw new Error('Name must be 80 characters or fewer.')
}

function checkPassword(password, label = 'Password') {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    throw new Error(`${label} must be at least ${MIN_PASSWORD} characters.`)
  }
}

// --- Reads ------------------------------------------------------------------------
export const getCurrentUser = () => getUser()
export const subscribeAuth = (listener) => subscribeUser(listener)

/** True for accounts with role "admin" (set by the server). */
export const isAdmin = (user = getUser()) => user?.role === 'admin'

// Whether the last startup check reached the server.
let serverReachable = true
export const isServerReachable = () => serverReachable

// A request made with an expired session clears the user locally.
let expiredListener = null
/** UI hook: called once when the server reports that the session has expired. */
export function onSessionExpired(listener) {
  expiredListener = typeof listener === 'function' ? listener : null
}
onUnauthenticated(() => {
  if (!getUser()) return
  setUser(null)
  expiredListener?.(SESSION_EXPIRED_MESSAGE)
})

/** Load the account data (saved, progress, notes, ...) for the logged-in user. */
export async function refreshState({ signal, timeoutMs } = {}) {
  const state = await api('/api/me/state', { signal, timeoutMs })
  applyState(state)
  return state
}

/** After login/register: set the user, then fetch their data. A failed fetch leaves empty data. */
async function startSession(user) {
  setUser(user)
  try {
    await refreshState()
  } catch (err) {
    if (!(err instanceof ApiError && err.code === 'UNAUTHENTICATED')) console.error(err)
  }
  return getUser()
}

/**
 * Called once from main.jsx before the app renders: who is logged in, and their
 * data. Never throws. With a dead or slow server it gives up after `timeoutMs`
 * and the site continues as a guest. Resolves to { user, offline }.
 */
export async function initAuth({ timeoutMs = STARTUP_TIMEOUT_MS } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  serverReachable = true
  try {
    const me = await api('/api/auth/me', { signal: controller.signal, timeoutMs: 0 })
    const user = me?.user ?? null
    if (user) {
      setUser(user)
      try {
        await refreshState({ signal: controller.signal, timeoutMs: 0 })
      } catch (err) {
        // Logged in but the data did not load in time: keep the user, data stays empty.
        if (isNetworkError(err) || err?.name === 'AbortError') serverReachable = false
        else console.error(err)
      }
    } else {
      setUser(null)
    }
  } catch (err) {
    serverReachable = false
    setUser(null)
    if (!(isNetworkError(err) || err?.name === 'AbortError')) {
      // The server answered with an error: it is reachable, just unhappy.
      serverReachable = true
      console.error(err)
    }
  } finally {
    clearTimeout(timer)
  }
  return { user: getUser(), offline: !serverReachable }
}

// --- Writes -------------------------------------------------------------------------
export async function signUp({ name, email, password } = {}) {
  const cleanName = String(name ?? '').trim()
  const cleanEmail = normalizeEmail(email)
  checkName(cleanName)
  checkEmail(cleanEmail)
  checkPassword(password)
  const res = await api('/api/auth/register', { method: 'POST', body: { name: cleanName, email: cleanEmail, password } })
  serverReachable = true
  return startSession(res?.user)
}

export async function logIn({ email, password } = {}) {
  const cleanEmail = normalizeEmail(email)
  if (!cleanEmail || !password) throw new Error('Please enter your email and password.')
  const res = await api('/api/auth/login', { method: 'POST', body: { email: cleanEmail, password: String(password) } })
  serverReachable = true
  return startSession(res?.user)
}

/** Ends the session on the server, then locally. Rejects (and stays logged in) when offline. */
export async function logOut() {
  try {
    await api('/api/auth/logout', { method: 'POST' })
  } catch (err) {
    if (isNetworkError(err)) throw new ApiError({ code: 'NETWORK', message: 'Couldn’t log you out because Linkbery can’t be reached. Check your connection and try again.' })
    // Any other answer (e.g. already logged out) still ends the session here.
  }
  setUser(null)
}

function requireUser() {
  if (!getUser()) throw new Error('Please log in first.')
}

export async function updateProfile({ name, email, avatar } = {}) {
  requireUser()
  const body = {}
  if (name !== undefined) {
    const cleanName = String(name ?? '').trim()
    checkName(cleanName)
    body.name = cleanName
  }
  if (email !== undefined) {
    const cleanEmail = normalizeEmail(email)
    checkEmail(cleanEmail)
    body.email = cleanEmail
  }
  if (avatar !== undefined) {
    if (avatar !== null && typeof avatar !== 'string') throw new Error('Invalid profile picture.')
    body.avatar = avatar || null
  }
  const res = await api('/api/me', { method: 'PATCH', body })
  return setUser(res?.user ?? getUser())
}

export async function changePassword({ oldPassword, newPassword } = {}) {
  requireUser()
  if (!oldPassword) throw new Error('Please enter your current password.')
  checkPassword(newPassword, 'New password')
  await api('/api/me/password', { method: 'POST', body: { oldPassword: String(oldPassword), newPassword } })
}
