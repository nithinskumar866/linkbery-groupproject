import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installMemoryStorage } from './test-utils.js'

const storage = installMemoryStorage()
const auth = await import('./auth.js')
const progress = await import('./progress.js')
const reviews = await import('./reviews.js')
const pp = await import('./publicProfile.js')
const { getPathById } = await import('./paths.js')

const path = getPathById('data-analyst')
const [s1, s2] = path.steps.filter((s) => !s.optional).map((s) => s.courseId)

beforeEach(async () => {
  await auth.logOut()
  storage.clear()
})

describe('public settings', () => {
  it('defaults for guests; saving needs a login', () => {
    const s = pp.getPublicSettings()
    expect(s).toEqual({ headline: '', bio: '', show: { completed: true, inProgress: true, paths: true, skills: true, reviews: true } })
    expect(pp.getPublicSettings()).toBe(s)
    expect(() => pp.savePublicSettings({ headline: 'x' })).toThrow(/log in/)
    expect(() => pp.buildPublicProfile()).toThrow(/log in/)
    expect(pp.getPublicProfileUrl()).toBe('')
  })

  it('saves partial settings with limits', async () => {
    const user = await auth.signUp({ name: 'A', email: 'a@x.io', password: 'secret1' })
    const listener = vi.fn()
    const unsub = pp.subscribePublicSettings(listener)
    const s = pp.savePublicSettings({ headline: ' Aspiring analyst ', show: { reviews: false } })
    expect(s).toEqual({ headline: 'Aspiring analyst', bio: '', show: { completed: true, inProgress: true, paths: true, skills: true, reviews: false } })
    expect(listener).toHaveBeenCalled()
    expect(pp.getPublicSettings()).toBe(pp.getPublicSettings())
    expect(pp.savePublicSettings({ bio: 'Hi' }).headline).toBe('Aspiring analyst')
    expect(() => pp.savePublicSettings({ headline: 'x'.repeat(81) })).toThrow('Headline must be 80 characters or fewer.')
    expect(() => pp.savePublicSettings({ bio: 'x'.repeat(301) })).toThrow('Bio must be 300 characters or fewer.')
    expect(JSON.parse(storage.getItem(`linkbery.public.${user.id}`)).bio).toBe('Hi')
    unsub()
  })
})

describe('profile links', () => {
  it('builds, encodes and decodes a profile with a non-ASCII name', async () => {
    await auth.signUp({ name: 'Zoë Ñandú 李', email: 'z@x.io', password: 'secret1' })
    progress.setStatus(s1, 'completed')
    progress.setStatus(s2, 'in-progress')
    reviews.saveReview(s1, { rating: 5, title: 'Great, really', body: 'Clear and useful for beginners.' })
    pp.savePublicSettings({ headline: 'Learning data 📊', bio: 'Line one.\nLine two.' })

    const payload = pp.buildPublicProfile()
    expect(payload).toMatchObject({ v: 1, name: 'Zoë Ñandú 李', headline: 'Learning data 📊', completed: [s1], inProgress: [s2] })
    expect(payload.memberSince).toMatch(/^\d{4}-\d{2}$/)
    expect(payload.paths).toContainEqual({ id: 'data-analyst', percent: expect.any(Number) })
    expect(payload.skills.length).toBeGreaterThan(0)
    expect(payload.skills.length).toBeLessThanOrEqual(12)
    expect(payload.reviews).toEqual([{ courseId: s1, rating: 5, title: 'Great, really' }])

    const encoded = pp.encodeProfile(payload)
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(pp.decodeProfile(encoded)).toEqual(payload)

    const url = pp.getPublicProfileUrl()
    expect(url).toMatch(/^\/u\/zoe-nandu\?p=[A-Za-z0-9_-]+$/)
    expect(pp.decodeProfile(url.split('?p=')[1]).name).toBe('Zoë Ñandú 李')
  })

  it('follows the show flags', async () => {
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'secret1' })
    progress.setStatus(s1, 'completed')
    pp.savePublicSettings({ show: { completed: false, skills: false, paths: false } })
    const p = pp.buildPublicProfile()
    expect(p.completed).toEqual([])
    expect(p.skills).toEqual([])
    expect(p.paths).toEqual([])
  })

  it('decodeProfile never throws and cleans the data', () => {
    for (const bad of [undefined, null, '', '!!!', 'abc', 42, {}, btoa('{"v":2,"n":"x"}'), btoa('{"v":1}')]) {
      expect(pp.decodeProfile(bad)).toBeNull()
    }
    const enc = (o) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    const p = pp.decodeProfile(enc({
      v: 1, n: 'Sam', h: 'x'.repeat(200), m: '2026-13',
      c: [s1, s1, 'no-such-course', 5], i: 'nope',
      p: [['data-analyst', 150], ['no-path', 10], 'junk'],
      s: ['SQL', 7, 'SQL'],
      r: [[s1, 9, 'bad'], [s1, 4, 'ok'], ['nope', 5]],
    }))
    expect(p).toEqual({
      v: 1, name: 'Sam', headline: 'x'.repeat(80), bio: '', memberSince: null,
      completed: [s1], inProgress: [], paths: [{ id: 'data-analyst', percent: 100 }],
      skills: ['SQL'], reviews: [{ courseId: s1, rating: 4, title: 'ok' }],
    })
  })
})
