// Private course notes for the logged-in user (CONTRACT.md section 18), kept on
// the server (PUT/DELETE /api/me/notes/:courseId).
import { api, seg } from './api.js'
import { getCourseById } from './courses.js'
import { createUserStore, isObject, requireUser } from './userStore.js'

export const MAX_NOTE_LENGTH = 5000
const EMPTY = Object.freeze({})

const store = createUserStore({
  key: 'notes',
  empty: EMPTY,
  parse(raw) {
    if (!isObject(raw)) return EMPTY
    const out = {}
    for (const [courseId, entry] of Object.entries(raw)) {
      if (!getCourseById(courseId) || !isObject(entry) || typeof entry.text !== 'string' || !entry.text.trim()) continue
      out[courseId] = { text: entry.text, updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : null }
    }
    return Object.keys(out).length ? out : EMPTY
  },
})

export const getAllNotes = () => store.get()
export const getNote = (courseId) => store.get()[courseId] ?? null

/** Trimmed; "" deletes. Optimistic; rolls back and rejects on error. */
export async function setNote(courseId, text) {
  requireUser('Please log in to save notes')
  if (!getCourseById(courseId)) throw new Error('This course no longer exists.')
  const clean = String(text ?? '').trim()
  if (clean.length > MAX_NOTE_LENGTH) throw new Error(`Notes can be up to ${MAX_NOTE_LENGTH} characters.`)

  const current = store.get()
  if (clean ? current[courseId]?.text === clean : !(courseId in current)) return

  const url = `/api/me/notes/${seg(courseId)}`
  await store.writeEntry(
    courseId,
    clean ? { text: clean, updatedAt: new Date().toISOString() } : undefined,
    () => (clean ? api(url, { method: 'PUT', body: { text: clean } }) : api(url, { method: 'DELETE' })),
    (res) => res?.notes,
  )
}

export const subscribeNotes = (listener) => store.subscribe(listener)
