import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeServer } from './test-utils.js'

const auth = await import('./auth.js')
const session = await import('./session.js')
const notes = await import('./notes.js')
const { getAllCourses } = await import('./courses.js')

const [c1, c2] = getAllCourses().map((c) => c.id)
let server

beforeEach(() => {
  session.resetSession()
  server = installFakeServer()
})
afterEach(() => vi.unstubAllGlobals())

describe('notes', () => {
  it('guests get nothing and cannot write', async () => {
    expect(notes.getAllNotes()).toEqual({})
    expect(notes.getNote(c1)).toBeNull()
    await expect(notes.setNote(c1, 'hello')).rejects.toThrow('Please log in to save notes')
  })

  it('saves trimmed text, deletes on empty and caps the length', async () => {
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    await notes.setNote(c1, '  Week 1: https://example.com  ')
    expect(notes.getNote(c1)).toMatchObject({ text: 'Week 1: https://example.com' })
    expect(typeof notes.getNote(c1).updatedAt).toBe('string')
    expect(server.requests.at(-1)).toMatchObject({ method: 'PUT', body: { text: 'Week 1: https://example.com' } })
    await expect(notes.setNote(c1, 'x'.repeat(5001))).rejects.toThrow('Notes can be up to 5000 characters.')
    await expect(notes.setNote('no-such-course', 'x')).rejects.toThrow()
    await notes.setNote(c1, '   ')
    expect(server.requests.at(-1)).toMatchObject({ method: 'DELETE' })
    expect(notes.getNote(c1)).toBeNull()
    expect(notes.getAllNotes()).toEqual({})
  })

  it('a failed save restores the previous text', async () => {
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    await notes.setNote(c1, 'first')
    server.down = true
    const pending = notes.setNote(c1, 'second')
    expect(notes.getNote(c1).text).toBe('second')
    await expect(pending).rejects.toThrow(/Can’t reach Linkbery/)
    expect(notes.getNote(c1).text).toBe('first')
  })

  it('is stable between changes, per account, and notifies', async () => {
    const listener = vi.fn()
    const unsub = notes.subscribeNotes(listener)
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    await notes.setNote(c1, 'one')
    const snap = notes.getAllNotes()
    expect(notes.getAllNotes()).toBe(snap)
    expect(listener).toHaveBeenLastCalledWith(snap)
    const calls = listener.mock.calls.length
    await notes.setNote(c1, 'one') // unchanged: no write
    expect(listener.mock.calls.length).toBe(calls)
    await notes.setNote(c2, 'two')
    expect(notes.getAllNotes()).not.toBe(snap)

    await auth.logOut()
    await auth.signUp({ name: 'B', email: 'b@x.io', password: 'password1' })
    expect(notes.getAllNotes()).toEqual({})
    await auth.logOut()
    await auth.logIn({ email: 'a@x.io', password: 'password1' })
    expect(Object.keys(notes.getAllNotes()).sort()).toEqual([c1, c2].sort())
    unsub()
  })
})
