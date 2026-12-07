// Watchlist and price alerts (CONTRACT.md section 19), kept on the server.
//   watch:         { [courseId]: { price, watchedAt } }   (PUT/DELETE /api/me/watch/:courseId)
//   notifications: Notification[] newest first, max 50   (/api/me/notifications)
// The server compares the price snapshots with the catalogue after every admin
// change and creates the alerts, so there is no change detection in the browser.
import { api, seg } from './api.js'
import { getCourseById } from './courses.js'
import { createUserStore, isObject, requireUser } from './userStore.js'

export const MAX_NOTIFICATIONS = 50
export const NOTIFICATION_TYPES = Object.freeze(['now-free', 'price-change', 'course-removed'])
const EMPTY_MAP = Object.freeze({})
const EMPTY_LIST = Object.freeze([])

const priceOrNull = (p) => (typeof p === 'string' && p ? p : null)

// --- Watch snapshots ---------------------------------------------------------------
const watchStore = createUserStore({
  key: 'watch',
  empty: EMPTY_MAP,
  parse(raw) {
    if (!isObject(raw)) return EMPTY_MAP
    const out = {}
    for (const [courseId, e] of Object.entries(raw)) {
      if (!isObject(e)) continue
      out[courseId] = { price: priceOrNull(e.price), watchedAt: typeof e.watchedAt === 'string' ? e.watchedAt : null }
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

/** Optimistic. Resolves to the new watched state; rolls back and rejects on error. */
export async function toggleWatch(courseId) {
  requireUser('Please log in to watch course prices')
  const course = getCourseById(courseId)
  if (!course) throw new Error('This course no longer exists.')
  const nowWatched = !isWatched(courseId)
  await watchStore.writeEntry(
    courseId,
    nowWatched ? { price: priceOrNull(course.price), watchedAt: new Date().toISOString() } : undefined,
    () => api(`/api/me/watch/${seg(courseId)}`, { method: nowWatched ? 'PUT' : 'DELETE' }),
    (res) => res?.watch,
  )
  return nowWatched
}

export const subscribeWatch = (listener) => watchStore.subscribe(listener)

// --- Notifications -----------------------------------------------------------------
const noteStore = createUserStore({
  key: 'notifications',
  empty: EMPTY_LIST,
  parse(raw) {
    if (!Array.isArray(raw)) return EMPTY_LIST
    const list = raw
      .filter((n) => isObject(n) && typeof (n.id ?? n._id) === 'string' && NOTIFICATION_TYPES.includes(n.type) && typeof n.courseId === 'string')
      .map((n) => ({
        id: n.id ?? n._id,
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

const pickList = (res) => (Array.isArray(res?.notifications) ? res.notifications : undefined)

export async function markRead(id) {
  requireUser('Please log in to manage your notifications')
  const list = getNotifications()
  if (!list.some((n) => n.id === id && !n.read)) return
  await noteStore.writeAll(
    list.map((n) => (n.id === id ? { ...n, read: true } : n)),
    () => api(`/api/me/notifications/${seg(id)}/read`, { method: 'POST' }),
    pickList,
  )
}

export async function markAllRead() {
  requireUser('Please log in to manage your notifications')
  const list = getNotifications()
  if (!list.some((n) => !n.read)) return
  await noteStore.writeAll(
    list.map((n) => (n.read ? n : { ...n, read: true })),
    () => api('/api/me/notifications/read-all', { method: 'POST' }),
    pickList,
  )
}

export async function clearNotifications() {
  requireUser('Please log in to manage your notifications')
  if (!getNotifications().length) return
  await noteStore.writeAll([], () => api('/api/me/notifications', { method: 'DELETE' }), pickList)
}

/** Fetch the latest alerts (e.g. when the bell opens). Rejects on error. */
export async function refreshNotifications() {
  requireUser('Please log in to see your notifications')
  const res = await api('/api/me/notifications')
  const list = pickList(res)
  if (list) noteStore.replace(list)
  return getNotifications()
}

export const subscribeNotifications = (listener) => noteStore.subscribe(listener)
