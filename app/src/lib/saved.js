// Saved courses for the logged-in user (CONTRACT.md section 5), kept on the
// server (PUT/DELETE /api/me/saved/:courseId). Guests get an empty list.
import { api, seg } from './api.js'
import { getCourseById } from './courses.js'
import { createUserStore, requireUser } from './userStore.js'

const EMPTY = Object.freeze([])

const store = createUserStore({
  key: 'saved',
  empty: EMPTY,
  parse(raw) {
    // Ignore ids that are no longer in the course data.
    const ids = Array.isArray(raw) ? [...new Set(raw.filter((id) => typeof id === 'string' && getCourseById(id)))] : []
    return ids.length ? ids : EMPTY
  },
})

/** Stable array between changes. */
export const getSavedIds = () => store.get()
export const isSaved = (courseId) => getSavedIds().includes(courseId)

/** Optimistic toggle. Resolves to the new saved state; rolls back and rejects on error. */
export async function toggleSaved(courseId) {
  requireUser('Please log in to save courses')
  if (!getCourseById(courseId)) throw new Error('This course no longer exists.')
  const nowSaved = !isSaved(courseId)
  await store.writeMember(
    courseId,
    nowSaved,
    () => api(`/api/me/saved/${seg(courseId)}`, { method: nowSaved ? 'PUT' : 'DELETE' }),
    (res) => res?.saved,
  )
  return nowSaved
}

export const subscribeSaved = (listener) => store.subscribe(listener)
