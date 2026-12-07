// Unit tests for the pure parts: catalogue merge and the watch diff.
import { describe, expect, it } from 'vitest'
import { diffWatch } from '../src/services/alerts.js'
import { buildState, mergeSection, normalizeOverrides } from '../src/services/catalog.js'
import { COURSES, PATHS } from './helpers.js'

describe('mergeSection (same rules as app/src/lib/overrides.js)', () => {
  const original = [{ id: 'a', v: 1 }, { id: 'b', v: 1 }, { id: 'c', v: 1 }]
  it('replaces in place, appends new, drops removed and skips invalid', () => {
    const out = mergeSection(original, {
      upsert: { b: { id: 'b', v: 2 }, d: { id: 'd', v: 1 }, e: { id: 'e', bad: true }, c: { id: 'c', bad: true } },
      removed: ['a', 'd'],
    }, (x) => !x.bad)
    expect(out).toEqual([{ id: 'b', v: 2 }, { id: 'c', v: 1 }])
  })

  it('normalises corrupt overrides to the empty shape', () => {
    expect(normalizeOverrides(null)).toEqual({ courses: { upsert: {}, removed: [] }, paths: { upsert: {}, removed: [] } })
    expect(normalizeOverrides({ courses: { upsert: { x: { id: 'y' } }, removed: ['a', 'a', 3] } }).courses).toEqual({ upsert: {}, removed: ['a'] })
  })

  it('drops path steps whose course was removed', () => {
    const path = PATHS[0]
    const st = buildState({ courses: { upsert: {}, removed: [path.steps[0].courseId] } })
    expect(st.getPath).toBeUndefined()
    expect(st.pathById.get(path.id).steps).toHaveLength(path.steps.length - 1)
    expect(st.courses).toHaveLength(COURSES.length - 1)
    expect(st.knownCourseIds.has(path.steps[0].courseId)).toBe(true)
  })
})

describe('diffWatch (same rules as app/src/lib/watch.js)', () => {
  const courses = { a: { id: 'a', title: 'A', price: 'Free' }, b: { id: 'b', title: 'B2', price: 'Paid' } }
  const get = (id) => courses[id]
  it('detects now-free, price-change, removed and title changes', () => {
    const { set, created } = diffWatch(
      [
        ['a', { price: 'Paid', title: 'A' }],
        ['b', { price: 'Paid', title: 'B' }],
        ['gone', { price: null, title: 'Gone' }],
        ['gone2', { price: 'Paid', title: 'Gone 2', removed: true }],
      ],
      [],
      get,
      'T',
    )
    expect(created).toEqual([
      { type: 'now-free', courseId: 'a', courseTitle: 'A', from: 'Paid', to: 'Free', createdAt: 'T', read: false },
      { type: 'course-removed', courseId: 'gone', courseTitle: 'Gone', from: null, to: null, createdAt: 'T', read: false },
    ])
    expect(set).toEqual({
      a: { price: 'Free', title: 'A' },
      b: { price: 'Paid', title: 'B2' },
      gone: { price: null, title: 'Gone', removed: true },
    })
  })

  it('skips a change that matches an unread notification', () => {
    const { created } = diffWatch([['a', { price: 'Paid', title: 'A' }]], [{ courseId: 'a', type: 'now-free', from: 'Paid', to: 'Free', read: false }], get)
    expect(created).toEqual([])
  })

  it('treats Free to audit as free', () => {
    const { created } = diffWatch([['x', { price: 'Paid', title: 'X' }]], [], () => ({ title: 'X', price: 'Free to audit' }))
    expect(created[0].type).toBe('now-free')
    const back = diffWatch([['x', { price: 'Free', title: 'X' }]], [], () => ({ title: 'X', price: 'Free to audit' }))
    expect(back.created[0].type).toBe('price-change')
  })
})
