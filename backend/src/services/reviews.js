// Review DTOs, sorting and summaries (same rules as app/src/lib/reviews.js).
export const REVIEW_SORTS = Object.freeze(['newest', 'helpful', 'highest', 'lowest'])
export const MAX_TITLE = 100
export const MIN_BODY = 10
export const MAX_BODY = 2000

const iso = (d) => (d ? new Date(d).toISOString() : null)

export function toReviewDTO(r, viewer) {
  const viewerId = viewer ? String(viewer._id) : null
  const helpful = (r.helpful ?? []).map(String)
  return {
    id: String(r._id),
    courseId: r.courseId,
    userId: String(r.userId),
    userName: r.userName,
    rating: r.rating,
    title: r.title ?? '',
    body: r.body,
    helpfulCount: helpful.length,
    helpfulByMe: viewerId ? helpful.includes(viewerId) : false,
    mine: viewerId ? String(r.userId) === viewerId : false,
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt ?? r.createdAt),
  }
}

const time = (d) => (d ? new Date(d).getTime() : 0)
const newest = (a, b) => time(b.createdAt) - time(a.createdAt) || String(a._id).localeCompare(String(b._id))
const SORTERS = {
  newest,
  helpful: (a, b) => (b.helpful?.length ?? 0) - (a.helpful?.length ?? 0) || newest(a, b),
  highest: (a, b) => b.rating - a.rating || newest(a, b),
  lowest: (a, b) => a.rating - b.rating || newest(a, b),
}

export function sortReviews(list, sort) {
  return [...list].sort(SORTERS[REVIEW_SORTS.includes(sort) ? sort : 'newest'])
}

export function summarize(list) {
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  for (const r of list) distribution[r.rating]++
  const average = list.length ? Math.round((list.reduce((s, r) => s + r.rating, 0) / list.length) * 10) / 10 : null
  return { count: list.length, average, distribution }
}
