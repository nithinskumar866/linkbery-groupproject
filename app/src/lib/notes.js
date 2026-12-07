// Private course notes per logged-in user (CONTRACT.md section 18).
// Key: linkbery.notes.<userId> = { [courseId]: { text, updatedAt } }.
import { getCurrentUser } from './auth.js'
import { getCourseById } from './courses.js'
import { createUserStore, isObject } from './userStore.js'

export const MAX_NOTE_LENGTH = 5000
const EMPTY = Object.freeze({})

const store = createUserStore({
  prefix: 'linkbery.notes.',
  empty: EMPTY,
  failMessage: 'Could not save your note in this browser.',
  parse(data) {
    if (!isObject(data)) return EMPTY
    const out = {}
    for (const [courseId, entry] of Object.entries(data)) {
      if (!getCourseById(courseId) || !isObject(entry) || typeof entry.text !== 'string' || !entry.text.trim()) continue
      out[courseId] = { text: entry.text, updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : null }
    }
    return Object.keys(out).length ? out : EMPTY
  },
})

export const getAllNotes = () => store.get()
export const getNote = (courseId) => store.get()[courseId] ?? null

export function setNote(courseId, text) {
  const user = getCurrentUser()
  if (!user) throw new Error('Please log in to save notes')
  if (!getCourseById(courseId)) throw new Error('This course no longer exists.')
  const clean = String(text ?? '').trim()
  if (clean.length > MAX_NOTE_LENGTH) throw new Error(`Notes can be up to ${MAX_NOTE_LENGTH} characters.`)

  const current = store.get()
  if (!clean) {
    if (!(courseId in current)) return
    const next = { ...current }
    delete next[courseId]
    store.write(user.id, next)
    return
  }
  if (current[courseId]?.text === clean) return
  store.write(user.id, { ...current, [courseId]: { text: clean, updatedAt: new Date().toISOString() } })
}

export const subscribeNotes = (listener) => store.subscribe(listener)
