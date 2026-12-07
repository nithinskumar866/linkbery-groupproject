import { describe, expect, it } from 'vitest'
import { Review } from '../src/models/Review.js'
import { User } from '../src/models/User.js'
import { ADMIN_EMAIL, C1, C2, C3, PAID, PATHS, client, makeApp, newUser, useDb } from './helpers.js'

useDb()

const PATH = PATHS[0].id

describe('GET /api/me/state', () => {
  it('requires a login', async () => {
    const res = await client(makeApp()).get('/api/me/state')
    expect(res.status).toBe(401)
    expect(res.body.error.code).toBe('UNAUTHENTICATED')
  })

  it('returns everything for a new user', async () => {
    const { c, user } = await newUser(makeApp())
    const res = await c.get('/api/me/state')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      user: { id: user.id, name: user.name, email: user.email, role: 'student', avatar: null, createdAt: user.createdAt },
      saved: [],
      progress: {},
      notes: {},
      plans: {},
      watch: {},
      notifications: [],
      publicProfile: {
        username: null, enabled: false, headline: '', bio: '',
        show: { completed: true, inProgress: true, paths: true, skills: true, reviews: true },
      },
    })
  })
})

describe('PATCH /api/me', () => {
  it('updates name, email and avatar and renames the user on their reviews', async () => {
    const app = makeApp()
    const { c } = await newUser(app)
    await c.put(`/api/courses/${C1}/reviews/mine`, { rating: 5, body: 'Great course, learned a lot.' })
    const avatar = `data:image/png;base64,${'A'.repeat(1000)}`
    const res = await c.patch('/api/me', { name: 'New Name', email: 'NEW@example.com', avatar })
    expect(res.status).toBe(200)
    expect(res.body.user).toMatchObject({ name: 'New Name', email: 'new@example.com', avatar })
    expect((await Review.findOne({ courseId: C1 })).userName).toBe('New Name')
    const cleared = await c.patch('/api/me', { avatar: null })
    expect(cleared.body.user.avatar).toBeNull()
    expect((await c.patch('/api/me', { avatar: '/images/avatars/a.png' })).body.user.avatar).toBe('/images/avatars/a.png')
  })

  it('validates input, avatar size and type, and email conflicts', async () => {
    const app = makeApp()
    const { user: other } = await newUser(app)
    const { c } = await newUser(app)
    expect((await c.patch('/api/me', { name: '' })).body.error.fields.name).toBe('Please enter your name.')
    expect((await c.patch('/api/me', { email: 'bad' })).body.error.fields.email).toBe('Please enter a valid email address.')
    const big = await c.patch('/api/me', { avatar: `data:image/png;base64,${'A'.repeat(310 * 1024)}` })
    expect(big.status).toBe(400)
    expect(big.body.error.fields.avatar).toMatch(/too large/)
    const js = await c.patch('/api/me', { avatar: 'javascript:alert(1)' })
    expect(js.status).toBe(400)
    const svg = await c.patch('/api/me', { avatar: 'data:image/svg+xml;base64,PHN2Zz4=' })
    expect(svg.status).toBe(400)
    const taken = await c.patch('/api/me', { email: other.email })
    expect(taken.status).toBe(409)
    expect(taken.body.error.fields.email).toBe('Another account already uses this email.')
    const reserved = await c.patch('/api/me', { email: ADMIN_EMAIL })
    expect(reserved.status).toBe(400)
  })
})

describe('saved', () => {
  it('saves and unsaves courses; unknown ids are 404', async () => {
    const { c } = await newUser(makeApp())
    expect((await c.put(`/api/me/saved/${C1}`)).body).toEqual({ saved: [C1] })
    expect((await c.put(`/api/me/saved/${C2}`)).body).toEqual({ saved: [C1, C2] })
    expect((await c.put(`/api/me/saved/${C1}`)).body).toEqual({ saved: [C1, C2] })
    expect((await c.del(`/api/me/saved/${C1}`)).body).toEqual({ saved: [C2] })
    expect((await c.del(`/api/me/saved/${C1}`)).body).toEqual({ saved: [C2] })
    const missing = await c.put('/api/me/saved/no-such-course')
    expect(missing.status).toBe(404)
    expect(missing.body.error).toEqual({ code: 'NOT_FOUND', message: 'This course no longer exists.' })
    expect((await c.put('/api/me/saved/Bad$Id')).status).toBe(404)
    expect((await c.get('/api/me/state')).body.saved).toEqual([C2])
  })
})

describe('progress', () => {
  it('sets, changes and removes a status', async () => {
    const { c } = await newUser(makeApp())
    const a = await c.put(`/api/me/progress/${C1}`, { status: 'in-progress' })
    expect(a.status).toBe(200)
    expect(a.body.progress[C1]).toEqual({ status: 'in-progress', updatedAt: expect.any(String) })
    const b = await c.put(`/api/me/progress/${C1}`, { status: 'completed' })
    expect(b.body.progress[C1].status).toBe('completed')
    expect((await c.del(`/api/me/progress/${C1}`)).body).toEqual({ progress: {} })
    await c.put(`/api/me/progress/${C2}`, { status: 'planning' })
    expect((await c.put(`/api/me/progress/${C2}`, { status: null })).body).toEqual({ progress: {} })
  })

  it('validates the status and the course', async () => {
    const { c } = await newUser(makeApp())
    const bad = await c.put(`/api/me/progress/${C1}`, { status: 'done' })
    expect(bad.status).toBe(400)
    expect(bad.body.error.fields.status).toMatch(/planning, in-progress, completed/)
    expect((await c.put(`/api/me/progress/${C1}`, {})).status).toBe(400)
    expect((await c.put('/api/me/progress/nope', { status: 'planning' })).status).toBe(404)
  })
})

describe('notes', () => {
  it('saves trimmed text, "" deletes, DELETE removes', async () => {
    const { c } = await newUser(makeApp())
    const res = await c.put(`/api/me/notes/${C1}`, { text: '  Week 1 done  ' })
    expect(res.body.notes[C1]).toEqual({ text: 'Week 1 done', updatedAt: expect.any(String) })
    expect((await c.put(`/api/me/notes/${C1}`, { text: '   ' })).body).toEqual({ notes: {} })
    await c.put(`/api/me/notes/${C2}`, { text: 'x' })
    expect((await c.del(`/api/me/notes/${C2}`)).body).toEqual({ notes: {} })
  })

  it('rejects notes over 5000 characters and unknown courses', async () => {
    const { c } = await newUser(makeApp())
    const long = await c.put(`/api/me/notes/${C1}`, { text: 'x'.repeat(5001) })
    expect(long.status).toBe(400)
    expect(long.body.error.fields.text).toBe('Notes can be up to 5000 characters.')
    expect((await c.put(`/api/me/notes/${C1}`, { text: 5 })).status).toBe(400)
    expect((await c.put('/api/me/notes/nope', { text: 'hi' })).status).toBe(404)
  })
})

describe('plans', () => {
  const step = PATHS[0].steps[0].courseId

  it('saves a plan, cleaning hoursOverride, and deletes it', async () => {
    const { c } = await newUser(makeApp())
    const res = await c.put(`/api/me/plans/${PATH}`, {
      hoursPerWeek: 8, startDate: '2026-01-05', includeOptional: true,
      hoursOverride: { [step]: '12.34', 'no-such-course': 5, [C2]: -1 },
    })
    expect(res.status).toBe(200)
    expect(res.body.plans[PATH]).toEqual({
      hoursPerWeek: 8, startDate: '2026-01-05', includeOptional: true, hoursOverride: { [step]: 12.3 }, updatedAt: expect.any(String),
    })
    expect((await c.del(`/api/me/plans/${PATH}`)).body).toEqual({ plans: {} })
  })

  it('validates hours, date and path', async () => {
    const { c } = await newUser(makeApp())
    const bad = await c.put(`/api/me/plans/${PATH}`, { hoursPerWeek: 61, startDate: '2026-02-30' })
    expect(bad.status).toBe(400)
    expect(bad.body.error.fields).toEqual({
      hoursPerWeek: 'Hours per week must be a whole number from 1 to 60.',
      startDate: 'Please choose a valid start date (YYYY-MM-DD).',
    })
    expect((await c.put(`/api/me/plans/${PATH}`, { hoursPerWeek: 2.5, startDate: '2026-01-01' })).status).toBe(400)
    const missing = await c.put('/api/me/plans/no-such-path', { hoursPerWeek: 5, startDate: '2026-01-01' })
    expect(missing.status).toBe(404)
    expect(missing.body.error.message).toBe('Unknown learning path.')
  })
})

describe('watch and notifications', () => {
  it('watches with a price snapshot and unwatches', async () => {
    const { c, user } = await newUser(makeApp())
    const course = PAID[0]
    const res = await c.put(`/api/me/watch/${course.id}`)
    expect(res.body.watch).toEqual({ [course.id]: { price: 'Paid', watchedAt: expect.any(String) } })
    const stored = await User.findById(user.id).lean()
    expect(stored.watch[course.id]).toMatchObject({ price: 'Paid', title: course.title, removed: false })
    // Watching again keeps the original snapshot.
    const again = await c.put(`/api/me/watch/${course.id}`)
    expect(again.body.watch[course.id].watchedAt).toBe(res.body.watch[course.id].watchedAt)
    expect((await c.del(`/api/me/watch/${course.id}`)).body).toEqual({ watch: {} })
    expect((await c.put('/api/me/watch/nope')).status).toBe(404)
  })

  it('lists, marks read, marks all read and clears notifications', async () => {
    const { c, user } = await newUser(makeApp())
    const now = new Date().toISOString()
    await User.updateOne({ _id: user.id }, {
      $set: {
        notifications: [
          { type: 'now-free', courseId: C1, courseTitle: 'One', from: 'Paid', to: 'Free', createdAt: now },
          { type: 'price-change', courseId: C2, courseTitle: 'Two', from: 'Free', to: 'Paid', createdAt: now },
        ],
      },
    })
    const list = (await c.get('/api/me/notifications')).body.notifications
    expect(list).toHaveLength(2)
    expect(list[0]).toEqual({ id: expect.any(String), type: 'now-free', courseId: C1, courseTitle: 'One', from: 'Paid', to: 'Free', createdAt: now, read: false })
    const one = await c.post(`/api/me/notifications/${list[0].id}/read`)
    expect(one.body.notifications.map((n) => n.read)).toEqual([true, false])
    expect((await c.post('/api/me/notifications/507f1f77bcf86cd799439011/read')).status).toBe(404)
    expect((await c.post('/api/me/notifications/not-an-id/read')).status).toBe(404)
    const all = await c.post('/api/me/notifications/read-all')
    expect(all.body.notifications.every((n) => n.read)).toBe(true)
    expect((await c.del('/api/me/notifications')).body).toEqual({ notifications: [] })
    expect((await c.get('/api/me/state')).body.notifications).toEqual([])
  })
})

describe('public profile settings', () => {
  it('saves settings, requires a username to enable, lowercases usernames', async () => {
    const { c } = await newUser(makeApp())
    const noName = await c.put('/api/me/public-profile', { enabled: true })
    expect(noName.status).toBe(400)
    expect(noName.body.error.fields.username).toBeTruthy()
    const res = await c.put('/api/me/public-profile', {
      username: ' Asha-K ', enabled: true, headline: ' Data learner ', bio: 'Hi', show: { reviews: false, bogus: true },
    })
    expect(res.status).toBe(200)
    expect(res.body.publicProfile).toEqual({
      username: 'asha-k', enabled: true, headline: 'Data learner', bio: 'Hi',
      show: { completed: true, inProgress: true, paths: true, skills: true, reviews: false },
    })
    const partial = await c.put('/api/me/public-profile', { bio: 'Updated' })
    expect(partial.body.publicProfile).toMatchObject({ username: 'asha-k', enabled: true, bio: 'Updated', show: { reviews: false } })
  })

  it('validates lengths and username format', async () => {
    const { c } = await newUser(makeApp())
    const res = await c.put('/api/me/public-profile', { username: 'ab', headline: 'x'.repeat(81), bio: 'y'.repeat(301) })
    expect(res.status).toBe(400)
    expect(res.body.error.fields).toEqual({
      username: 'Usernames are 3 to 30 characters: lowercase letters, numbers and hyphens.',
      headline: 'Headline must be 80 characters or fewer.',
      bio: 'Bio must be 300 characters or fewer.',
    })
    expect((await c.put('/api/me/public-profile', { username: 'has space' })).status).toBe(400)
    expect((await c.put('/api/me/public-profile', { enabled: 'yes' })).status).toBe(400)
  })

  it('returns 409 when the username is taken', async () => {
    const app = makeApp()
    const { c: a } = await newUser(app)
    const { c: b } = await newUser(app)
    expect((await a.put('/api/me/public-profile', { username: 'taken-name' })).status).toBe(200)
    const res = await b.put('/api/me/public-profile', { username: 'Taken-Name' })
    expect(res.status).toBe(409)
    expect(res.body.error.fields.username).toBe('That username is taken. Try another one.')
    // Clearing a username frees it; several users can have none.
    expect((await a.put('/api/me/public-profile', { username: null })).body.publicProfile.username).toBeNull()
    expect((await b.put('/api/me/public-profile', { username: null })).status).toBe(200)
    expect((await b.put('/api/me/public-profile', { username: 'taken-name' })).status).toBe(200)
  })
})

describe('POST /api/me/import', () => {
  it('merges old browser data without overwriting newer server data and drops unknown ids', async () => {
    const { c } = await newUser(makeApp())
    await c.put(`/api/me/saved/${C1}`)
    await c.put(`/api/me/progress/${C1}`, { status: 'completed' })
    await c.put(`/api/me/notes/${C1}`, { text: 'server note' })
    const old = '2020-01-01T00:00:00.000Z'
    const future = '2999-01-01T00:00:00.000Z'
    const paid = PAID.find((x) => ![C1, C2, C3].includes(x.id))
    const res = await c.post('/api/me/import', {
      saved: [C1, C2, 'no-such-course', 42],
      progress: {
        [C1]: { status: 'planning', updatedAt: old },
        [C2]: { status: 'in-progress', updatedAt: old },
        [C3]: { status: 'bogus' },
        'no-such-course': { status: 'completed' },
      },
      notes: { [C1]: { text: 'old browser note', updatedAt: old }, [C2]: { text: 'browser note', updatedAt: future } },
      plans: { [PATH]: { hoursPerWeek: 5, startDate: '2026-03-01', includeOptional: false, hoursOverride: {} }, 'no-path': { hoursPerWeek: 5, startDate: '2026-03-01' } },
      watch: { [paid.id]: { price: 'Paid', watchedAt: old, title: paid.title } },
    })
    expect(res.status).toBe(200)
    expect(res.body.imported).toEqual({ saved: 1, progress: 1, notes: 1, plans: 1, watch: 1 })
    const s = res.body.state
    expect(s.saved).toEqual([C1, C2])
    expect(s.progress[C1].status).toBe('completed')
    expect(s.progress[C2]).toEqual({ status: 'in-progress', updatedAt: old })
    expect(s.notes[C1].text).toBe('server note')
    expect(s.notes[C2].text).toBe('browser note')
    expect(s.plans[PATH].hoursPerWeek).toBe(5)
    expect(s.watch[paid.id]).toEqual({ price: 'Paid', watchedAt: old })
    expect(s.user).toBeTruthy()

    // Importing again changes nothing.
    const again = await c.post('/api/me/import', { saved: [C2], progress: { [C2]: { status: 'in-progress', updatedAt: old } } })
    expect(again.body.imported).toEqual({ saved: 0, progress: 0, notes: 0, plans: 0, watch: 0 })
  })

  it('raises an alert when an imported snapshot price differs from the catalogue', async () => {
    const { c } = await newUser(makeApp())
    const paid = PAID[0]
    const res = await c.post('/api/me/import', { watch: { [paid.id]: { price: 'Free', watchedAt: '2020-01-01T00:00:00.000Z', title: paid.title } } })
    expect(res.body.state.notifications).toHaveLength(1)
    expect(res.body.state.notifications[0]).toMatchObject({ type: 'price-change', courseId: paid.id, from: 'Free', to: 'Paid' })
    expect(res.body.state.watch[paid.id].price).toBe('Paid')
  })

  it('rejects non-objects and oversized imports', async () => {
    const { c } = await newUser(makeApp())
    expect((await c.post('/api/me/import', [1, 2])).status).toBe(400)
    expect((await c.post('/api/me/import', { saved: Array.from({ length: 2001 }, () => C1) })).status).toBe(400)
  })
})

describe('DELETE /api/me', () => {
  it('needs the right password, then deletes the account, its reviews and helpful votes', async () => {
    const app = makeApp()
    const { c: other } = await newUser(app)
    await other.put(`/api/courses/${C1}/reviews/mine`, { rating: 4, body: 'Another useful review.' })
    const { c, user } = await newUser(app)
    await c.put(`/api/courses/${C2}/reviews/mine`, { rating: 4, body: 'My own review text.' })
    const theirs = (await c.get(`/api/courses/${C1}/reviews`)).body.reviews[0]
    await c.post(`/api/reviews/${theirs.id}/helpful`)

    expect((await c.del('/api/me', { password: 'wrong-password' })).status).toBe(400)
    expect((await c.del('/api/me', {})).status).toBe(400)
    const res = await c.del('/api/me', { password: user.password })
    expect(res.status).toBe(204)
    expect(res.headers['set-cookie'][0]).toMatch(/linkbery_session=;/)
    expect(await User.findById(user.id)).toBeNull()
    expect(await Review.countDocuments({ userId: user.id })).toBe(0)
    expect((await Review.findById(theirs.id)).helpful).toHaveLength(0)
    expect((await c.get('/api/auth/me')).body.user).toBeNull()
  })
})
