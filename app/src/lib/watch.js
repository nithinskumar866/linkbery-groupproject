// Watchlist and price alerts (CONTRACT.md section 19), per logged-in user.
//   linkbery.watch.<userId>         = { [courseId]: { price, watchedAt, title, removed? } }
//   linkbery.notifications.<userId> = Notification[] (newest first, max 50)
// The snapshot also keeps the course title (for "course removed" alerts) and a
// `removed` flag so a removed course is reported only once.
import { getCurrentUser, subscribeAuth } from './auth.js'
import { getCourseById } from './courses.js'
import { createUserStore, isObject, newId } from './userStore.js'

export const MAX_NOTIFICATIONS = 50
export const NOTIFICATION_TYPES = Object.freeze(['now-free', 'price-change', 'course-removed'])
const FREE = ['Free', 'Free to audit']
const EMPTY_MAP = Object.freeze({})
const EMPTY_LIST = Object.freeze([])

const priceOrNull = (p) => (typeof p === 'string' && p ? p : null)

// --- Watch snapshots ---------------------------------------------------------------
const watchStore = createUserStore({
  prefix: 'linkbery.watch.',
  empty: EMPTY_MAP,
  failMessage: 'Could not update your watchlist in this browser.',
  parse(data) {
    if (!isObject(data)) return EMPTY_MAP
    const out = {}
    for (const [courseId, e] of Object.entries(data)) {
      if (!isObject(e)) continue
      out[courseId] = {
        price: priceOrNull(e.price),
        watchedAt: typeof e.watchedAt === 'string' ? e.watchedAt : null,
        title: typeof e.title === 'string' ? e.title : null,
        ...(e.removed === true ? { removed: true } : {}),
      }
    }
    return Object.keys(out).length ? out : EMPTY_MAP
  },
})

let idsFrom
let idsSnap = EMPTY_LIST

/** Ids of watched courses that still exist (stable array between changes). */
export function getWatchedIds() {
  const map = watchStore.get()
  if (map === idsFrom) return idsSnap
  const ids = Object.keys(map).filter((id) => getCourseById(id))
  idsFrom = map
  idsSnap = ids.length ? ids : EMPTY_LIST
  return idsSnap
}

export const isWatched = (courseId) => getWatchedIds().includes(courseId)

export function toggleWatch(courseId) {
  const user = getCurrentUser()
  if (!user) throw new Error('Please log in to watch course prices')
  const course = getCourseById(courseId)
  if (!course) throw new Error('This course no longer exists.')
  const current = watchStore.get()
  const next = { ...current }
  const nowWatched = !(courseId in current) || current[courseId].removed === true
  if (nowWatched) next[courseId] = { price: priceOrNull(course.price), watchedAt: new Date().toISOString(), title: course.title }
  else delete next[courseId]
  watchStore.write(user.id, next)
  return nowWatched
}

export const subscribeWatch = (listener) => watchStore.subscribe(listener)

// --- Notifications -----------------------------------------------------------------
const noteStore = createUserStore({
  prefix: 'linkbery.notifications.',
  empty: EMPTY_LIST,
  failMessage: 'Could not save your notifications in this browser.',
  parse(data) {
    if (!Array.isArray(data)) return EMPTY_LIST
    const list = data
      .filter((n) => isObject(n) && typeof n.id === 'string' && NOTIFICATION_TYPES.includes(n.type) && typeof n.courseId === 'string')
      .map((n) => ({
        id: n.id,
        type: n.type,
        courseId: n.courseId,
        courseTitle: typeof n.courseTitle === 'string' ? n.courseTitle : n.courseId,
        from: priceOrNull(n.from),
        to: priceOrNull(n.to),
        createdAt: typeof n.createdAt === 'string' ? n.createdAt : '',
        read: n.read === true,
      }))
      .slice(0, MAX_NOTIFICATIONS)
    return list.length ? list : EMPTY_LIST
  },
})

export const getNotifications = () => noteStore.get()

let unreadFrom
let unreadCount = 0
export function getUnreadCount() {
  const list = noteStore.get()
  if (list !== unreadFrom) {
    unreadFrom = list
    unreadCount = list.filter((n) => !n.read).length
  }
  return unreadCount
}

function writeNotifications(userId, list) {
  noteStore.write(userId, list.slice(0, MAX_NOTIFICATIONS))
}

export function markRead(id) {
  const user = getCurrentUser()
  if (!user) return
  const list = noteStore.get()
  if (!list.some((n) => n.id === id && !n.read)) return
  writeNotifications(user.id, list.map((n) => (n.id === id ? { ...n, read: true } : n)))
}

export function markAllRead() {
  const user = getCurrentUser()
  if (!user) return
  const list = noteStore.get()
  if (!list.some((n) => !n.read)) return
  writeNotifications(user.id, list.map((n) => (n.read ? n : { ...n, read: true })))
}

export function clearNotifications() {
  const user = getCurrentUser()
  if (!user || !noteStore.get().length) return
  writeNotifications(user.id, [])
}

export const subscribeNotifications = (listener) => noteStore.subscribe(listener)

// --- Change detection --------------------------------------------------------------
/**
 * Compare the watch snapshots with the current course data, add a notification
 * per change, update the snapshots and return the new notifications.
 */
export function checkWatchedCourses() {
  const user = getCurrentUser()
  if (!user) return []
  const snapshots = watchStore.get()
  const existing = noteStore.get()
  const now = new Date().toISOString()
  const created = []
  const nextSnapshots = { ...snapshots }
  let snapshotsChanged = false

  for (const [courseId, snap] of Object.entries(snapshots)) {
    const course = getCourseById(courseId)
    let change = null
    if (!course) {
      if (snap.removed) continue
      change = { type: 'course-removed', from: snap.price, to: null, title: snap.title ?? courseId }
      nextSnapshots[courseId] = { ...snap, removed: true }
    } else {
      const price = priceOrNull(course.price)
      if (snap.removed) {
        // The course is back (e.g. restored on the admin page): watch it again quietly.
        const { removed: _removed, ...rest } = snap
        nextSnapshots[courseId] = { ...rest, price, title: course.title }
      } else if (price !== snap.price) {
        const type = FREE.includes(price) && !FREE.includes(snap.price) ? 'now-free' : 'price-change'
        change = { type, from: snap.price, to: price, title: course.title }
        nextSnapshots[courseId] = { ...snap, price, title: course.title }
      } else if (snap.title !== course.title) {
        nextSnapshots[courseId] = { ...snap, title: course.title }
      } else continue
    }
    snapshotsChanged = true
    if (!change) continue
    // Another tab may have reported the same change already.
    const duplicate = existing.some((n) => !n.read && n.courseId === courseId && n.type === change.type && n.from === change.from && n.to === change.to)
    if (duplicate) continue
    created.push({ id: newId('note'), type: change.type, courseId, courseTitle: change.title, from: change.from, to: change.to, createdAt: now, read: false })
  }

  try {
    if (snapshotsChanged) watchStore.write(user.id, nextSnapshots)
    if (created.length) writeNotifications(user.id, [...created, ...existing])
  } catch (err) {
    console.error(err)
    return []
  }
  return created
}

function safeCheck() {
  try {
    checkWatchedCourses()
  } catch (err) {
    console.error(err)
  }
}

// Run on load (course data may have changed since the last visit) and on login.
safeCheck()
let lastUserId = getCurrentUser()?.id ?? null
subscribeAuth((user) => {
  const id = user?.id ?? null
  if (id === lastUserId) return
  lastUserId = id
  if (id) safeCheck()
})
