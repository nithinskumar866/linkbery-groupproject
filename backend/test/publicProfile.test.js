import { describe, expect, it } from 'vitest'
import { User } from '../src/models/User.js'
import { PATHS, client, makeApp, newUser, useDb, COURSES } from './helpers.js'

useDb()

describe('GET /api/public-profiles/:username', () => {
  it('returns 404 when missing, disabled or malformed', async () => {
    const app = makeApp()
    const { c } = await newUser(app)
    await c.put('/api/me/public-profile', { username: 'quiet-one', enabled: false })
    const guest = client(app)
    expect((await guest.get('/api/public-profiles/quiet-one')).status).toBe(404)
    expect((await guest.get('/api/public-profiles/nobody-here')).status).toBe(404)
    expect((await guest.get('/api/public-profiles/x')).status).toBe(404)
    const res = await guest.get('/api/public-profiles/quiet-one')
    expect(res.body.error.code).toBe('NOT_FOUND')
  })

  it('builds the same payload shape as the browser version, honouring show flags', async () => {
    const app = makeApp()
    const { c, user } = await newUser(app, { name: 'Asha K' })
    const path = PATHS[0]
    const required = path.steps.filter((s) => !s.optional).map((s) => s.courseId)
    await c.put(`/api/me/progress/${required[0]}`, { status: 'completed' })
    await new Promise((r) => setTimeout(r, 10))
    await c.put(`/api/me/progress/${required[1]}`, { status: 'in-progress' })
    await c.put(`/api/courses/${required[0]}/reviews/mine`, { rating: 5, title: 'Great', body: 'Really solid introduction.' })
    await c.put('/api/me/public-profile', { username: 'asha-k', enabled: true, headline: 'Learning data', bio: 'Hello there' })

    const res = await client(app).get('/api/public-profiles/Asha-K')
    expect(res.status).toBe(200)
    const created = new Date(user.createdAt)
    const memberSince = `${created.getUTCFullYear()}-${String(created.getUTCMonth() + 1).padStart(2, '0')}`
    const skills = COURSES.find((x) => x.id === required[0]).skills.slice(0, 12)
    expect(res.body).toEqual({
      v: 1,
      name: 'Asha K',
      headline: 'Learning data',
      bio: 'Hello there',
      memberSince,
      completed: [required[0]],
      inProgress: [required[1]],
      paths: expect.arrayContaining([{ id: path.id, percent: Math.round(100 / required.length) }]),
      skills,
      reviews: [{ courseId: required[0], rating: 5, title: 'Great' }],
    })
    expect(Object.keys(res.body)).toEqual(['v', 'name', 'headline', 'bio', 'memberSince', 'completed', 'inProgress', 'paths', 'skills', 'reviews'])
    expect(JSON.stringify(res.body)).not.toContain(user.email)

    await c.put('/api/me/public-profile', { show: { completed: false, inProgress: false, paths: false, skills: false, reviews: false } })
    const hidden = await client(app).get('/api/public-profiles/asha-k')
    expect(hidden.body).toMatchObject({ completed: [], inProgress: [], paths: [], skills: [], reviews: [] })
  })

  it('stops serving the profile once disabled or the user is deleted', async () => {
    const app = makeApp()
    const { c, user } = await newUser(app)
    await c.put('/api/me/public-profile', { username: 'temp-user', enabled: true })
    expect((await client(app).get('/api/public-profiles/temp-user')).status).toBe(200)
    await c.put('/api/me/public-profile', { enabled: false })
    expect((await client(app).get('/api/public-profiles/temp-user')).status).toBe(404)
    await User.deleteOne({ _id: user.id })
    expect((await client(app).get('/api/public-profiles/temp-user')).status).toBe(404)
  })
})
