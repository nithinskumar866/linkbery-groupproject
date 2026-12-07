// Student reviews (CONTRACT.md section 17), stored on the server and shared by
// everyone. Reads are fetched per course and cached per (course, sort); the
// getters stay synchronous and return stable references until the data changes.
//
// Review (ReviewDTO) = { id, courseId, userId, userName, rating, title, body,
//                        helpfulCount, helpfulByMe, mine, createdAt, updatedAt }
import { api, seg } from './api.js'
import { getCourseById } from './courses.js'
import { getGeneration, getUser, subscribeUser } from './session.js'
import { isObject, warnUnknownKeys } from './userStore.js'

export const REVIEW_SORTS = Object.freeze(['newest', 'helpful', 'highest', 'lowest'])
export const MAX_TITLE = 100
export const MIN_BODY = 10
export const MAX_BODY = 2000
const EMPTY = Object.freeze([])
const EMPTY_SUMMARY = Object.freeze({ count: 0, average: null, distribution: Object.freeze({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }) })
const GET_KEYS = ['sort']
const IDLE = Object.freeze({ status: 'idle', reviews: EMPTY, summary: null, error: null })

function cleanReview(r) {
  if (!isObject(r)) return null
  const id = typeof r.id === 'string' ? r.id : typeof r._id === 'string' ? r._id : null
  const rating = Number(r.rating)
  if (!id || typeof r.courseId !== 'string' || !Number.isInteger(rating) || rating < 1 || rating > 5) return null
  return {
    id,
    courseId: r.courseId,
    userId: typeof r.userId === 'string' ? r.userId : '',
    userName: typeof r.userName === 'string' && r.userName.trim() ? r.userName : 'Linkbery learner',
    rating,
    title: typeof r.title === 'string' ? r.title.slice(0, MAX_TITLE) : '',
    body: typeof r.body === 'string' ? r.body.slice(0, MAX_BODY) : '',
    helpfulCount: Math.max(0, Number.isFinite(Number(r.helpfulCount)) ? Math.round(Number(r.helpfulCount)) : 0),
    helpfulByMe: r.helpfulByMe === true,
    mine: r.mine === true,
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : '',
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : typeof r.createdAt === 'string' ? r.createdAt : '',
  }
}

const cleanList = (list) => {
  const out = Array.isArray(list) ? list.map(cleanReview).filter(Boolean) : []
  return out.length ? out : EMPTY
}

function cleanSummary(s) {
  if (!isObject(s)) return null
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  if (isObject(s.distribution)) for (const k of [1, 2, 3, 4, 5]) distribution[k] = Math.max(0, Number(s.distribution[k]) || 0)
  const count = Math.max(0, Number(s.count) || 0)
  const average = count && Number.isFinite(Number(s.average)) && s.average !== null ? Math.round(Number(s.average) * 10) / 10 : null
  return { count, average, distribution }
}

const time = (s) => Date.parse(s) || 0
const newest = (a, b) => time(b.createdAt) - time(a.createdAt) || a.id.localeCompare(b.id)
const SORTERS = {
  newest,
  helpful: (a, b) => b.helpfulCount - a.helpfulCount || newest(a, b),
  highest: (a, b) => b.rating - a.rating || newest(a, b),
  lowest: (a, b) => a.rating - b.rating || newest(a, b),
}

// --- Cache ---------------------------------------------------------------------------
// lists: "<courseId>|<sort>" -> { status: idle|loading|ready|error, reviews, summary, error }
let lists = new Map()
let inflight = new Map()
let summaries = new Map() // courseId -> summary (latest seen)
let mine = { status: 'idle', reviews: EMPTY, error: null }
let mineRequest = null

const listeners = new Set()
function emit() {
  for (const l of [...listeners]) {
    try {
      l()
    } catch (err) {
      console.error(err)
    }
  }
}

const sortOf = (options) => (REVIEW_SORTS.includes(options?.sort) ? options.sort : 'newest')
const keyOf = (courseId, sort) => `${courseId}|${sort}`

/** { status, reviews, summary, error } for a course and sort (stable until it changes). */
export function getReviewsState(courseId, options = {}) {
  return lists.get(keyOf(courseId, sortOf(options))) ?? IDLE
}

export function getReviews(courseId, options = {}) {
  warnUnknownKeys('getReviews', options, GET_KEYS)
  return getReviewsState(courseId, options).reviews
}

export function getReviewSummary(courseId) {
  return summaries.get(courseId) ?? EMPTY_SUMMARY
}

export function getMyReview(courseId) {
  if (!getUser()) return null
  for (const [key, entry] of lists) {
    if (!key.startsWith(`${courseId}|`)) continue
    const found = entry.reviews.find((r) => r.mine)
    if (found) return found
  }
  return mine.reviews.find((r) => r.courseId === courseId) ?? null
}

/**
 * Fetch the reviews of a course (once per course and sort unless `force`).
 * Never rejects: errors are kept in the state for the UI.
 */
export function loadReviews(courseId, { sort, force = false } = {}) {
  const s = sortOf({ sort })
  const key = keyOf(courseId, s)
  const current = lists.get(key)
  if (!force && current && current.status !== 'error') return inflight.get(key) ?? Promise.resolve(current)
  if (inflight.has(key)) return inflight.get(key)
  const generation = getGeneration()
  lists.set(key, { status: 'loading', reviews: current?.reviews ?? EMPTY, summary: current?.summary ?? null, error: null })
  emit()
  const request = api(`/api/courses/${seg(courseId)}/reviews?sort=${s}`)
    .then(
      (res) => {
        const summary = cleanSummary(res?.summary)
        if (summary) summaries.set(courseId, summary)
        return { status: 'ready', reviews: cleanList(res?.reviews), summary, error: null }
      },
      (err) => ({ status: 'error', reviews: current?.reviews ?? EMPTY, summary: current?.summary ?? null, error: err?.message || 'Could not load reviews.' }),
    )
    .then((entry) => {
      if (inflight.get(key) === request) inflight.delete(key)
      if (generation !== getGeneration()) return entry
      lists.set(key, entry)
      emit()
      return entry
    })
  inflight.set(key, request)
  return request
}

// --- Local patches after a write ----------------------------------------------------
function patchCourse(courseId, update, summary) {
  for (const [key, entry] of lists) {
    if (!key.startsWith(`${courseId}|`)) continue
    const sort = key.slice(courseId.length + 1)
    const next = update(entry.reviews)
    if (next === entry.reviews && !summary) continue
    const sorted = next === entry.reviews ? next : next.length ? [...next].sort(SORTERS[sort] ?? newest) : EMPTY
    lists.set(key, { ...entry, reviews: sorted, summary: summary ?? entry.summary })
  }
  if (summary) summaries.set(courseId, summary)
}

function patchMine(update) {
  if (mine.status !== 'ready') return
  const next = update(mine.reviews)
  if (next !== mine.reviews) mine = { ...mine, reviews: next.length ? [...next].sort(newest) : EMPTY }
}

const replaceOrAdd = (review) => (list) => [...list.filter((r) => r.id !== review.id), review]
const without = (id) => (list) => (list.some((r) => r.id === id) ? list.filter((r) => r.id !== id) : list)

function findReview(reviewId) {
  for (const entry of lists.values()) {
    const found = entry.reviews.find((r) => r.id === reviewId)
    if (found) return found
  }
  return mine.reviews.find((r) => r.id === reviewId) ?? null
}

function requireUser(message) {
  const user = getUser()
  if (!user) throw new Error(message)
  return user
}

// --- Writes ---------------------------------------------------------------------------
/** Create or update your review. Resolves to the saved review. */
export async function saveReview(courseId, { rating, title = '', body } = {}) {
  requireUser('Please log in to write a review')
  if (!getCourseById(courseId)) throw new Error('This course no longer exists.')
  const stars = Number(rating)
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new Error('Please choose a rating from 1 to 5 stars.')
  const cleanTitle = String(title ?? '').trim()
  if (cleanTitle.length > MAX_TITLE) throw new Error(`Please keep the title to ${MAX_TITLE} characters or fewer.`)
  const cleanBody = String(body ?? '').trim()
  if (cleanBody.length < MIN_BODY) throw new Error(`Please write at least ${MIN_BODY} characters about the course.`)
  if (cleanBody.length > MAX_BODY) throw new Error(`Please keep your review to ${MAX_BODY} characters or fewer.`)

  const res = await api(`/api/courses/${seg(courseId)}/reviews/mine`, {
    method: 'PUT',
    body: { rating: stars, title: cleanTitle, body: cleanBody },
  })
  const review = cleanReview({ ...res?.review, mine: true })
  if (!review) throw new Error('Your review was saved, but it could not be shown. Reload the page to see it.')
  patchCourse(courseId, replaceOrAdd(review), cleanSummary(res?.summary))
  patchMine(replaceOrAdd(review))
  emit()
  return review
}

/** Delete one of your reviews (admins may delete any). */
export async function deleteReview(reviewId) {
  requireUser('Please log in to delete your review')
  const review = findReview(reviewId)
  const res = await api(`/api/reviews/${seg(reviewId)}`, { method: 'DELETE' })
  const summary = cleanSummary(res?.summary)
  if (review) patchCourse(review.courseId, without(reviewId), summary)
  else for (const [key, entry] of lists) lists.set(key, { ...entry, reviews: without(reviewId)(entry.reviews) })
  patchMine(without(reviewId))
  emit()
}

/** Toggle "helpful" on someone else's review. Optimistic; resolves to the new state. */
export async function toggleHelpful(reviewId) {
  requireUser('Please log in to mark reviews as helpful')
  const review = findReview(reviewId)
  if (!review) throw new Error('This review no longer exists.')
  if (review.mine) throw new Error('You can’t mark your own review as helpful.')

  const setHelpful = (helpfulByMe, helpfulCount) => {
    const update = (list) =>
      list.some((r) => r.id === reviewId) ? list.map((r) => (r.id === reviewId ? { ...r, helpfulByMe, helpfulCount } : r)) : list
    patchCourse(review.courseId, update)
    emit()
  }
  const before = { by: review.helpfulByMe, count: review.helpfulCount }
  const generation = getGeneration()
  setHelpful(!before.by, Math.max(0, before.count + (before.by ? -1 : 1)))
  try {
    const res = await api(`/api/reviews/${seg(reviewId)}/helpful`, { method: 'POST' })
    if (generation === getGeneration() && typeof res?.helpfulByMe === 'boolean') {
      setHelpful(res.helpfulByMe, Math.max(0, Number(res.helpfulCount) || 0))
      return res.helpfulByMe
    }
    return !before.by
  } catch (err) {
    if (generation === getGeneration()) setHelpful(before.by, before.count)
    throw err
  }
}

// --- The current user's reviews (profile tab, public profile preview) ------------------
/** Stable list of the logged-in user's reviews, newest first (after loadMyReviews). */
export function getReviewsByUser() {
  return getUser() ? mine.reviews : EMPTY
}
export const getMyReviewsState = () => mine

export function loadMyReviews({ force = false } = {}) {
  if (!getUser()) return Promise.resolve(EMPTY)
  if (mineRequest) return mineRequest
  if (!force && mine.status === 'ready') return Promise.resolve(mine.reviews)
  const generation = getGeneration()
  mine = { ...mine, status: 'loading', error: null }
  emit()
  mineRequest = api('/api/me/reviews')
    .then(
      (res) => ({ status: 'ready', reviews: cleanList(res?.reviews).map((r) => (r.mine ? r : { ...r, mine: true })).sort(newest), error: null }),
      (err) => ({ status: 'error', reviews: mine.reviews, error: err?.message || 'Could not load your reviews.' }),
    )
    .then((next) => {
      mineRequest = null
      if (generation !== getGeneration()) return EMPTY
      mine = { ...next, reviews: next.reviews.length ? next.reviews : EMPTY }
      emit()
      return mine.reviews
    })
  return mineRequest
}

export function subscribeReviews(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// "mine" and "helpfulByMe" depend on who is logged in: start again on account change.
let lastUserId = getUser()?.id ?? null
subscribeUser((user) => {
  const id = user?.id ?? null
  if (id === lastUserId) return
  lastUserId = id
  lists = new Map()
  inflight = new Map()
  summaries = new Map()
  mine = { status: 'idle', reviews: EMPTY, error: null }
  mineRequest = null
  emit()
})
