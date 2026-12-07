import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installMemoryStorage } from './test-utils.js'

const storage = installMemoryStorage()
const auth = await import('./auth.js')
const reviews = await import('./reviews.js')
const { getAllCourses } = await import('./courses.js')

const [c1, c2] = getAllCourses().map((c) => c.id)
const BODY = 'A clear and practical course.'

beforeEach(async () => {
  vi.restoreAllMocks()
  await auth.logOut()
  storage.clear()
})

const signUp = (name) => auth.signUp({ name, email: `${name.toLowerCase()}@x.io`, password: 'secret1' })

describe('reviews', () => {
  it('starts empty and guests cannot write', () => {
    expect(reviews.getReviews(c1)).toEqual([])
    expect(reviews.getReviewSummary(c1)).toEqual({ count: 0, average: null, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } })
    expect(reviews.getMyReview(c1)).toBeNull()
    expect(() => reviews.saveReview(c1, { rating: 5, body: BODY })).toThrow('Please log in to write a review')
  })

  it('validates input with friendly messages', async () => {
    await signUp('A')
    expect(() => reviews.saveReview(c1, { rating: 0, body: BODY })).toThrow('Please choose a rating from 1 to 5 stars.')
    expect(() => reviews.saveReview(c1, { rating: 4.5, body: BODY })).toThrow(/rating/)
    expect(() => reviews.saveReview(c1, { rating: 4, body: 'short' })).toThrow(/at least 10 characters/)
    expect(() => reviews.saveReview(c1, { rating: 4, body: 'x'.repeat(2001) })).toThrow(/2000 characters/)
    expect(() => reviews.saveReview(c1, { rating: 4, title: 'x'.repeat(101), body: BODY })).toThrow(/100 characters/)
    expect(() => reviews.saveReview('no-such-course', { rating: 4, body: BODY })).toThrow()
  })

  it('upserts one review per user per course, with a userName snapshot', async () => {
    const a = await signUp('Asha')
    const r1 = reviews.saveReview(c1, { rating: 4, title: ' Good ', body: `  ${BODY}  ` })
    expect(r1).toMatchObject({ courseId: c1, userId: a.id, userName: 'Asha', rating: 4, title: 'Good', body: BODY, helpful: [] })
    const r2 = reviews.saveReview(c1, { rating: 2, title: 'Changed my mind', body: BODY })
    expect(r2.id).toBe(r1.id)
    expect(r2.createdAt).toBe(r1.createdAt)
    expect(reviews.getReviews(c1)).toHaveLength(1)
    expect(reviews.getMyReview(c1).rating).toBe(2)
    expect(JSON.parse(storage.getItem('linkbery.reviews'))).toHaveLength(1)
  })

  it('summarises, sorts and keeps stable references', async () => {
    await signUp('A')
    reviews.saveReview(c1, { rating: 5, body: BODY })
    const b = await signUp('B')
    reviews.saveReview(c1, { rating: 2, body: BODY })
    await signUp('C')
    reviews.saveReview(c1, { rating: 4, body: BODY })
    reviews.saveReview(c2, { rating: 1, body: BODY })

    const s = reviews.getReviewSummary(c1)
    expect(s).toEqual({ count: 3, average: 3.7, distribution: { 1: 0, 2: 1, 3: 0, 4: 1, 5: 1 } })
    expect(reviews.getReviewSummary(c1)).toBe(s)

    const list = reviews.getReviews(c1, { sort: 'highest' })
    expect(list.map((r) => r.rating)).toEqual([5, 4, 2])
    expect(reviews.getReviews(c1, { sort: 'highest' })).toBe(list)
    expect(reviews.getReviews(c1, { sort: 'lowest' }).map((r) => r.rating)).toEqual([2, 4, 5])

    // C marks B's review helpful; it moves to the top of "helpful".
    const bReview = list.find((r) => r.userId === b.id)
    expect(reviews.toggleHelpful(bReview.id)).toBe(true)
    expect(reviews.getReviews(c1)).not.toBe(list)
    expect(reviews.getReviews(c1, { sort: 'helpful' })[0].id).toBe(bReview.id)
    expect(reviews.toggleHelpful(bReview.id)).toBe(false)
    expect(() => reviews.toggleHelpful(reviews.getMyReview(c1).id)).toThrow("You can't mark your own review as helpful.")
  })

  it('deletes only your own reviews', async () => {
    await signUp('A')
    const mine = reviews.saveReview(c1, { rating: 5, body: BODY })
    await signUp('B')
    expect(() => reviews.deleteReview(mine.id)).toThrow('You can only delete your own reviews.')
    await auth.logIn({ email: 'a@x.io', password: 'secret1' })
    reviews.deleteReview(mine.id)
    expect(reviews.getReviews(c1)).toEqual([])
  })

  it('lists reviews by user and notifies on change and user switch', async () => {
    const listener = vi.fn()
    const unsub = reviews.subscribeReviews(listener)
    const a = await signUp('A')
    expect(listener).toHaveBeenCalled()
    reviews.saveReview(c1, { rating: 5, body: BODY })
    reviews.saveReview(c2, { rating: 3, body: BODY })
    expect(reviews.getReviewsByUser().map((r) => r.courseId).sort()).toEqual([c1, c2].sort())
    expect(reviews.getReviewsByUser()).toBe(reviews.getReviewsByUser(a.id))
    await auth.logOut()
    expect(reviews.getReviewsByUser()).toEqual([])
    expect(reviews.getReviewsByUser(a.id)).toHaveLength(2)
    unsub()
  })

  it('ignores corrupt storage and warns for unknown option keys', () => {
    storage.setItem('linkbery.reviews', JSON.stringify([{ id: 'x', courseId: c1, userId: 'u', rating: 9, body: BODY }, 'junk']))
    expect(reviews.getReviews(c1)).toEqual([])
    storage.setItem('linkbery.reviews', '{not json')
    expect(reviews.getReviews(c1)).toEqual([])
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    reviews.getReviews(c1, { order: 'newest' })
    expect(warn.mock.calls[0][0]).toMatch(/getReviews.*"order"/)
  })
})
