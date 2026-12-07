// Course reviews (API.md section 4, "Reviews").
import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { Review } from '../models/Review.js'
import { badRequest, forbidden, notFound, parseBody } from '../middleware/errors.js'
import { MAX_BODY, MAX_TITLE, MIN_BODY, REVIEW_SORTS, sortReviews, summarize, toReviewDTO } from '../services/reviews.js'
import { requireCourse, requireObjectBody } from '../services/validators.js'

const RATING_MSG = 'Please choose a rating from 1 to 5 stars.'
const reviewSchema = z.object({
  rating: z.number({ error: RATING_MSG }).int(RATING_MSG).min(1, RATING_MSG).max(5, RATING_MSG),
  title: z
    .string({ error: 'The title must be text.' })
    .trim()
    .max(MAX_TITLE, `Please keep the title to ${MAX_TITLE} characters or fewer.`)
    .optional()
    .default(''),
  body: z
    .string({ error: `Please write at least ${MIN_BODY} characters about the course.` })
    .trim()
    .min(MIN_BODY, `Please write at least ${MIN_BODY} characters about the course.`)
    .max(MAX_BODY, `Please keep your review to ${MAX_BODY} characters or fewer.`),
})

async function courseSummary(courseId) {
  return summarize(await Review.find({ courseId }, { rating: 1 }).lean())
}

async function findReview(id) {
  const review = mongoose.isValidObjectId(id) ? await Review.findById(id) : null
  if (!review) throw notFound('This review no longer exists.')
  return review
}

export function reviewRoutes({ catalog, auth }) {
  const router = Router()

  router.get('/courses/:courseId/reviews', auth.optionalUser, async (req, res) => {
    const { id } = requireCourse(catalog, req.params.courseId)
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'newest'
    if (!REVIEW_SORTS.includes(sort)) {
      throw badRequest(`Unknown sort. Use one of: ${REVIEW_SORTS.join(', ')}.`, { sort: `Use one of: ${REVIEW_SORTS.join(', ')}.` })
    }
    const list = await Review.find({ courseId: id }).lean()
    res.set('Cache-Control', 'no-store')
    res.json({ reviews: sortReviews(list, sort).map((r) => toReviewDTO(r, req.user)), summary: summarize(list) })
  })

  router.put('/courses/:courseId/reviews/mine', auth.requireUser, async (req, res) => {
    const { id } = requireCourse(catalog, req.params.courseId)
    const { rating, title, body } = parseBody(reviewSchema, requireObjectBody(req.body))
    const filter = { courseId: id, userId: req.user._id }
    const update = { $set: { userName: req.user.name, rating, title, body }, $setOnInsert: { helpful: [] } }
    let review
    try {
      review = await Review.findOneAndUpdate(filter, update, { new: true, upsert: true, runValidators: true })
    } catch (err) {
      // Two saves at once both tried to insert: the second one updates instead.
      if (err?.code !== 11000) throw err
      review = await Review.findOneAndUpdate(filter, update, { new: true, runValidators: true })
    }
    res.json({ review: toReviewDTO(review, req.user), summary: await courseSummary(id) })
  })

  router.delete('/reviews/:id', auth.requireUser, async (req, res) => {
    const review = await findReview(req.params.id)
    if (String(review.userId) !== String(req.user._id) && req.user.role !== 'admin') {
      throw forbidden('You can only delete your own reviews.')
    }
    await Review.deleteOne({ _id: review._id })
    res.json({ summary: await courseSummary(review.courseId) })
  })

  router.post('/reviews/:id/helpful', auth.requireUser, async (req, res) => {
    const review = await findReview(req.params.id)
    const me = req.user._id
    if (String(review.userId) === String(me)) throw badRequest("You can't mark your own review as helpful.")
    const already = review.helpful.some((u) => String(u) === String(me))
    const next = await Review.findByIdAndUpdate(review._id, already ? { $pull: { helpful: me } } : { $addToSet: { helpful: me } }, {
      new: true,
      timestamps: false,
    })
    if (!next) throw notFound('This review no longer exists.')
    res.json({ helpfulCount: next.helpful.length, helpfulByMe: next.helpful.some((u) => String(u) === String(me)) })
  })

  return router
}
