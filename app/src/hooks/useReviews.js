import { useCallback, useSyncExternalStore } from 'react'
import * as r from '../lib/reviews.js'

// All three values are stable references between changes (see lib/reviews.js).
// The store also notifies when the logged-in user changes, so myReview follows it.
export function useReviews(courseId, { sort = 'newest' } = {}) {
  const getList = useCallback(() => r.getReviews(courseId, { sort }), [courseId, sort])
  const getSummary = useCallback(() => r.getReviewSummary(courseId), [courseId])
  const getMine = useCallback(() => r.getMyReview(courseId), [courseId])
  const reviews = useSyncExternalStore(r.subscribeReviews, getList, getList)
  const summary = useSyncExternalStore(r.subscribeReviews, getSummary, getSummary)
  const myReview = useSyncExternalStore(r.subscribeReviews, getMine, getMine)
  const saveReview = useCallback((input) => r.saveReview(courseId, input), [courseId])
  return { reviews, summary, myReview, saveReview, deleteReview: r.deleteReview, toggleHelpful: r.toggleHelpful }
}
