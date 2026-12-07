// Student reviews (CONTRACT.md section 17). One device-wide store shared by all
// accounts on this browser: localStorage "linkbery.reviews" = Review[].
// There are no seed reviews: everything here was written by a user.
import { getCurrentUser, subscribeAuth } from './auth.js'
import { getCourseById } from './courses.js'
import { isObject, newId, onStorageKey, parseJson, readRaw, warnUnknownKeys, writeRaw } from './userStore.js'

const KEY = 'linkbery.reviews'
export const REVIEW_SORTS = Object.freeze(['newest', 'helpful', 'highest', 'lowest'])
export const MAX_TITLE = 100
export const MIN_BODY = 10
export const MAX_BODY = 2000
const EMPTY = Object.freeze([])
const GET_KEYS = ['sort']

function cleanReview(r) {
  if (!isObject(r)) return null
  const ok =
    typeof r.id === 'string' && r.id &&
    typeof r.courseId === 'string' && getCourseById(r.courseId) &&
    typeof r.userId === 'string' && r.userId &&
    Number.isInteger(r.rating) && r.rating >= 1 && r.rating <= 5 &&
    typeof r.body === 'string' && r.body.trim()
  if (!ok) return null
  return {
    id: r.id,
    courseId: r.courseId,
    userId: r.userId,
    userName: typeof r.userName === 'string' && r.userName.trim() ? r.userName : 'Linkbery learner',
    rating: r.rating,
    title: typeof r.title === 'string' ? r.title.slice(0, MAX_TITLE) : '',
    body: r.body.slice(0, MAX_BODY),
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : '',
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : (typeof r.createdAt === 'string' ? r.createdAt : ''),
    helpful: Array.isArray(r.helpful) ? [...new Set(r.helpful.filter((x) => typeof x === 'string' && x !== r.userId))] : [],
  }
}

// --- Snapshot of the whole store, plus caches derived from it ------------------
let snapRaw
let snapAll = EMPTY
let cache = new Map()

function all() {
  const raw = readRaw(KEY)
  if (raw === snapRaw) return snapAll
  const data = parseJson(raw)
  const seen = new Set()
  const list = []
  for (const r of Array.isArray(data) ? data : []) {
    const clean = cleanReview(r)
    // One review per user per course: keep the first if storage has duplicates.
    const k = clean && `${clean.userId}|${clean.courseId}`
    if (!clean || seen.has(k) || seen.has(clean.id)) continue
    seen.add(k)
    seen.add(clean.id)
    list.push(clean)
  }
  snapRaw = raw
  snapAll = list.length ? list : EMPTY
  cache = new Map()
  return snapAll
}

/** Memoize a derived value per key until the stored data changes. */
function cached(key, compute) {
  all()
  if (!cache.has(key)) cache.set(key, compute())
  return cache.get(key)
}

const time = (s) => Date.parse(s) || 0
const newest = (a, b) => time(b.createdAt) - time(a.createdAt) || a.id.localeCompare(b.id)
const SORTERS = {
  newest,
  helpful: (a, b) => b.helpful.length - a.helpful.length || newest(a, b),
  highest: (a, b) => b.rating - a.rating || newest(a, b),
  lowest: (a, b) => a.rating - b.rating || newest(a, b),
}

export function getReviews(courseId, options = {}) {
  warnUnknownKeys('getReviews', options, GET_KEYS)
  const sort = REVIEW_SORTS.includes(options?.sort) ? options.sort : 'newest'
  return cached(`list|${courseId}|${sort}`, () => {
    const list = all().filter((r) => r.courseId === courseId).sort(SORTERS[sort])
    return list.length ? list : EMPTY
  })
}

export function getReviewSummary(courseId) {
  return cached(`summary|${courseId}`, () => {
    const list = all().filter((r) => r.courseId === courseId)
    const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
    for (const r of list) distribution[r.rating]++
    const average = list.length ? Math.round((list.reduce((s, r) => s + r.rating, 0) / list.length) * 10) / 10 : null
    return { count: list.length, average, distribution }
  })
}

export function getMyReview(courseId) {
  const user = getCurrentUser()
  if (!user) return null
  return all().find((r) => r.userId === user.id && r.courseId === courseId) ?? null
}

export function getReviewsByUser(userId) {
  const id = userId ?? getCurrentUser()?.id
  if (!id) return EMPTY
  return cached(`user|${id}`, () => {
    const list = all().filter((r) => r.userId === id).sort(newest)
    return list.length ? list : EMPTY
  })
}

// --- Writes ---------------------------------------------------------------------
const listeners = new Set()
function emit() {
  const list = all()
  for (const l of [...listeners]) {
    try {
      l(list)
    } catch (err) {
      console.error(err)
    }
  }
}

function write(list) {
  writeRaw(KEY, JSON.stringify(list), 'Could not save your review in this browser.')
  emit()
}

function requireUser(message) {
  const user = getCurrentUser()
  if (!user) throw new Error(message)
  return user
}

export function saveReview(courseId, { rating, title = '', body } = {}) {
  const user = requireUser('Please log in to write a review')
  if (!getCourseById(courseId)) throw new Error('This course no longer exists.')
  const stars = Number(rating)
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new Error('Please choose a rating from 1 to 5 stars.')
  const cleanTitle = String(title ?? '').trim()
  if (cleanTitle.length > MAX_TITLE) throw new Error(`Please keep the title to ${MAX_TITLE} characters or fewer.`)
  const cleanBody = String(body ?? '').trim()
  if (cleanBody.length < MIN_BODY) throw new Error(`Please write at least ${MIN_BODY} characters about the course.`)
  if (cleanBody.length > MAX_BODY) throw new Error(`Please keep your review to ${MAX_BODY} characters or fewer.`)

  const now = new Date().toISOString()
  const list = all()
  const existing = list.find((r) => r.userId === user.id && r.courseId === courseId)
  const review = existing
    ? { ...existing, userName: user.name, rating: stars, title: cleanTitle, body: cleanBody, updatedAt: now }
    : { id: newId('review'), courseId, userId: user.id, userName: user.name, rating: stars, title: cleanTitle, body: cleanBody, createdAt: now, updatedAt: now, helpful: [] }
  write(existing ? list.map((r) => (r === existing ? review : r)) : [...list, review])
  return getMyReview(courseId) ?? review
}

export function deleteReview(reviewId) {
  const user = requireUser('Please log in to delete your review')
  const list = all()
  const review = list.find((r) => r.id === reviewId)
  if (!review) return
  if (review.userId !== user.id) throw new Error('You can only delete your own reviews.')
  write(list.filter((r) => r !== review))
}

export function toggleHelpful(reviewId) {
  const user = requireUser('Please log in to mark reviews as helpful')
  const list = all()
  const review = list.find((r) => r.id === reviewId)
  if (!review) throw new Error('This review no longer exists.')
  if (review.userId === user.id) throw new Error("You can't mark your own review as helpful.")
  const nowHelpful = !review.helpful.includes(user.id)
  const helpful = nowHelpful ? [...review.helpful, user.id] : review.helpful.filter((id) => id !== user.id)
  write(list.map((r) => (r === review ? { ...r, helpful } : r)))
  return nowHelpful
}

// Listeners also fire when the logged-in user changes, because getMyReview and
// getReviewsByUser() depend on who is logged in.
export function subscribeReviews(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

let lastUserId = getCurrentUser()?.id ?? null
subscribeAuth((user) => {
  const id = user?.id ?? null
  if (id === lastUserId) return
  lastUserId = id
  emit()
})

onStorageKey((k) => k === KEY, emit)
