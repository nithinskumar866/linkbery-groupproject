// Test helpers: an in-memory localStorage and a small fake Linkbery API
// installed as the global fetch (Vitest).
import { vi } from 'vitest'

export function installMemoryStorage() {
  const map = new Map()
  const storage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
    clear: () => map.clear(),
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size
    },
  }
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true })
  return storage
}

/** A fetch Response-like object. */
export function jsonResponse(status, body) {
  const text = body === undefined || status === 204 ? '' : JSON.stringify(body)
  return { status, ok: status >= 200 && status < 300, text: async () => text, json: async () => JSON.parse(text) }
}

const error = (status, code, message, fields) => ({ status, body: { error: { code, message, ...(fields ? { fields } : {}) } } })

/**
 * A fake backend following backend/API.md, enough for the lib tests.
 * - server.down = true makes every request fail like a network error
 * - server.failNext(status, code, message) makes the next request fail with an API error
 * - server.hang = true makes requests stall until aborted
 * - server.hold() makes requests wait until server.release() (to see optimistic state)
 * - server.requests lists { method, path, body }
 */
export function installFakeServer({ knownCourse = () => true, knownPath = () => true } = {}) {
  const users = new Map() // email -> { user, password, data }
  let session = null // email
  let nextId = 1
  const reviews = []
  const overrides = { version: 1, courses: { upsert: {}, removed: [] }, paths: { upsert: {}, removed: [] } }

  const server = {
    down: false,
    requests: [],
    users,
    reviews,
    overrides,
    pendingFailure: null,
    held: null,
    failNext(status, code, message, fields) {
      this.pendingFailure = error(status, code, message, fields)
    },
    hold() {
      let release
      const gate = new Promise((r) => (release = r))
      this.held = { gate, release }
    },
    release() {
      this.held?.release()
      this.held = null
    },
    get session() {
      return session
    },
    expireSession() {
      session = null
    },
    /** Make an account directly (as if registered earlier). */
    addUser({ name = 'Test User', email, password = 'password1', role = 'student', data = {} }) {
      const user = { id: `u${nextId++}`, name, email, role, avatar: null, createdAt: '2026-01-15T10:00:00.000Z' }
      users.set(email, { user, password, data: emptyData(data) })
      return user
    },
  }

  function emptyData(data = {}) {
    return {
      saved: [],
      progress: {},
      notes: {},
      plans: {},
      watch: {},
      notifications: [],
      publicProfile: { username: null, enabled: false, headline: '', bio: '', show: { completed: true, inProgress: true, paths: true, skills: true, reviews: true } },
      ...data,
    }
  }

  const me = () => (session ? users.get(session) : null)
  const state = (acc) => ({ user: acc.user, ...structuredClone(acc.data) })

  function reviewDto(r, acc) {
    return {
      id: r.id,
      courseId: r.courseId,
      userId: r.userId,
      userName: r.userName,
      rating: r.rating,
      title: r.title,
      body: r.body,
      helpfulCount: r.helpful.length,
      helpfulByMe: Boolean(acc && r.helpful.includes(acc.user.id)),
      mine: Boolean(acc && r.userId === acc.user.id),
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }
  }
  function summary(courseId) {
    const list = reviews.filter((r) => r.courseId === courseId)
    const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
    for (const r of list) distribution[r.rating]++
    const average = list.length ? Math.round((list.reduce((s, r) => s + r.rating, 0) / list.length) * 10) / 10 : null
    return { count: list.length, average, distribution }
  }

  function route(method, path, body) {
    const url = new URL(path, 'http://x')
    const p = url.pathname
    const acc = me()
    let m

    if (p === '/api/auth/me' && method === 'GET') return { status: 200, body: { user: acc?.user ?? null } }
    if (p === '/api/auth/register' && method === 'POST') {
      if (!body?.password || body.password.length < 8) return error(400, 'VALIDATION', 'Password must be at least 8 characters.', { password: 'Too short' })
      if (users.has(body.email)) return error(409, 'CONFLICT', 'An account with this email already exists.')
      const role = body.email === 'admin@linkbery.dev' ? 'admin' : 'student'
      const user = server.addUser({ name: body.name, email: body.email, password: body.password, role })
      session = body.email
      return { status: 201, body: { user } }
    }
    if (p === '/api/auth/login' && method === 'POST') {
      const a = users.get(body?.email)
      if (!a || a.password !== body.password) return error(401, 'UNAUTHENTICATED', 'Invalid email or password')
      session = body.email
      return { status: 200, body: { user: a.user } }
    }
    if (p === '/api/auth/logout' && method === 'POST') {
      session = null
      return { status: 204 }
    }
    if (p === '/api/catalog/overrides') return { status: 200, body: structuredClone(overrides) }

    if ((m = p.match(/^\/api\/courses\/([^/]+)\/reviews$/)) && method === 'GET') {
      const courseId = decodeURIComponent(m[1])
      const list = reviews.filter((r) => r.courseId === courseId).map((r) => reviewDto(r, acc))
      return { status: 200, body: { reviews: list, summary: summary(courseId) } }
    }
    if ((m = p.match(/^\/api\/public-profiles\/([^/]+)$/))) {
      const name = decodeURIComponent(m[1])
      const owner = [...users.values()].find((a) => a.data.publicProfile.username === name && a.data.publicProfile.enabled)
      if (!owner) return error(404, 'NOT_FOUND', 'Profile not found')
      return { status: 200, body: { v: 1, name: owner.user.name, headline: owner.data.publicProfile.headline, bio: '', memberSince: '2026-01', completed: [], inProgress: [], paths: [], skills: [], reviews: [] } }
    }

    if (!acc) return error(401, 'UNAUTHENTICATED', 'Please log in.')
    const d = acc.data

    if (p === '/api/me/state') return { status: 200, body: state(acc) }
    if (p === '/api/me' && method === 'PATCH') {
      Object.assign(acc.user, body)
      return { status: 200, body: { user: acc.user } }
    }
    if (p === '/api/me/password' && method === 'POST') {
      if (body.oldPassword !== acc.password) return error(400, 'VALIDATION', 'Your current password is incorrect.')
      acc.password = body.newPassword
      return { status: 204 }
    }
    if ((m = p.match(/^\/api\/me\/saved\/(.+)$/))) {
      const id = decodeURIComponent(m[1])
      if (!knownCourse(id)) return error(404, 'NOT_FOUND', 'This course does not exist.')
      d.saved = d.saved.filter((x) => x !== id)
      if (method === 'PUT') d.saved.push(id)
      return { status: 200, body: { saved: [...d.saved] } }
    }
    for (const key of ['progress', 'notes', 'plans', 'watch']) {
      if ((m = p.match(new RegExp(`^/api/me/${key}/(.+)$`)))) {
        const id = decodeURIComponent(m[1])
        if (method === 'DELETE' || (key === 'notes' && body?.text === '')) delete d[key][id]
        else if (key === 'progress') d.progress[id] = { status: body.status, updatedAt: '2026-02-01T00:00:00.000Z' }
        else if (key === 'notes') d.notes[id] = { text: body.text, updatedAt: '2026-02-01T00:00:00.000Z' }
        else if (key === 'plans') d.plans[id] = { ...body, updatedAt: '2026-02-01T00:00:00.000Z' }
        else d.watch[id] = { price: 'Paid', watchedAt: '2026-02-01T00:00:00.000Z' }
        return { status: 200, body: { [key]: structuredClone(d[key]) } }
      }
    }
    if (p === '/api/me/notifications' && method === 'GET') return { status: 200, body: { notifications: structuredClone(d.notifications) } }
    if (p === '/api/me/notifications' && method === 'DELETE') {
      d.notifications = []
      return { status: 200, body: { notifications: [] } }
    }
    if (p === '/api/me/notifications/read-all') {
      d.notifications = d.notifications.map((n) => ({ ...n, read: true }))
      return { status: 200, body: { notifications: structuredClone(d.notifications) } }
    }
    if ((m = p.match(/^\/api\/me\/notifications\/([^/]+)\/read$/))) {
      d.notifications = d.notifications.map((n) => (n.id === m[1] ? { ...n, read: true } : n))
      return { status: 200, body: { notifications: structuredClone(d.notifications) } }
    }
    if (p === '/api/me/public-profile' && method === 'PUT') {
      if (body.username && [...users.values()].some((a) => a !== acc && a.data.publicProfile.username === body.username)) {
        return error(409, 'CONFLICT', 'That username is taken.', { username: 'That username is taken.' })
      }
      d.publicProfile = { ...d.publicProfile, ...body, show: { ...d.publicProfile.show, ...body.show } }
      return { status: 200, body: { publicProfile: structuredClone(d.publicProfile) } }
    }
    if (p === '/api/me/import' && method === 'POST') {
      const imported = { saved: 0, progress: 0, notes: 0, plans: 0, watch: 0 }
      for (const id of body.saved ?? []) {
        if (!knownCourse(id) || d.saved.includes(id)) continue
        d.saved.push(id)
        imported.saved++
      }
      for (const key of ['progress', 'notes', 'plans', 'watch']) {
        for (const [id, v] of Object.entries(body[key] ?? {})) {
          const known = key === 'plans' ? knownPath(id) : knownCourse(id)
          if (!known || id in d[key]) continue
          d[key][id] = v
          imported[key]++
        }
      }
      return { status: 200, body: { imported, state: state(acc) } }
    }
    if ((m = p.match(/^\/api\/courses\/([^/]+)\/reviews\/mine$/)) && method === 'PUT') {
      const courseId = decodeURIComponent(m[1])
      let r = reviews.find((x) => x.courseId === courseId && x.userId === acc.user.id)
      const now = new Date().toISOString()
      if (r) Object.assign(r, { rating: body.rating, title: body.title, body: body.body, updatedAt: now })
      else {
        r = { id: `r${nextId++}`, courseId, userId: acc.user.id, userName: acc.user.name, ...body, helpful: [], createdAt: now, updatedAt: now }
        reviews.push(r)
      }
      return { status: 200, body: { review: reviewDto(r, acc), summary: summary(courseId) } }
    }
    if ((m = p.match(/^\/api\/reviews\/([^/]+)$/)) && method === 'DELETE') {
      const i = reviews.findIndex((r) => r.id === m[1])
      if (i < 0) return error(404, 'NOT_FOUND', 'Review not found')
      const [r] = reviews.splice(i, 1)
      return { status: 200, body: { summary: summary(r.courseId) } }
    }
    if ((m = p.match(/^\/api\/reviews\/([^/]+)\/helpful$/))) {
      const r = reviews.find((x) => x.id === m[1])
      if (!r) return error(404, 'NOT_FOUND', 'Review not found')
      if (r.userId === acc.user.id) return error(400, 'VALIDATION', 'You can’t mark your own review as helpful.')
      r.helpful = r.helpful.includes(acc.user.id) ? r.helpful.filter((x) => x !== acc.user.id) : [...r.helpful, acc.user.id]
      return { status: 200, body: { helpfulCount: r.helpful.length, helpfulByMe: r.helpful.includes(acc.user.id) } }
    }
    if (p === '/api/me/reviews') return { status: 200, body: { reviews: reviews.filter((r) => r.userId === acc.user.id).map((r) => reviewDto(r, acc)) } }

    if (p.startsWith('/api/admin/')) {
      if (acc.user.role !== 'admin') return error(403, 'FORBIDDEN', 'Admins only.')
      overrides.version++
      return { status: 200, body: { version: overrides.version } }
    }
    return error(404, 'NOT_FOUND', `No route for ${method} ${p}`)
  }

  const fetchMock = vi.fn(async (path, init = {}) => {
    const method = init.method ?? 'GET'
    const body = init.body ? JSON.parse(init.body) : undefined
    server.requests.push({ method, path, body })
    if (server.held) await server.held.gate
    if (server.hang) {
      // Never answers; only an abort ends it (a server that accepted the connection and stalled).
      await new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))))
    }
    if (init.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    if (server.down) throw new TypeError('Failed to fetch')
    if (server.pendingFailure) {
      const f = server.pendingFailure
      server.pendingFailure = null
      return jsonResponse(f.status, f.body)
    }
    const res = route(method, path, body)
    return jsonResponse(res.status, res.body)
  })
  vi.stubGlobal('fetch', fetchMock)
  server.fetch = fetchMock
  return server
}
