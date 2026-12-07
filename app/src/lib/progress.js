// Progress tracking for the logged-in user (CONTRACT.md section 12), kept on
// the server (PUT/DELETE /api/me/progress/:courseId). Guests get an empty map.
import { api, seg } from './api.js'
import { getCourseById } from './courses.js'
import { createUserStore, isObject, requireUser } from './userStore.js'

export const STATUSES = Object.freeze(['planning', 'in-progress', 'completed'])
const EMPTY = Object.freeze({})

const store = createUserStore({
  key: 'progress',
  empty: EMPTY,
  parse(raw) {
    if (!isObject(raw)) return EMPTY
    const out = {}
    for (const [courseId, entry] of Object.entries(raw)) {
      // Ignore unknown courses and malformed or unknown statuses.
      if (!getCourseById(courseId) || !isObject(entry) || !STATUSES.includes(entry.status)) continue
      out[courseId] = { status: entry.status, updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : null }
    }
    return Object.keys(out).length ? out : EMPTY
  },
})

/** Stable object between changes. */
export const getProgress = () => store.get()
export const getStatus = (courseId) => getProgress()[courseId]?.status ?? null

/** status null removes it. Optimistic; rolls back and rejects on error. */
export async function setStatus(courseId, status) {
  requireUser('Please log in to track your progress')
  if (status !== null && status !== undefined && !STATUSES.includes(status)) {
    throw new Error(`Unknown status "${status}". Use one of: ${STATUSES.join(', ')}.`)
  }
  if (!getCourseById(courseId)) throw new Error('This course no longer exists.')
  const current = getProgress()
  if (status ? current[courseId]?.status === status : !(courseId in current)) return

  const url = `/api/me/progress/${seg(courseId)}`
  await store.writeEntry(
    courseId,
    status ? { status, updatedAt: new Date().toISOString() } : undefined,
    () => (status ? api(url, { method: 'PUT', body: { status } }) : api(url, { method: 'DELETE' })),
    (res) => res?.progress,
  )
}

export const subscribeProgress = (listener) => store.subscribe(listener)
