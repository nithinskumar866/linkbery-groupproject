// Plain JSON views of a user's data, as returned by GET /api/me/state and the
// /api/me/* write routes. Entries for courses or paths that no longer exist are
// left out (the data is kept in case the course is restored).
import { toUserDTO } from '../models/User.js'
import { toPublicProfileDTO } from './publicProfile.js'

const entries = (m) => (m instanceof Map ? [...m.entries()] : Object.entries(m ?? {}))

export const savedOf = (user, catalog) => [...new Set(user.saved ?? [])].filter((id) => catalog.getCourse(id))

export function progressOf(user, catalog) {
  const out = {}
  for (const [id, e] of entries(user.progress)) if (catalog.getCourse(id)) out[id] = { status: e.status, updatedAt: e.updatedAt ?? null }
  return out
}

export function notesOf(user, catalog) {
  const out = {}
  for (const [id, e] of entries(user.notes)) if (catalog.getCourse(id)) out[id] = { text: e.text, updatedAt: e.updatedAt ?? null }
  return out
}

export function plansOf(user, catalog) {
  const out = {}
  for (const [id, p] of entries(user.plans)) {
    if (!catalog.getPath(id)) continue
    const hoursOverride = {}
    for (const [courseId, h] of entries(p.hoursOverride)) if (catalog.getCourse(courseId)) hoursOverride[courseId] = h
    out[id] = {
      hoursPerWeek: p.hoursPerWeek,
      startDate: p.startDate,
      includeOptional: p.includeOptional === true,
      hoursOverride,
      updatedAt: p.updatedAt ?? null,
    }
  }
  return out
}

/** { courseId: { price, watchedAt } } for watched courses that still exist. */
export function watchOf(user, catalog) {
  const out = {}
  for (const [id, s] of entries(user.watch)) {
    if (s.removed || !catalog.getCourse(id)) continue
    out[id] = { price: s.price ?? null, watchedAt: s.watchedAt ?? null }
  }
  return out
}

export const toNotificationDTO = (n) => ({
  id: String(n._id),
  type: n.type,
  courseId: n.courseId,
  courseTitle: n.courseTitle || n.courseId,
  from: n.from ?? null,
  to: n.to ?? null,
  createdAt: n.createdAt,
  read: n.read === true,
})

export const notificationsOf = (user) => (user.notifications ?? []).map(toNotificationDTO)

export function stateOf(user, catalog) {
  return {
    user: toUserDTO(user),
    saved: savedOf(user, catalog),
    progress: progressOf(user, catalog),
    notes: notesOf(user, catalog),
    plans: plansOf(user, catalog),
    watch: watchOf(user, catalog),
    notifications: notificationsOf(user),
    publicProfile: toPublicProfileDTO(user.publicProfile),
  }
}
