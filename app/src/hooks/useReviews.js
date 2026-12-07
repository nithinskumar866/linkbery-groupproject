import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import * as auth from '../lib/auth.js'
import * as r from '../lib/reviews.js'

// Reviews of one course, fetched from the server and cached per course and sort.
// reviews / summary are stable between changes; loading is true until the
// first answer for this course and sort arrives. Writes return Promises.
export function useReviews(courseId, { sort = 'newest' } = {}) {
  const user = useSyncExternalStore(auth.subscribeAuth, auth.getCurrentUser, auth.getCurrentUser)
  const getState = useCallback(() => r.getReviewsState(courseId, { sort }), [courseId, sort])
  const getSummary = useCallback(() => r.getReviewSummary(courseId), [courseId])
  const state = useSyncExternalStore(r.subscribeReviews, getState, getState)
  const summary = useSyncExternalStore(r.subscribeReviews, getSummary, getSummary)
  const userId = user?.id ?? null

  useEffect(() => {
    if (courseId) r.loadReviews(courseId, { sort })
  }, [courseId, sort, userId])

  const myReview = useMemo(() => state.reviews.find((x) => x.mine) ?? null, [state.reviews])
  const saveReview = useCallback((input) => r.saveReview(courseId, input), [courseId])
  const reload = useCallback(() => r.loadReviews(courseId, { sort, force: true }), [courseId, sort])

  return {
    reviews: state.reviews,
    summary,
    myReview,
    loading: state.status === 'idle' || (state.status === 'loading' && state.summary === null),
    error: state.status === 'error' ? state.error : null,
    reload,
    saveReview,
    deleteReview: r.deleteReview,
    toggleHelpful: r.toggleHelpful,
  }
}

/** The logged-in user's reviews (profile tab): { reviews, loading, error, reload }. */
export function useMyReviews() {
  const user = useSyncExternalStore(auth.subscribeAuth, auth.getCurrentUser, auth.getCurrentUser)
  const state = useSyncExternalStore(r.subscribeReviews, r.getMyReviewsState, r.getMyReviewsState)
  const userId = user?.id ?? null
  useEffect(() => {
    if (userId) r.loadMyReviews()
  }, [userId])
  const reload = useCallback(() => r.loadMyReviews({ force: true }), [])
  return {
    reviews: userId ? state.reviews : [],
    loading: Boolean(userId) && (state.status === 'idle' || state.status === 'loading'),
    error: state.status === 'error' ? state.error : null,
    reload,
  }
}
