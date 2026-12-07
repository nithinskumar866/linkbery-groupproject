import { describe, expect, it } from 'vitest'
import { Review } from '../src/models/Review.js'
import { ADMIN_EMAIL, C1, C2, client, makeApp, newUser, useDb } from './helpers.js'

useDb()

const write = (c, courseId, review) => c.put(`/api/courses/${courseId}/reviews/mine`, review)

describe('reviews', () => {
  it('upserts one review per user per course and returns the DTO and summary', async () => {
    const { c, user } = await newUser(makeApp())
    const first = await write(c, C1, { rating: 4, title: '  Solid  ', body: '  Clear lessons and good projects.  ' })
    expect(first.status).toBe(200)
    expect(first.body.review).toEqual({
      id: expect.any(String), courseId: C1, userId: user.id, userName: user.name, rating: 4, title: 'Solid',
      body: 'Clear lessons and good projects.', helpfulCount: 0, helpfulByMe: false, mine: true,
      createdAt: expect.any(String), updatedAt: expect.any(String),
    })
    expect(first.body.summary).toEqual({ count: 1, average: 4, distribution: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 0 } })
    const second = await write(c, C1, { rating: 2, body: 'Changed my mind about it.' })
    expect(second.body.review.id).toBe(first.body.review.id)
    expect(second.body.review.title).toBe('')
    expect(second.body.review.createdAt).toBe(first.body.review.createdAt)
    expect(second.body.summary.count).toBe(1)
    expect(await Review.countDocuments()).toBe(1)
  })

  it('validates rating, title, body and the course', async () => {
    const { c } = await newUser(makeApp())
    const res = await write(c, C1, { rating: 6, title: 'x'.repeat(101), body: 'short' })
    expect(res.status).toBe(400)
    expect(res.body.error.fields).toEqual({
      rating: 'Please choose a rating from 1 to 5 stars.',
      title: 'Please keep the title to 100 characters or fewer.',
      body: 'Please write at least 10 characters about the course.',
    })
    expect((await write(c, C1, { rating: 3.5, body: 'Long enough body.' })).status).toBe(400)
    expect((await write(c, C1, { rating: 3, body: 'x'.repeat(2001) })).body.error.fields.body).toBe('Please keep your review to 2000 characters or fewer.')
    expect((await write(c, 'no-such-course', { rating: 3, body: 'Long enough body.' })).status).toBe(404)
    expect((await write(client(makeApp()), C1, { rating: 3, body: 'Long enough body.' })).status).toBe(401)
  })

  it('lists reviews for guests and users with sorting and per-viewer flags', async () => {
    const app = makeApp()
    const a = await newUser(app)
    const b = await newUser(app)
    const v = await newUser(app)
    await write(a.c, C1, { rating: 2, body: 'Not for me, too basic.' })
    await new Promise((r) => setTimeout(r, 15))
    await write(b.c, C1, { rating: 5, body: 'Loved every module of it.' })
    await write(a.c, C2, { rating: 5, body: 'Different course review.' })
    const ids = (await v.c.get(`/api/courses/${C1}/reviews`)).body.reviews.map((r) => r.userId)
    expect(ids).toEqual([b.user.id, a.user.id])

    const aReview = (await a.c.get(`/api/courses/${C1}/reviews`)).body.reviews.find((r) => r.mine)
    await v.c.post(`/api/reviews/${aReview.id}/helpful`)

    const helpful = await v.c.get(`/api/courses/${C1}/reviews?sort=helpful`)
    expect(helpful.body.reviews.map((r) => r.userId)).toEqual([a.user.id, b.user.id])
    expect(helpful.body.reviews[0]).toMatchObject({ helpfulCount: 1, helpfulByMe: true, mine: false })
    expect((await v.c.get(`/api/courses/${C1}/reviews?sort=lowest`)).body.reviews[0].rating).toBe(2)
    expect((await v.c.get(`/api/courses/${C1}/reviews?sort=highest`)).body.reviews[0].rating).toBe(5)

    const guest = await client(app).get(`/api/courses/${C1}/reviews`)
    expect(guest.status).toBe(200)
    expect(guest.body.summary).toEqual({ count: 2, average: 3.5, distribution: { 1: 0, 2: 1, 3: 0, 4: 0, 5: 1 } })
    expect(guest.body.reviews.every((r) => !r.mine && !r.helpfulByMe)).toBe(true)

    expect((await client(app).get(`/api/courses/${C1}/reviews?sort=best`)).status).toBe(400)
    expect((await client(app).get('/api/courses/no-such-course/reviews')).status).toBe(404)
    const empty = await client(app).get(`/api/courses/${PAIDLESS}/reviews`)
    expect(empty.body).toEqual({ reviews: [], summary: { count: 0, average: null, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } } })
  })

  it('toggles helpful votes but not on your own review', async () => {
    const app = makeApp()
    const a = await newUser(app)
    const b = await newUser(app)
    const { review } = (await write(a.c, C1, { rating: 4, body: 'Pretty good course.' })).body
    const own = await a.c.post(`/api/reviews/${review.id}/helpful`)
    expect(own.status).toBe(400)
    expect(own.body.error.message).toBe("You can't mark your own review as helpful.")
    expect((await b.c.post(`/api/reviews/${review.id}/helpful`)).body).toEqual({ helpfulCount: 1, helpfulByMe: true })
    expect((await b.c.post(`/api/reviews/${review.id}/helpful`)).body).toEqual({ helpfulCount: 0, helpfulByMe: false })
    expect((await b.c.post('/api/reviews/507f1f77bcf86cd799439011/helpful')).status).toBe(404)
    expect((await client(app).post(`/api/reviews/${review.id}/helpful`)).status).toBe(401)
  })

  it('lets the owner or an admin delete a review, nobody else', async () => {
    const app = makeApp()
    const a = await newUser(app)
    const b = await newUser(app)
    const admin = await newUser(app, { email: ADMIN_EMAIL })
    const r1 = (await write(a.c, C1, { rating: 4, body: 'Pretty good course.' })).body.review
    const r2 = (await write(b.c, C1, { rating: 2, body: 'Not great for me.' })).body.review
    const denied = await b.c.del(`/api/reviews/${r1.id}`)
    expect(denied.status).toBe(403)
    expect(denied.body.error.message).toBe('You can only delete your own reviews.')
    const own = await a.c.del(`/api/reviews/${r1.id}`)
    expect(own.status).toBe(200)
    expect(own.body.summary.count).toBe(1)
    const byAdmin = await admin.c.del(`/api/reviews/${r2.id}`)
    expect(byAdmin.body.summary).toEqual({ count: 0, average: null, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } })
    expect((await a.c.del(`/api/reviews/${r1.id}`)).status).toBe(404)
    expect((await a.c.del('/api/reviews/garbage')).status).toBe(404)
  })

  it('lists my reviews newest first', async () => {
    const { c } = await newUser(makeApp())
    await write(c, C1, { rating: 4, body: 'First review text.' })
    await new Promise((r) => setTimeout(r, 15))
    await write(c, C2, { rating: 3, body: 'Second review text.' })
    const res = await c.get('/api/me/reviews')
    expect(res.body.reviews.map((r) => r.courseId)).toEqual([C2, C1])
    expect(res.body.reviews[0].mine).toBe(true)
  })
})

const PAIDLESS = 'google-project-management'
