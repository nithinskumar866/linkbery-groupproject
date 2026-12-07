import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installMemoryStorage } from './test-utils.js'

const storage = installMemoryStorage()

/** Fresh copies of the modules, as after a page reload (storage is kept). */
async function reload() {
  vi.resetModules()
  return {
    auth: await import('./auth.js'),
    courses: await import('./courses.js'),
    watch: await import('./watch.js'),
    admin: await import('./admin.js'),
  }
}

let m
let paid
beforeEach(async () => {
  storage.clear()
  m = await reload()
  paid = m.courses.getAllCourses().find((c) => c.price === 'Paid')
})

describe('watchlist', () => {
  it('guests cannot watch', () => {
    expect(m.watch.getWatchedIds()).toEqual([])
    expect(m.watch.getNotifications()).toEqual([])
    expect(m.watch.getUnreadCount()).toBe(0)
    expect(m.watch.checkWatchedCourses()).toEqual([])
    expect(() => m.watch.toggleWatch(paid.id)).toThrow('Please log in to watch course prices')
  })

  it('toggles a price snapshot with a stable id list', async () => {
    const user = await m.auth.signUp({ name: 'A', email: 'a@x.io', password: 'secret1' })
    const listener = vi.fn()
    const unsub = m.watch.subscribeWatch(listener)
    expect(m.watch.toggleWatch(paid.id)).toBe(true)
    expect(listener).toHaveBeenCalled()
    const ids = m.watch.getWatchedIds()
    expect(ids).toEqual([paid.id])
    expect(m.watch.getWatchedIds()).toBe(ids)
    expect(m.watch.isWatched(paid.id)).toBe(true)
    expect(JSON.parse(storage.getItem(`linkbery.watch.${user.id}`))[paid.id]).toMatchObject({ price: 'Paid' })
    expect(m.watch.checkWatchedCourses()).toEqual([])
    expect(m.watch.toggleWatch(paid.id)).toBe(false)
    expect(m.watch.getWatchedIds()).toEqual([])
    unsub()
  })
})

describe('alerts', () => {
  it('reports a course that became free once, after a reload', async () => {
    await m.auth.signUp({ name: 'A', email: 'a@x.io', password: 'secret1' })
    m.watch.toggleWatch(paid.id)
    m.admin.saveCourse({ ...paid, price: 'Free' })

    m = await reload() // the check runs on module load
    const list = m.watch.getNotifications()
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ type: 'now-free', courseId: paid.id, courseTitle: paid.title, from: 'Paid', to: 'Free', read: false })
    expect(m.watch.getUnreadCount()).toBe(1)
    expect(m.watch.getNotifications()).toBe(list)

    m = await reload()
    expect(m.watch.getNotifications()).toHaveLength(1)
    expect(m.watch.checkWatchedCourses()).toEqual([])
  })

  it('reports other price changes and removed courses only once', async () => {
    await m.auth.signUp({ name: 'A', email: 'a@x.io', password: 'secret1' })
    m.watch.toggleWatch(paid.id)
    m.admin.saveCourse({ ...paid, price: null })
    m = await reload()
    expect(m.watch.getNotifications()[0]).toMatchObject({ type: 'price-change', from: 'Paid', to: null })

    m.admin.removeCourse(paid.id)
    m = await reload()
    expect(m.watch.getWatchedIds()).toEqual([])
    expect(m.watch.getNotifications()[0]).toMatchObject({ type: 'course-removed', courseId: paid.id, courseTitle: paid.title })
    expect(m.watch.getNotifications()).toHaveLength(2)
    m = await reload()
    expect(m.watch.getNotifications()).toHaveLength(2)
  })

  it('checks when a user logs in', async () => {
    await m.auth.signUp({ name: 'A', email: 'a@x.io', password: 'secret1' })
    m.watch.toggleWatch(paid.id)
    m.admin.saveCourse({ ...paid, price: 'Free to audit' })
    await m.auth.logOut()
    m = await reload()
    expect(m.watch.getNotifications()).toEqual([])
    const listener = vi.fn()
    m.watch.subscribeNotifications(listener)
    await m.auth.logIn({ email: 'a@x.io', password: 'secret1' })
    expect(m.watch.getNotifications()[0]).toMatchObject({ type: 'now-free', to: 'Free to audit' })
    expect(listener).toHaveBeenCalled()
  })

  it('marks read and clears', async () => {
    await m.auth.signUp({ name: 'A', email: 'a@x.io', password: 'secret1' })
    const [a, b] = m.courses.getAllCourses().filter((c) => c.price === 'Paid')
    m.watch.toggleWatch(a.id)
    m.watch.toggleWatch(b.id)
    m.admin.saveCourse({ ...a, price: 'Free' })
    m.admin.saveCourse({ ...b, price: 'Free' })
    m = await reload()
    const list = m.watch.getNotifications()
    expect(m.watch.getUnreadCount()).toBe(2)
    m.watch.markRead(list[0].id)
    expect(m.watch.getUnreadCount()).toBe(1)
    m.watch.markAllRead()
    expect(m.watch.getUnreadCount()).toBe(0)
    m.watch.clearNotifications()
    expect(m.watch.getNotifications()).toEqual([])
  })
})
