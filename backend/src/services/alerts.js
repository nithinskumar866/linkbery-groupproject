// Price alerts for watched courses: a server port of app/src/lib/watch.js
// (checkWatchedCourses). Run after every catalogue change and once at start.
import { MAX_NOTIFICATIONS, User } from '../models/User.js'

const FREE = ['Free', 'Free to audit']
export const priceOrNull = (p) => (typeof p === 'string' && p ? p : null)

/**
 * Compare one user's watch snapshots with the catalogue. Pure: returns
 * { set: { [courseId]: snapshot }, created: Notification[] } for the changes.
 */
export function diffWatch(watchEntries, notifications, getCourse, now = new Date().toISOString()) {
  const set = {}
  const created = []
  for (const [courseId, snap] of watchEntries) {
    const course = getCourse(courseId)
    let change = null
    if (!course) {
      if (snap.removed) continue
      change = { type: 'course-removed', from: snap.price ?? null, to: null, title: snap.title ?? courseId }
      set[courseId] = { ...snap, removed: true }
    } else {
      const price = priceOrNull(course.price)
      if (snap.removed) {
        // The course is back (restored on the admin page): watch it again quietly.
        set[courseId] = { ...snap, removed: false, price, title: course.title }
      } else if (price !== (snap.price ?? null)) {
        const type = FREE.includes(price) && !FREE.includes(snap.price) ? 'now-free' : 'price-change'
        change = { type, from: snap.price ?? null, to: price, title: course.title }
        set[courseId] = { ...snap, price, title: course.title }
      } else if (snap.title !== course.title) {
        set[courseId] = { ...snap, title: course.title }
      } else continue
    }
    if (!change) continue
    const duplicate = notifications.some(
      (n) => !n.read && n.courseId === courseId && n.type === change.type && (n.from ?? null) === change.from && (n.to ?? null) === change.to,
    )
    if (duplicate) continue
    created.push({ type: change.type, courseId, courseTitle: change.title, from: change.from, to: change.to, createdAt: now, read: false })
  }
  return { set, created }
}

const plainSnap = (s) => ({ price: s?.price ?? null, title: s?.title ?? null, removed: s?.removed === true, watchedAt: s?.watchedAt ?? null })

/** Check one user document (lean or hydrated) and write the changes. Returns the number of notifications created. */
export async function checkUserWatch(user, catalog) {
  const watch = user.watch instanceof Map ? [...user.watch.entries()] : Object.entries(user.watch ?? {})
  if (!watch.length) return 0
  const entries = watch.map(([id, s]) => [id, plainSnap(s)])
  const { set, created } = diffWatch(entries, user.notifications ?? [], catalog.getCourse)
  const ids = Object.keys(set)
  if (!ids.length && !created.length) return 0
  const update = {}
  if (ids.length) update.$set = Object.fromEntries(ids.map((id) => [`watch.${id}`, set[id]]))
  if (created.length) update.$push = { notifications: { $each: created, $position: 0, $slice: MAX_NOTIFICATIONS } }
  // Only touch snapshots that are still being watched (the user may have unwatched meanwhile).
  const filter = { _id: user._id }
  for (const id of ids) filter[`watch.${id}`] = { $exists: true }
  const res = await User.updateOne(filter, update)
  return res.modifiedCount ? created.length : 0
}

/**
 * Run the alert check for every user watching one of `courseIds`, or for every
 * user with a watchlist when courseIds is null. Returns notifications created.
 */
export async function runAlertCheck(catalog, courseIds = null) {
  let filter
  if (courseIds) {
    const ids = [...new Set(courseIds)].filter((id) => typeof id === 'string' && id)
    if (!ids.length) return 0
    filter = { $or: ids.map((id) => ({ [`watch.${id}`]: { $exists: true } })) }
  } else {
    filter = { watch: { $exists: true, $nin: [null, {}] } }
  }
  let total = 0
  const cursor = User.find(filter, { watch: 1, notifications: 1 }).lean().cursor()
  for await (const user of cursor) total += await checkUserWatch(user, catalog)
  return total
}

/** Course ids whose merged record differs between two catalogue states (added, edited or removed). */
export function changedCourseIds(before, after) {
  const ids = new Set()
  for (const [id, c] of before.courseById) {
    const next = after.courseById.get(id)
    if (!next || next.price !== c.price || next.title !== c.title) ids.add(id)
  }
  for (const id of after.courseById.keys()) if (!before.courseById.has(id)) ids.add(id)
  return [...ids]
}
