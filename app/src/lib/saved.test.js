import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeServer } from './test-utils.js'

const auth = await import('./auth.js')
const session = await import('./session.js')
const saved = await import('./saved.js')
const { getAllCourses } = await import('./courses.js')

const [c1, c2] = getAllCourses()
let server

beforeEach(() => {
  session.resetSession()
  server = installFakeServer()
})
afterEach(() => vi.unstubAllGlobals())

describe('saved courses', () => {
  it('guests get an empty list and cannot save', async () => {
    expect(saved.getSavedIds()).toEqual([])
    expect(saved.isSaved(c1.id)).toBe(false)
    await expect(saved.toggleSaved(c1.id)).rejects.toThrow('Please log in to save courses')
    expect(server.requests).toHaveLength(0)
  })

  it('toggles on the server and keeps lists separate per account', async () => {
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    await expect(saved.toggleSaved(c1.id)).resolves.toBe(true)
    await expect(saved.toggleSaved(c2.id)).resolves.toBe(true)
    expect(saved.getSavedIds()).toEqual([c1.id, c2.id])
    await expect(saved.toggleSaved(c1.id)).resolves.toBe(false)
    expect(saved.getSavedIds()).toEqual([c2.id])
    expect(server.requests.filter((r) => r.path.startsWith('/api/me/saved/')).map((r) => r.method)).toEqual(['PUT', 'PUT', 'DELETE'])

    await auth.logOut()
    await auth.signUp({ name: 'B', email: 'b@x.io', password: 'password1' })
    expect(saved.getSavedIds()).toEqual([])
    await saved.toggleSaved(c1.id)
    await auth.logOut()
    await auth.logIn({ email: 'a@x.io', password: 'password1' })
    expect(saved.getSavedIds()).toEqual([c2.id])
  })

  it('updates at once (optimistic), before the server answers', async () => {
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    server.hold()
    const pending = saved.toggleSaved(c1.id)
    expect(saved.isSaved(c1.id)).toBe(true)
    server.release()
    await expect(pending).resolves.toBe(true)
    expect(saved.isSaved(c1.id)).toBe(true)
  })

  it('rolls back and rejects with the friendly message on an error', async () => {
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    await saved.toggleSaved(c2.id)
    const before = saved.getSavedIds()
    const listener = vi.fn()
    const unsub = saved.subscribeSaved(listener)

    server.failNext(500, 'INTERNAL', 'Something went wrong on our side. Please try again.')
    await expect(saved.toggleSaved(c1.id)).rejects.toThrow('Something went wrong on our side. Please try again.')
    expect(saved.getSavedIds()).toEqual([c2.id])
    expect(listener).toHaveBeenCalledTimes(2) // optimistic change, then the rollback

    server.down = true
    await expect(saved.toggleSaved(c2.id)).rejects.toThrow(/Can’t reach Linkbery/)
    expect(saved.getSavedIds()).toEqual(before)
    unsub()
  })

  it('returns a stable array reference and notifies on change and on account switch', async () => {
    const listener = vi.fn()
    const unsub = saved.subscribeSaved(listener)
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    expect(listener).toHaveBeenCalled() // account changed

    const before = saved.getSavedIds()
    expect(saved.getSavedIds()).toBe(before)
    await saved.toggleSaved(c1.id)
    const after = saved.getSavedIds()
    expect(after).not.toBe(before)
    expect(saved.getSavedIds()).toBe(after)
    expect(listener).toHaveBeenLastCalledWith([c1.id])

    await auth.logOut()
    expect(listener).toHaveBeenLastCalledWith([])
    unsub()
  })

  it('ignores ids that no longer exist in the data', async () => {
    server.addUser({ email: 'a@x.io', data: { saved: ['removed-course', c1.id, c1.id] } })
    await auth.logIn({ email: 'a@x.io', password: 'password1' })
    expect(saved.getSavedIds()).toEqual([c1.id])
    await expect(saved.toggleSaved('removed-course')).rejects.toThrow('This course no longer exists.')
  })
})
