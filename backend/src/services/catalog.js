// The course catalogue: bundled JSON from the app plus admin overrides stored in
// MongoDB. Merge rules match app/src/lib/overrides.js (mergeSection): edited
// records keep their position, added ones are appended, removed ids are dropped
// and invalid overrides are skipped. Paths lose steps whose course is gone,
// like app/src/lib/paths.js.
import bundledCourses from '../../../app/src/data/courses.json' with { type: 'json' }
import bundledPaths from '../../../app/src/data/paths.json' with { type: 'json' }
import { courseIssues, pathIssues } from '../../../app/src/lib/validation.js'
import { CatalogOverrides } from '../models/CatalogOverrides.js'
import { AppError } from '../middleware/errors.js'

export const ORIGINAL_COURSES = bundledCourses
export const ORIGINAL_PATHS = bundledPaths
export const ORIGINAL_COURSE_IDS = new Set(bundledCourses.map((c) => c.id))
export const ORIGINAL_PATH_IDS = new Set(bundledPaths.map((p) => p.id))

const DOC_ID = 'catalog'
const REFRESH_MS = 1000

export const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
export const emptyOverrides = () => ({ courses: { upsert: {}, removed: [] }, paths: { upsert: {}, removed: [] } })

const validCourse = (c) => courseIssues(c).length === 0
const validPath = (p) => pathIssues(p).length === 0

/** Same normalisation as overrides.js: drop entries whose key and id differ, dedupe removed ids. */
export function normalizeSection(section) {
  const upsert = {}
  const removed = []
  if (isObject(section)) {
    if (isObject(section.upsert)) {
      for (const [id, item] of Object.entries(section.upsert)) if (isObject(item) && item.id === id) upsert[id] = item
    }
    if (Array.isArray(section.removed)) {
      for (const id of section.removed) if (typeof id === 'string' && id && !removed.includes(id)) removed.push(id)
    }
  }
  return { upsert, removed }
}

export function normalizeOverrides(o) {
  return { courses: normalizeSection(o?.courses), paths: normalizeSection(o?.paths) }
}

/** Port of app/src/lib/overrides.js#mergeSection. */
export function mergeSection(original, section, isValid = () => true) {
  const { upsert, removed } = section ?? { upsert: {}, removed: [] }
  const removedSet = new Set(removed)
  const ok = (item) => {
    try {
      return Boolean(isValid(item))
    } catch {
      return false
    }
  }
  const originalIds = new Set()
  const out = []
  for (const item of original) {
    originalIds.add(item.id)
    if (removedSet.has(item.id)) continue
    const replacement = upsert[item.id]
    out.push(replacement && ok(replacement) ? replacement : item)
  }
  for (const [id, item] of Object.entries(upsert)) {
    if (originalIds.has(id) || removedSet.has(id)) continue
    if (ok(item)) out.push(item)
  }
  return out
}

/** Everything derived from one overrides object. */
export function buildState(overrides, version = 0) {
  const ov = normalizeOverrides(overrides)
  const courses = mergeSection(ORIGINAL_COURSES, ov.courses, validCourse)
  const courseById = new Map(courses.map((c) => [c.id, c]))
  const paths = mergeSection(ORIGINAL_PATHS, ov.paths, validPath).map((p) => ({
    ...p,
    steps: p.steps.filter((s) => courseById.has(s.courseId)),
  }))
  const pathById = new Map(paths.map((p) => [p.id, p]))
  // Every course/path the admin page lists (including removed ones).
  const knownCourseIds = new Set(ORIGINAL_COURSE_IDS)
  for (const [id, c] of Object.entries(ov.courses.upsert)) if (validCourse(c)) knownCourseIds.add(id)
  const knownPathIds = new Set(ORIGINAL_PATH_IDS)
  for (const [id, p] of Object.entries(ov.paths.upsert)) if (validPath(p)) knownPathIds.add(id)
  return { version, overrides: ov, courses, paths, courseById, pathById, knownCourseIds, knownPathIds }
}

const clone = (o) => ({
  courses: { upsert: { ...o.courses.upsert }, removed: [...o.courses.removed] },
  paths: { upsert: { ...o.paths.upsert }, removed: [...o.paths.removed] },
})

/**
 * One catalogue per app instance. Reads are synchronous from a cache; call
 * refresh() (the `catalogFresh` middleware does) to pick up changes made by
 * another server process, detected by the stored `version`.
 */
export function createCatalog() {
  let state = buildState(emptyOverrides(), 0)
  let checkedAt = 0
  let loading = null

  async function load() {
    const doc = await CatalogOverrides.findById(DOC_ID).lean()
    const version = doc?.version ?? 0
    if (version !== state.version || !checkedAt) state = buildState(doc ?? emptyOverrides(), version)
    checkedAt = Date.now()
    return state
  }

  async function refresh({ force = false } = {}) {
    if (!force && checkedAt && Date.now() - checkedAt < REFRESH_MS) return state
    if (!force && checkedAt) {
      const doc = await CatalogOverrides.findById(DOC_ID, { version: 1 }).lean()
      if ((doc?.version ?? 0) === state.version) {
        checkedAt = Date.now()
        return state
      }
    }
    loading ??= load().finally(() => {
      loading = null
    })
    return loading
  }

  /**
   * Apply fn(draft, state) -> next overrides | null (no change). Writes with an
   * optimistic version check and retries on a concurrent change.
   * Returns { version, changed, before, after } (before/after are states).
   */
  async function mutate(fn) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const before = await refresh({ force: true })
      const next = fn(clone(before.overrides), before)
      if (!next) return { version: before.version, changed: false, before, after: before }
      const normalized = normalizeOverrides(next)
      if (JSON.stringify(normalized) === JSON.stringify(before.overrides)) {
        return { version: before.version, changed: false, before, after: before }
      }
      try {
        const doc = await CatalogOverrides.findOneAndUpdate(
          { _id: DOC_ID, version: before.version },
          { $set: { courses: normalized.courses, paths: normalized.paths, updatedAt: new Date() }, $inc: { version: 1 } },
          { new: true, upsert: true, lean: true },
        )
        state = buildState(doc, doc.version)
        checkedAt = Date.now()
        return { version: state.version, changed: true, before, after: state }
      } catch (err) {
        // Upsert collided with a document at another version: someone else wrote first.
        if (err?.code !== 11000) throw err
      }
    }
    throw new AppError('CONFLICT', 'The catalogue was changed at the same time. Please try again.')
  }

  return {
    refresh,
    mutate,
    get state() {
      return state
    },
    get version() {
      return state.version
    },
    getCourse: (id) => (typeof id === 'string' ? state.courseById.get(id) : undefined),
    getPath: (id) => (typeof id === 'string' ? state.pathById.get(id) : undefined),
    getCourses: () => state.courses,
    getPaths: () => state.paths,
    /** Reset the in-memory cache (tests). */
    invalidate() {
      checkedAt = 0
    },
  }
}

/**
 * Port of app/src/lib/paths.js#getPathProgress: counts only required steps.
 */
export function getPathProgress(path, progressMap = {}) {
  const steps = path ? path.steps.filter((s) => !s.optional) : []
  const statusOf = (s) => progressMap[s.courseId]?.status
  const completed = steps.filter((s) => statusOf(s) === 'completed').length
  const inProgress = steps.filter((s) => statusOf(s) === 'in-progress').length
  const total = steps.length
  return { completed, inProgress, total, percent: total ? Math.round((completed / total) * 100) : 0 }
}
