import { describe, expect, it } from 'vitest'
import { CatalogOverrides } from '../src/models/CatalogOverrides.js'
import { User } from '../src/models/User.js'
import { ADMIN_EMAIL, COURSES, PAID, PATHS, client, makeApp, newUser, useDb } from './helpers.js'

useDb()

const NEW_COURSE = {
  id: 'intro-to-testing',
  title: 'Intro to Testing',
  provider: 'Linkbery',
  platform: 'YouTube',
  url: 'https://example.com/intro-to-testing',
  description: '',
  skills: 'Testing, Vitest , Testing',
  categories: ['coding'],
  level: 'Beginner',
  type: 'Course',
  duration: '',
  rating: '4.5',
  reviewCount: '',
  price: 'Free',
  image: '',
}

async function setup() {
  const app = makeApp()
  const admin = await newUser(app, { email: ADMIN_EMAIL })
  const student = await newUser(app)
  return { app, admin: admin.c, student: student.c, studentUser: student.user }
}

describe('admin access', () => {
  it('is 401 for guests and 403 for students on every admin route', async () => {
    const { app, student } = await setup()
    const guest = client(app)
    expect((await guest.get('/api/admin/stats')).status).toBe(401)
    const checks = [
      student.get('/api/admin/stats'),
      student.get('/api/admin/export'),
      student.put(`/api/admin/courses/${COURSES[0].id}`, { course: COURSES[0] }),
      student.del(`/api/admin/courses/${COURSES[0].id}`),
      student.post(`/api/admin/courses/${COURSES[0].id}/restore`),
      student.put(`/api/admin/paths/${PATHS[0].id}`, { path: PATHS[0] }),
      student.post('/api/admin/reset'),
      student.post('/api/admin/import', {}),
    ]
    for (const res of await Promise.all(checks)) {
      expect(res.status).toBe(403)
      expect(res.body.error.code).toBe('FORBIDDEN')
    }
  })
})

describe('catalogue overrides', () => {
  it('starts empty at version 0 with no-cache and an ETag', async () => {
    const app = makeApp()
    const res = await client(app).get('/api/catalog/overrides')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ version: 0, courses: { upsert: {}, removed: [] }, paths: { upsert: {}, removed: [] } })
    expect(res.headers['cache-control']).toBe('no-cache')
    expect(res.headers.etag).toBeTruthy()
    const again = await client(app).get('/api/catalog/overrides').set('If-None-Match', res.headers.etag)
    expect(again.status).toBe(304)
  })

  it('adds a new course (normalised), rejects duplicates and bad data', async () => {
    const { app, admin } = await setup()
    const res = await admin.put(`/api/admin/courses/${NEW_COURSE.id}`, { course: NEW_COURSE, isNew: true })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ version: 1 })
    const ov = (await client(app).get('/api/catalog/overrides')).body
    expect(ov.version).toBe(1)
    expect(ov.courses.upsert[NEW_COURSE.id]).toEqual({
      ...NEW_COURSE, description: null, duration: null, image: null, skills: ['Testing', 'Vitest'], rating: 4.5, reviewCount: null, source: 'admin',
    })
    // The new course is usable right away.
    const { c } = await newUser(app)
    expect((await c.put(`/api/me/saved/${NEW_COURSE.id}`)).status).toBe(200)

    const dup = await admin.put(`/api/admin/courses/${NEW_COURSE.id}`, { course: NEW_COURSE, isNew: true })
    expect(dup.status).toBe(409)
    expect(dup.body.error.message).toBe(`A course with the id "${NEW_COURSE.id}" already exists. Choose another id.`)
    const dupOriginal = await admin.put(`/api/admin/courses/${COURSES[0].id}`, { course: { ...NEW_COURSE, id: COURSES[0].id }, isNew: true })
    expect(dupOriginal.status).toBe(409)

    const sameUrl = await admin.put('/api/admin/courses/other-course', { course: { ...NEW_COURSE, id: 'other-course' }, isNew: true })
    expect(sameUrl.status).toBe(400)
    expect(sameUrl.body.error.fields.url).toBe('Another course ("Intro to Testing") already uses this URL.')

    const invalid = await admin.put('/api/admin/courses/bad-course', { course: { ...NEW_COURSE, id: 'bad-course', url: 'http://x.com', level: 'Expert' }, isNew: true })
    expect(invalid.status).toBe(400)
    expect(invalid.body.error.fields).toMatchObject({ url: 'URL must start with https://.', level: expect.stringMatching(/^Level must be one of/) })

    expect((await admin.put('/api/admin/courses/Bad_Id', { course: NEW_COURSE })).status).toBe(400)
    expect((await admin.put('/api/admin/courses/mismatch', { course: NEW_COURSE })).status).toBe(400)
    expect((await admin.put('/api/admin/courses/no-body', {})).status).toBe(400)
  })

  it('edits an original course; saving it back unchanged removes the override', async () => {
    const { app, admin } = await setup()
    const original = COURSES[0]
    await admin.put(`/api/admin/courses/${original.id}`, { course: { ...original, title: 'Renamed' } })
    let ov = (await client(app).get('/api/catalog/overrides')).body
    expect(ov.courses.upsert[original.id].title).toBe('Renamed')
    const v = ov.version
    // Saving the same edit again changes nothing.
    expect((await admin.put(`/api/admin/courses/${original.id}`, { course: { ...original, title: 'Renamed' } })).body).toEqual({ version: v })
    await admin.put(`/api/admin/courses/${original.id}`, { course: original })
    ov = (await client(app).get('/api/catalog/overrides')).body
    expect(ov.courses.upsert).toEqual({})
    expect(ov.version).toBe(v + 1)
  })

  it('removes and restores courses; removed courses disappear from user routes', async () => {
    const { app, admin } = await setup()
    const id = COURSES[3].id
    const removed = await admin.del(`/api/admin/courses/${id}`)
    expect(removed.body).toEqual({ version: 1 })
    expect((await admin.del(`/api/admin/courses/${id}`)).body).toEqual({ version: 1 })
    expect((await client(app).get('/api/catalog/overrides')).body.courses.removed).toEqual([id])
    const { c } = await newUser(app)
    expect((await c.put(`/api/me/saved/${id}`)).status).toBe(404)
    expect((await admin.del('/api/admin/courses/no-such-course')).status).toBe(404)

    expect((await admin.post(`/api/admin/courses/${id}/restore`)).body).toEqual({ version: 2 })
    expect((await c.put(`/api/me/saved/${id}`)).status).toBe(200)
    expect((await admin.post(`/api/admin/courses/${id}/restore`)).body).toEqual({ version: 2 })
  })

  it('saves, removes and restores paths', async () => {
    const { app, admin } = await setup()
    const path = PATHS[0]
    const edited = { ...path, title: 'Edited path' }
    expect((await admin.put(`/api/admin/paths/${path.id}`, { path: edited })).status).toBe(200)
    expect((await client(app).get('/api/catalog/overrides')).body.paths.upsert[path.id].title).toBe('Edited path')
    const dup = await admin.put(`/api/admin/paths/${path.id}`, { path: edited, isNew: true })
    expect(dup.status).toBe(409)
    const bad = await admin.put('/api/admin/paths/new-path', { path: { ...path, id: 'new-path', steps: path.steps.slice(0, 2) }, isNew: true })
    expect(bad.status).toBe(400)
    expect(bad.body.error.fields.steps).toMatch(/needs 4 to 6 steps/)
    const unknownCourse = await admin.put('/api/admin/paths/new-path', {
      path: { ...path, id: 'new-path', steps: path.steps.map((s, i) => (i === 0 ? { ...s, courseId: 'ghost-course' } : s)) },
    })
    expect(unknownCourse.body.error.fields.steps).toMatch(/unknown courseId "ghost-course"/)

    expect((await admin.del(`/api/admin/paths/${path.id}`)).status).toBe(200)
    const { c } = await newUser(app)
    expect((await c.put(`/api/me/plans/${path.id}`, { hoursPerWeek: 5, startDate: '2026-01-01' })).status).toBe(404)
    expect((await admin.del('/api/admin/paths/ghost-path')).status).toBe(404)
    await admin.post(`/api/admin/paths/${path.id}/restore`)
    const ov = (await client(app).get('/api/catalog/overrides')).body
    expect(ov.paths).toEqual({ upsert: {}, removed: [] })
  })

  it('resets, imports and exports', async () => {
    const { app, admin } = await setup()
    await admin.del(`/api/admin/courses/${COURSES[0].id}`)
    await admin.put(`/api/admin/courses/${NEW_COURSE.id}`, { course: NEW_COURSE, isNew: true })
    let exp = (await admin.get('/api/admin/export')).body
    expect(exp.courses).toHaveLength(COURSES.length)
    expect(exp.courses.some((c) => c.id === COURSES[0].id)).toBe(false)
    expect(exp.courses.at(-1).id).toBe(NEW_COURSE.id)
    expect(exp.paths).toHaveLength(PATHS.length)

    const ov = (await client(app).get('/api/catalog/overrides')).body
    const reset = await admin.post('/api/admin/reset')
    expect(reset.body.version).toBe(ov.version + 1)
    expect((await admin.post('/api/admin/reset')).body.version).toBe(ov.version + 1)
    exp = (await admin.get('/api/admin/export')).body
    expect(exp.courses).toEqual(COURSES)

    const imported = await admin.post('/api/admin/import', { courses: ov.courses, paths: ov.paths })
    expect(imported.status).toBe(200)
    expect((await client(app).get('/api/catalog/overrides')).body).toMatchObject({ courses: ov.courses, paths: ov.paths })

    const bad = await admin.post('/api/admin/import', { courses: { upsert: { 'a-b': { id: 'x-y' } }, removed: [] } })
    expect(bad.status).toBe(400)
    expect(bad.body.error.message).toBe('The course "a-b" in the file has a missing or different id.')
    expect((await admin.post('/api/admin/import', { courses: 'nope' })).status).toBe(400)
    const invalid = await admin.post('/api/admin/import', { courses: { upsert: { 'a-b': { id: 'a-b' } } } })
    expect(invalid.body.error.message).toMatch(/^The course "a-b" in the file is not valid: /)
  })

  it('reports stats', async () => {
    const { admin, student } = await setup()
    await student.put(`/api/me/watch/${PAID[0].id}`)
    await student.put(`/api/courses/${PAID[0].id}/reviews/mine`, { rating: 4, body: 'Good value for money.' })
    const res = await admin.get('/api/admin/stats')
    expect(res.body).toEqual({ users: 2, reviews: 1, watchers: 1, notifications: 0 })
  })
})

describe('price alerts', () => {
  it('a price change produces exactly one now-free notification for a watcher', async () => {
    const { app, admin, student, studentUser } = await setup()
    const course = PAID[0]
    const { c: bystander, user: bystanderUser } = await newUser(app)
    await student.put(`/api/me/watch/${course.id}`)
    await bystander.put(`/api/me/watch/${PAID[1].id}`)

    await admin.put(`/api/admin/courses/${course.id}`, { course: { ...course, price: 'Free' } })
    // Saving again (no change) and editing another field must not duplicate the alert.
    await admin.put(`/api/admin/courses/${course.id}`, { course: { ...course, price: 'Free' } })
    await admin.put(`/api/admin/courses/${course.id}`, { course: { ...course, price: 'Free', duration: '2 hours' } })

    const notes = (await student.get('/api/me/notifications')).body.notifications
    expect(notes).toHaveLength(1)
    expect(notes[0]).toMatchObject({ type: 'now-free', courseId: course.id, courseTitle: course.title, from: 'Paid', to: 'Free', read: false })
    expect((await student.get('/api/me/state')).body.watch[course.id].price).toBe('Free')
    expect((await bystander.get('/api/me/notifications')).body.notifications).toEqual([])
    const stored = await User.findById(studentUser.id).lean()
    expect(stored.watch[course.id].price).toBe('Free')
    expect(bystanderUser).toBeTruthy()
  })

  it('reports price changes, removal once, and re-watches quietly on restore', async () => {
    const { admin, student } = await setup()
    const course = PAID[0]
    await student.put(`/api/me/watch/${course.id}`)
    await admin.put(`/api/admin/courses/${course.id}`, { course: { ...course, price: 'Free to audit' } })
    await admin.put(`/api/admin/courses/${course.id}`, { course: { ...course, price: 'Paid' } })
    await admin.del(`/api/admin/courses/${course.id}`)
    await admin.post(`/api/admin/courses/${course.id}/restore`)
    await admin.del(`/api/admin/courses/${course.id}`)
    const notes = (await student.get('/api/me/notifications')).body.notifications
    // The second removal matches an unread notification, so it is not repeated (as in watch.js).
    expect(notes.map((n) => [n.type, n.from, n.to])).toEqual([
      ['course-removed', 'Paid', null],
      ['price-change', 'Free to audit', 'Paid'],
      ['now-free', 'Paid', 'Free to audit'],
    ])
    // Removed courses are left out of the state's watch map.
    expect((await student.get('/api/me/state')).body.watch).toEqual({})
  })

  it('keeps at most 50 notifications', async () => {
    const { admin, student, studentUser } = await setup()
    const course = PAID[0]
    await student.put(`/api/me/watch/${course.id}`)
    const filler = Array.from({ length: 50 }, (_, i) => ({ type: 'price-change', courseId: course.id, courseTitle: 't', from: `${i}`, to: 'x', createdAt: new Date().toISOString(), read: true }))
    await User.updateOne({ _id: studentUser.id }, { $set: { notifications: filler } })
    await admin.put(`/api/admin/courses/${course.id}`, { course: { ...course, price: 'Free' } })
    const notes = (await student.get('/api/me/notifications')).body.notifications
    expect(notes).toHaveLength(50)
    expect(notes[0].type).toBe('now-free')
  })

  it('picks up overrides written by another server process', async () => {
    const app = makeApp()
    await CatalogOverrides.create({ _id: 'catalog', courses: { upsert: {}, removed: [COURSES[5].id] }, paths: { upsert: {}, removed: [] }, version: 7 })
    const res = await client(app).get('/api/catalog/overrides')
    expect(res.body.version).toBe(7)
    const { c } = await newUser(app)
    expect((await c.put(`/api/me/saved/${COURSES[5].id}`)).status).toBe(404)
  })
})
