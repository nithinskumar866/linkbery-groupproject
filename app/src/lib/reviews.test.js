import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeServer } from './test-utils.js'

const auth = await import('./auth.js')
const session = await import('./session.js')
const reviews = await import('./reviews.js')
const { getAllCourses } = await import('./courses.js')

const [c1, c2] = getAllCourses().map((c) => c.id)
const BODY = 'A clear and practical course.'
let server

beforeEach(() => {
  vi.restoreAllMocks()
  session.resetSession()
  server = installFakeServer()
})
afterEach(() => vi.unstubAllGlobals())

const signUp = (name) => auth.signUp({ name, email: `${name.toLowerCase()}@x.io`, password: 'password1' })
const logInAs = async (name) => {
  await auth.logOut()
  await auth.logIn({ email: `${name.toLowerCase()}@x.io`, password: 'password1' })
}

describe('reviews', () => {
  it('starts empty and guests cannot write', async () => {
    expect(reviews.getReviews(c1)).toEqual([])
    expect(reviews.getReviewsState(c1).status).toBe('idle')
    expect(reviews.getReviewSummary(c1)).toEqual({ count: 0, average: null, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } })
    expect(reviews.getMyReview(c1)).toBeNull()
    await expect(reviews.saveReview(c1, { rating: 5, body: BODY })).rejects.toThrow('Please log in to write a review')
  })

  it('loads per course with a loading state and caches per sort', async () => {
    const listener = vi.fn()
    const unsub = reviews.subscribeReviews(listener)
    const loading = reviews.loadReviews(c1)
    expect(reviews.getReviewsState(c1).status).toBe('loading')
    await loading
    const ready = reviews.getReviewsState(c1)
    expect(ready).toMatchObject({ status: 'ready', reviews: [], error: null })
    expect(reviews.getReviewsState(c1)).toBe(ready)
    expect(listener).toHaveBeenCalledTimes(2)

    await reviews.loadReviews(c1) // cached: no new request
    expect(server.requests.filter((r) => r.path.startsWith(`/api/courses/${c1}/reviews`))).toHaveLength(1)
    await reviews.loadReviews(c1, { sort: 'helpful' })
    expect(server.requests.at(-1).path).toBe(`/api/courses/${c1}/reviews?sort=helpful`)
    unsub()
  })

  it('keeps errors in the state instead of rejecting', async () => {
    server.down = true
    await expect(reviews.loadReviews(c2)).resolves.toMatchObject({ status: 'error' })
    expect(reviews.getReviewsState(c2).error).toMatch(/Can’t reach Linkbery/)
    server.down = false
    await reviews.loadReviews(c2) // an error is retried
    expect(reviews.getReviewsState(c2).status).toBe('ready')
  })

  it('validates input with friendly messages', async () => {
    await signUp('A')
    await expect(reviews.saveReview(c1, { rating: 0, body: BODY })).rejects.toThrow('Please choose a rating from 1 to 5 stars.')
    await expect(reviews.saveReview(c1, { rating: 3, body: 'short' })).rejects.toThrow('Please write at least 10 characters about the course.')
    await expect(reviews.saveReview(c1, { rating: 3, title: 'x'.repeat(101), body: BODY })).rejects.toThrow(/100 characters/)
    await expect(reviews.saveReview('no-such-course', { rating: 3, body: BODY })).rejects.toThrow('This course no longer exists.')
  })

  it('posts, updates, sorts, marks helpful and deletes', async () => {
    await signUp('A')
    await reviews.loadReviews(c1)
    const mine = await reviews.saveReview(c1, { rating: 4, title: ' Good ', body: BODY })
    expect(mine).toMatchObject({ courseId: c1, rating: 4, title: 'Good', mine: true, helpfulCount: 0 })
    expect(reviews.getReviews(c1)).toEqual([mine])
    expect(reviews.getMyReview(c1)).toEqual(mine)
    expect(reviews.getReviewSummary(c1)).toMatchObject({ count: 1, average: 4 })

    await signUp('B')
    await reviews.loadReviews(c1)
    expect(reviews.getMyReview(c1)).toBeNull()
    await reviews.saveReview(c1, { rating: 2, body: BODY })
    expect(reviews.getReviewSummary(c1)).toMatchObject({ count: 2, average: 3 })
    expect(reviews.getReviews(c1).map((r) => r.rating)).toHaveLength(2)

    // Helpful is optimistic and rolls back on an error.
    const theirs = reviews.getReviews(c1).find((r) => !r.mine)
    server.hold()
    const pending = reviews.toggleHelpful(theirs.id)
    expect(reviews.getReviews(c1).find((r) => r.id === theirs.id)).toMatchObject({ helpfulByMe: true, helpfulCount: 1 })
    server.failNext(500, 'INTERNAL', 'Boom')
    server.release()
    await expect(pending).rejects.toThrow('Boom')
    expect(reviews.getReviews(c1).find((r) => r.id === theirs.id)).toMatchObject({ helpfulByMe: false, helpfulCount: 0 })
    await expect(reviews.toggleHelpful(theirs.id)).resolves.toBe(true)

    await reviews.loadReviews(c1, { sort: 'helpful' })
    expect(reviews.getReviews(c1, { sort: 'helpful' })[0].id).toBe(theirs.id)
    const own = reviews.getMyReview(c1)
    await expect(reviews.toggleHelpful(own.id)).rejects.toThrow(/your own review/)

    await reviews.deleteReview(own.id)
    expect(reviews.getMyReview(c1)).toBeNull()
    expect(reviews.getReviewSummary(c1)).toMatchObject({ count: 1, average: 4 })
    expect(reviews.getReviews(c1, { sort: 'helpful' }).some((r) => r.id === own.id)).toBe(false)
  })

  it('lists my reviews and starts over when the account changes', async () => {
    await signUp('A')
    await reviews.saveReview(c1, { rating: 5, body: BODY })
    await reviews.saveReview(c2, { rating: 3, body: BODY })
    await reviews.loadMyReviews()
    expect(reviews.getReviewsByUser().map((r) => r.courseId).sort()).toEqual([c1, c2].sort())
    const list = reviews.getReviewsByUser()
    expect(reviews.getReviewsByUser()).toBe(list)

    const listener = vi.fn()
    const unsub = reviews.subscribeReviews(listener)
    await auth.logOut()
    expect(listener).toHaveBeenCalled()
    expect(reviews.getReviewsByUser()).toEqual([])
    expect(reviews.getReviewsState(c1).status).toBe('idle')
    await logInAs('A')
    await reviews.loadMyReviews()
    expect(reviews.getReviewsByUser()).toHaveLength(2)
    unsub()
  })
})
