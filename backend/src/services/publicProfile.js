// Public profile payload, computed on the server. Same shape and limits as
// buildPublicProfile() in app/src/lib/publicProfile.js:
// { v: 1, name, headline, bio, memberSince, completed, inProgress, paths, skills, reviews }
import { Review } from '../models/Review.js'
import { SHOW_KEYS } from '../models/User.js'
import { getPathProgress } from './catalog.js'

export const MAX_HEADLINE = 80
export const MAX_BIO = 300
export const USERNAME_RE = /^[a-z0-9-]{3,30}$/
const MAX_NAME = 80
const MAX_COMPLETED = 60
const MAX_IN_PROGRESS = 30
const MAX_PATHS = 12
const MAX_SKILLS = 12
const MAX_REVIEWS = 12

/** The settings object returned to the owner: { username, enabled, headline, bio, show }. */
export function toPublicProfileDTO(pp) {
  const show = {}
  for (const k of SHOW_KEYS) show[k] = pp?.show?.[k] !== false
  return {
    username: pp?.username ?? null,
    enabled: pp?.enabled === true,
    headline: pp?.headline ?? '',
    bio: pp?.bio ?? '',
    show,
  }
}

function memberSince(createdAt) {
  const d = new Date(createdAt)
  if (Number.isNaN(d.getTime())) return null
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** Port of getUserSkills in app/src/lib/skillGap.js: skills of completed courses, most frequent first. */
export function getUserSkills(progressMap, catalog) {
  const counts = new Map()
  for (const [courseId, entry] of Object.entries(progressMap)) {
    if (entry?.status !== 'completed') continue
    const course = catalog.getCourse(courseId)
    if (!course) continue
    for (const s of course.skills) counts.set(s, (counts.get(s) || 0) + 1)
  }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([s]) => s)
}

const mapEntries = (m) => (m instanceof Map ? [...m.entries()] : Object.entries(m ?? {}))

/** Progress of existing courses as a plain { courseId: { status, updatedAt } } map. */
export function progressMapOf(user, catalog) {
  const out = {}
  for (const [id, e] of mapEntries(user.progress)) {
    if (catalog.getCourse(id)) out[id] = { status: e.status, updatedAt: e.updatedAt ?? null }
  }
  return out
}

export async function buildProfilePayload(user, catalog) {
  const settings = toPublicProfileDTO(user.publicProfile)
  const show = settings.show
  const progress = progressMapOf(user, catalog)
  const ids = Object.keys(progress).sort((a, b) => String(progress[b].updatedAt ?? '').localeCompare(String(progress[a].updatedAt ?? '')))
  const withStatus = (status) => ids.filter((id) => progress[id].status === status)

  let reviews = []
  if (show.reviews) {
    const list = await Review.find({ userId: user._id }).sort({ createdAt: -1, _id: 1 }).lean()
    reviews = list
      .filter((r) => catalog.getCourse(r.courseId))
      .slice(0, MAX_REVIEWS)
      .map((r) => ({ courseId: r.courseId, rating: r.rating, title: r.title ?? '' }))
  }

  return {
    v: 1,
    name: String(user.name).slice(0, MAX_NAME),
    headline: settings.headline,
    bio: settings.bio,
    memberSince: memberSince(user.createdAt),
    completed: show.completed ? withStatus('completed').slice(0, MAX_COMPLETED) : [],
    inProgress: show.inProgress ? withStatus('in-progress').slice(0, MAX_IN_PROGRESS) : [],
    paths: show.paths
      ? catalog
          .getPaths()
          .map((p) => ({ id: p.id, ...getPathProgress(p, progress) }))
          .filter((p) => p.completed > 0 || p.inProgress > 0)
          .sort((a, b) => b.percent - a.percent)
          .slice(0, MAX_PATHS)
          .map(({ id, percent }) => ({ id, percent }))
      : [],
    skills: show.skills ? getUserSkills(progress, catalog).slice(0, MAX_SKILLS) : [],
    reviews,
  }
}
