import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeServer } from './test-utils.js'

const auth = await import('./auth.js')
const session = await import('./session.js')
const progress = await import('./progress.js')
const reviews = await import('./reviews.js')
const pp = await import('./publicProfile.js')
const { getPathById } = await import('./paths.js')

const path = getPathById('data-analyst')
const [s1, s2] = path.steps.filter((s) => !s.optional).map((s) => s.courseId)
let server

beforeEach(() => {
  session.resetSession()
  server = installFakeServer()
})
afterEach(() => vi.unstubAllGlobals())

const DEFAULT_SHOW = { completed: true, inProgress: true, paths: true, skills: true, reviews: true }

describe('public settings', () => {
  it('defaults for guests; saving needs a login', async () => {
    const s = pp.getPublicSettings()
    expect(s).toEqual({ username: null, enabled: false, headline: '', bio: '', show: DEFAULT_SHOW })
    expect(pp.getPublicSettings()).toBe(s)
    await expect(pp.savePublicSettings({ headline: 'x' })).rejects.toThrow(/log in/)
    expect(() => pp.buildPublicProfile()).toThrow(/log in/)
    expect(pp.getPublicProfileUrl()).toBe('')
  })

  it('saves partial settings on the server with limits', async () => {
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    const listener = vi.fn()
    const unsub = pp.subscribePublicSettings(listener)
    const s = await pp.savePublicSettings({ headline: ' Aspiring analyst ', show: { reviews: false } })
    expect(s).toEqual({ username: null, enabled: false, headline: 'Aspiring analyst', bio: '', show: { ...DEFAULT_SHOW, reviews: false } })
    expect(server.requests.at(-1)).toMatchObject({ method: 'PUT', path: '/api/me/public-profile', body: { headline: 'Aspiring analyst' } })
    expect(listener).toHaveBeenCalled()
    expect(pp.getPublicSettings()).toBe(pp.getPublicSettings())
    expect((await pp.savePublicSettings({ bio: 'Hi' })).headline).toBe('Aspiring analyst')
    await expect(pp.savePublicSettings({ headline: 'x'.repeat(81) })).rejects.toThrow('Headline must be 80 characters or fewer.')
    await expect(pp.savePublicSettings({ bio: 'x'.repeat(301) })).rejects.toThrow('Bio must be 300 characters or fewer.')
    unsub()
  })

  it('picks a username, turns the profile on and builds the /u/ link', async () => {
    await auth.signUp({ name: 'Zoë Ñandú', email: 'z@x.io', password: 'password1' })
    expect(pp.suggestUsername()).toBe('zoe-nandu')
    expect(pp.suggestUsername('李')).toBe('learner')
    expect(pp.usernameIssue('ab')).toMatch(/3 to 30/)
    expect(pp.usernameIssue('Bad_Name')).toMatch(/lowercase/)
    await expect(pp.savePublicSettings({ enabled: true })).rejects.toThrow(/Choose a username/)
    await expect(pp.savePublicSettings({ username: 'x y' })).rejects.toThrow(/lowercase/)

    await pp.savePublicSettings({ username: 'Zoe-Learns', enabled: true })
    expect(pp.getPublicSettings()).toMatchObject({ username: 'zoe-learns', enabled: true })
    expect(pp.getPublicProfileUrl()).toBe('/u/zoe-learns')
    await expect(pp.fetchPublicProfile('zoe-learns')).resolves.toMatchObject({ v: 1, name: 'Zoë Ñandú' })

    await pp.savePublicSettings({ enabled: false })
    expect(pp.getPublicProfileUrl()).toBe('')
    await expect(pp.fetchPublicProfile('zoe-learns')).resolves.toBeNull()
  })

  it('a taken username rolls back and rejects with the server’s message', async () => {
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    await pp.savePublicSettings({ username: 'taken-name' })
    await auth.logOut()
    await auth.signUp({ name: 'B', email: 'b@x.io', password: 'password1' })
    const err = await pp.savePublicSettings({ username: 'taken-name', enabled: true }).catch((e) => e)
    expect(err).toMatchObject({ status: 409, message: 'That username is taken.', fields: { username: 'That username is taken.' } })
    expect(pp.getPublicSettings()).toMatchObject({ username: null, enabled: false })
  })
})

describe('profile payload and old links', () => {
  it('builds, encodes and decodes a profile with a non-ASCII name', async () => {
    await auth.signUp({ name: 'Zoë Ñandú 李', email: 'z@x.io', password: 'password1' })
    await progress.setStatus(s1, 'completed')
    await progress.setStatus(s2, 'in-progress')
    await reviews.saveReview(s1, { rating: 5, title: 'Great, really', body: 'Clear and useful for beginners.' })
    await reviews.loadMyReviews()
    await pp.savePublicSettings({ headline: 'Learning data 📊', bio: 'Line one.\nLine two.' })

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
    expect(pp.cleanProfile(payload)).toEqual(payload)
  })

  it('follows the show flags', async () => {
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    await progress.setStatus(s1, 'completed')
    await pp.savePublicSettings({ show: { completed: false, skills: false, paths: false } })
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
