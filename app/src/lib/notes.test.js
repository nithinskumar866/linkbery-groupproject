import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installMemoryStorage } from './test-utils.js'

const storage = installMemoryStorage()
const auth = await import('./auth.js')
const notes = await import('./notes.js')
const { getAllCourses } = await import('./courses.js')

const [c1, c2] = getAllCourses().map((c) => c.id)

beforeEach(async () => {
  await auth.logOut()
  storage.clear()
})

describe('notes', () => {
  it('guests get nothing and cannot write', () => {
    expect(notes.getAllNotes()).toEqual({})
    expect(notes.getNote(c1)).toBeNull()
    expect(() => notes.setNote(c1, 'hello')).toThrow('Please log in to save notes')
  })

  it('saves trimmed text, deletes on empty and caps the length', async () => {
    const user = await auth.signUp({ name: 'A', email: 'a@x.io', password: 'secret1' })
    notes.setNote(c1, '  Week 1: https://example.com  ')
    expect(notes.getNote(c1)).toMatchObject({ text: 'Week 1: https://example.com' })
    expect(typeof notes.getNote(c1).updatedAt).toBe('string')
    expect(JSON.parse(storage.getItem(`linkbery.notes.${user.id}`))[c1].text).toBe('Week 1: https://example.com')
    expect(() => notes.setNote(c1, 'x'.repeat(5001))).toThrow('Notes can be up to 5000 characters.')
    expect(() => notes.setNote('no-such-course', 'x')).toThrow()
    notes.setNote(c1, '   ')
    expect(notes.getNote(c1)).toBeNull()
    expect(notes.getAllNotes()).toEqual({})
  })

  it('is stable between changes, per user, and notifies', async () => {
    const listener = vi.fn()
    const unsub = notes.subscribeNotes(listener)
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'secret1' })
    notes.setNote(c1, 'one')
    const snap = notes.getAllNotes()
    expect(notes.getAllNotes()).toBe(snap)
    expect(listener).toHaveBeenLastCalledWith(snap)
    const calls = listener.mock.calls.length
    notes.setNote(c1, 'one') // unchanged: no write
    expect(listener.mock.calls.length).toBe(calls)
    notes.setNote(c2, 'two')
    expect(notes.getAllNotes()).not.toBe(snap)

    await auth.signUp({ name: 'B', email: 'b@x.io', password: 'secret1' })
    expect(notes.getAllNotes()).toEqual({})
    await auth.logIn({ email: 'a@x.io', password: 'secret1' })
    expect(Object.keys(notes.getAllNotes()).sort()).toEqual([c1, c2].sort())
    unsub()
  })
})
