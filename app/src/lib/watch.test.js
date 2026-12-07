import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeServer } from './test-utils.js'

const auth = await import('./auth.js')
const session = await import('./session.js')
const watch = await import('./watch.js')
const { getAllCourses } = await import('./courses.js')

const [c1, c2] = getAllCourses()
let server

const NOTES = [
  { id: 'n2', type: 'now-free', courseId: c1.id, courseTitle: c1.title, from: 'Paid', to: 'Free', createdAt: '2026-02-02T00:00:00.000Z', read: false },
  { id: 'n1', type: 'price-change', courseId: c2.id, courseTitle: c2.title, from: 'Paid', to: 'Free to audit', createdAt: '2026-02-01T00:00:00.000Z', read: false },
  { id: 'n0', type: 'bogus', courseId: c2.id, read: false },
]

beforeEach(() => {
  session.resetSession()
  server = installFakeServer()
})
afterEach(() => vi.unstubAllGlobals())

describe('watchlist', () => {
  it('guests cannot watch', async () => {
    expect(watch.getWatchedIds()).toEqual([])
    expect(watch.getNotifications()).toEqual([])
    expect(watch.getUnreadCount()).toBe(0)
    await expect(watch.toggleWatch(c1.id)).rejects.toThrow('Please log in to watch course prices')
    await expect(watch.markAllRead()).rejects.toThrow(/log in/)
  })

  it('toggles a watch on the server with a stable id list', async () => {
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    const empty = watch.getWatchedIds()
    server.hold()
    const pending = watch.toggleWatch(c1.id)
    expect(watch.isWatched(c1.id)).toBe(true) // optimistic, with the current price as the snapshot
    server.release()
    await expect(pending).resolves.toBe(true)
    const ids = watch.getWatchedIds()
    expect(ids).toEqual([c1.id])
    expect(ids).not.toBe(empty)
    expect(watch.getWatchedIds()).toBe(ids)
    expect(server.requests.at(-1)).toMatchObject({ method: 'PUT', path: `/api/me/watch/${c1.id}` })

    server.failNext(500, 'INTERNAL', 'Boom')
    await expect(watch.toggleWatch(c1.id)).rejects.toThrow('Boom')
    expect(watch.isWatched(c1.id)).toBe(true) // rolled back
    await expect(watch.toggleWatch(c1.id)).resolves.toBe(false)
    expect(watch.getWatchedIds()).toEqual([])
  })
})

describe('notifications', () => {
  beforeEach(async () => {
    server.addUser({ email: 'a@x.io', data: { notifications: structuredClone(NOTES) } })
    await auth.logIn({ email: 'a@x.io', password: 'password1' })
  })

  it('come from /api/me/state, cleaned, with an unread count', () => {
    const list = watch.getNotifications()
    expect(list.map((n) => n.id)).toEqual(['n2', 'n1'])
    expect(watch.getNotifications()).toBe(list)
    expect(watch.getUnreadCount()).toBe(2)
  })

  it('mark read, mark all read and clear, rolling back on errors', async () => {
    await watch.markRead('n2')
    expect(watch.getUnreadCount()).toBe(1)
    expect(server.requests.at(-1)).toMatchObject({ method: 'POST', path: '/api/me/notifications/n2/read' })

    server.down = true
    const pending = watch.markAllRead()
    expect(watch.getUnreadCount()).toBe(0)
    await expect(pending).rejects.toThrow(/Can’t reach Linkbery/)
    expect(watch.getUnreadCount()).toBe(1)
    server.down = false

    await watch.markAllRead()
    expect(watch.getUnreadCount()).toBe(0)
    await watch.clearNotifications()
    expect(watch.getNotifications()).toEqual([])
    expect(server.requests.at(-1)).toMatchObject({ method: 'DELETE', path: '/api/me/notifications' })
  })

  it('refreshNotifications picks up alerts created on the server', async () => {
    const acc = server.users.get('a@x.io')
    acc.data.notifications = [{ ...NOTES[0], id: 'n3', read: false }, ...acc.data.notifications]
    await watch.refreshNotifications()
    expect(watch.getNotifications()[0].id).toBe('n3')
    expect(watch.getUnreadCount()).toBe(3)
  })
})
