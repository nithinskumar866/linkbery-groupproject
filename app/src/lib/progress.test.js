import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeServer } from './test-utils.js'

const auth = await import('./auth.js')
const session = await import('./session.js')
const progress = await import('./progress.js')
const { getAllCourses } = await import('./courses.js')

const [c1, c2] = getAllCourses().map((c) => c.id)
let server

beforeEach(() => {
  session.resetSession()
  server = installFakeServer()
})
afterEach(() => vi.unstubAllGlobals())

describe('progress tracking', () => {
  it('guests get an empty map and cannot set a status', async () => {
    expect(progress.STATUSES).toEqual(['planning', 'in-progress', 'completed'])
    expect(progress.getProgress()).toEqual({})
    expect(progress.getStatus(c1)).toBeNull()
    await expect(progress.setStatus(c1, 'planning')).rejects.toThrow('Please log in to track your progress')
  })

  it('sets, changes and removes a status on the server', async () => {
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    await progress.setStatus(c1, 'planning')
    expect(progress.getStatus(c1)).toBe('planning')
    await progress.setStatus(c1, 'completed')
    expect(progress.getProgress()[c1]).toMatchObject({ status: 'completed' })
    expect(typeof progress.getProgress()[c1].updatedAt).toBe('string')
    await expect(progress.setStatus(c1, 'done')).rejects.toThrow(/Unknown status/)
    await progress.setStatus(c1, null)
    expect(progress.getStatus(c1)).toBeNull()

    const calls = server.requests.filter((r) => r.path.startsWith('/api/me/progress/'))
    expect(calls.map((r) => [r.method, r.body])).toEqual([
      ['PUT', { status: 'planning' }],
      ['PUT', { status: 'completed' }],
      ['DELETE', {}],
    ])
    // No request when nothing changes.
    await progress.setStatus(c1, null)
    expect(server.requests.filter((r) => r.path.startsWith('/api/me/progress/'))).toHaveLength(3)
  })

  it('keeps a stable snapshot and rolls back only the failed course', async () => {
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    await progress.setStatus(c1, 'in-progress')
    const snap = progress.getProgress()
    expect(progress.getProgress()).toBe(snap)

    server.hold()
    const failing = progress.setStatus(c2, 'completed')
    expect(progress.getStatus(c2)).toBe('completed') // optimistic
    server.failNext(400, 'VALIDATION', 'That status is not allowed.')
    server.release()
    await expect(failing).rejects.toThrow('That status is not allowed.')
    expect(progress.getStatus(c2)).toBeNull()
    expect(progress.getStatus(c1)).toBe('in-progress')
  })

  it('the newer of two overlapping writes to one course wins', async () => {
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    server.hold()
    const first = progress.setStatus(c1, 'planning')
    const second = progress.setStatus(c1, 'completed')
    server.failNext(500, 'INTERNAL', 'Boom')
    server.release()
    await expect(first).rejects.toThrow('Boom')
    await second
    expect(progress.getStatus(c1)).toBe('completed')
  })
})
