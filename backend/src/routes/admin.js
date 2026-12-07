// Admin catalogue edits (API.md section 4, "Catalogue overrides and admin").
// Same rules as app/src/lib/admin.js: normalise the form input, validate with
// validation.js, store only what differs from the bundled data, and run the
// price alert check after every change.
import { Router } from 'express'
import { COURSE_FIELDS, KEBAB_RE, courseIssues, firstByField, pathIssues } from '../../../app/src/lib/validation.js'
import { Review } from '../models/Review.js'
import { User } from '../models/User.js'
import { AppError, badRequest, conflict, notFound } from '../middleware/errors.js'
import { changedCourseIds, runAlertCheck } from '../services/alerts.js'
import { ORIGINAL_COURSES, ORIGINAL_PATHS, emptyOverrides, isObject } from '../services/catalog.js'
import { requireObjectBody } from '../services/validators.js'

const originalCourseById = new Map(ORIGINAL_COURSES.map((c) => [c.id, c]))
const originalPathById = new Map(ORIGINAL_PATHS.map((p) => [p.id, p]))
const MAX_IMPORT_ITEMS = 5000

// --- Normalising form input (ported from admin.js) -------------------------------------
const NULLABLE_TEXT = ['description', 'duration', 'image']

function toNumberOrNull(v) {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'string') {
    const n = Number(v.trim())
    return v.trim() === '' ? null : Number.isFinite(n) ? n : v
  }
  return v
}

function toList(v) {
  if (typeof v === 'string') v = v.split(',')
  if (!Array.isArray(v)) return v
  return [...new Set(v.map((s) => (typeof s === 'string' ? s.trim() : s)).filter((s) => s !== ''))]
}

export function normalizeCourse(input, existing) {
  const c = isObject(input) ? input : {}
  const out = {}
  for (const f of COURSE_FIELDS) {
    let v = c[f]
    if (typeof v === 'string') v = v.trim()
    if (NULLABLE_TEXT.includes(f)) v = v === undefined || v === '' ? null : v
    if (f === 'price') v = v === undefined || v === '' ? null : v
    if (f === 'rating' || f === 'reviewCount') v = toNumberOrNull(v)
    if (f === 'skills' || f === 'categories') v = toList(v ?? [])
    if (f === 'source') v = v || existing?.source || 'admin'
    out[f] = v === undefined ? '' : v
  }
  return out
}

export function normalizePath(input) {
  const p = isObject(input) ? input : {}
  const text = (v) => (typeof v === 'string' ? v.trim() : v ?? '')
  return {
    id: text(p.id),
    title: text(p.title),
    description: text(p.description),
    goal: text(p.goal),
    level: text(p.level),
    categories: toList(p.categories ?? []),
    icon: text(p.icon),
    steps: Array.isArray(p.steps)
      ? p.steps.map((s) => ({ courseId: text(s?.courseId), title: text(s?.title), note: text(s?.note), optional: s?.optional === true }))
      : p.steps,
  }
}

function validationError(issues) {
  const fields = firstByField(issues)
  return new AppError('VALIDATION', issues[0][1], { fields })
}

const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** Validate an imported overrides object like importOverrides() in admin.js. */
function parseImport(data) {
  const badShape = badRequest('That file does not look like Linkbery admin overrides ({ courses: { upsert, removed }, paths: { upsert, removed } }).')
  if (!isObject(data)) throw badShape
  const out = emptyOverrides()
  for (const key of ['courses', 'paths']) {
    const section = data[key]
    if (section === undefined) continue
    if (!isObject(section)) throw badShape
    const { upsert = {}, removed = [] } = section
    if (!isObject(upsert) || !Array.isArray(removed) || removed.some((id) => typeof id !== 'string')) throw badShape
    if (Object.keys(upsert).length + removed.length > MAX_IMPORT_ITEMS) throw badRequest('That file has too many entries.')
    const label = key === 'courses' ? 'course' : 'path'
    for (const [id, item] of Object.entries(upsert)) {
      if (!isObject(item) || item.id !== id) throw badRequest(`The ${label} "${id}" in the file has a missing or different id.`)
      const issues = key === 'courses' ? courseIssues(item) : pathIssues(item)
      if (issues.length) throw badRequest(`The ${label} "${id}" in the file is not valid: ${issues[0][1]}`)
    }
    out[key] = { upsert: { ...upsert }, removed: [...new Set(removed)] }
  }
  return out
}

export function adminRoutes({ catalog, auth }) {
  const router = Router()
  router.use(auth.requireAdmin)

  /** Write a change, run the alert check for courses whose price/title/existence changed, reply { version }. */
  async function commit(res, fn) {
    const { version, changed, before, after } = await catalog.mutate(fn)
    if (changed) {
      try {
        await runAlertCheck(catalog, changedCourseIds(before, after))
      } catch (err) {
        console.error('[linkbery] price alert check failed:', err)
      }
    }
    res.json({ version })
  }

  const idParam = (raw, what) => {
    const id = String(raw ?? '').trim()
    if (!id || id.length > 120 || !KEBAB_RE.test(id)) {
      const example = what === 'course' ? 'intro-to-sql' : 'web-developer'
      throw badRequest(`Id must be kebab-case: lowercase letters, numbers and single hyphens (e.g. "${example}").`, {
        id: 'Id must be kebab-case: lowercase letters, numbers and single hyphens.',
      })
    }
    return id
  }

  function itemFromBody(body, id, what) {
    const item = body[what]
    if (!isObject(item)) throw badRequest(`Send the ${what} as { ${what}: {...}, isNew }.`)
    if (item.id !== undefined && (typeof item.id !== 'string' || item.id.trim() !== id)) {
      throw badRequest(`The ${what} id does not match the address.`, { id: `The ${what} id does not match the address.` })
    }
    return { ...item, id }
  }

  // --- Courses -----------------------------------------------------------------------
  router.put('/courses/:id', async (req, res) => {
    const id = idParam(req.params.id, 'course')
    const body = requireObjectBody(req.body)
    const course = itemFromBody(body, id, 'course')
    const isNew = body.isNew === true
    await commit(res, (draft, st) => {
      if (isNew && st.knownCourseIds.has(id)) {
        throw conflict(`A course with the id "${id}" already exists. Choose another id.`, { id: 'This id is already taken.' })
      }
      const existing = st.courseById.get(id) ?? draft.courses.upsert[id] ?? originalCourseById.get(id)
      const normalized = normalizeCourse(course, existing)
      const issues = courseIssues(normalized)
      if (issues.length) throw validationError(issues)
      const sameUrl = st.courses.find((c) => c.url === normalized.url && c.id !== id)
      if (sameUrl) {
        const message = `Another course ("${sameUrl.title}") already uses this URL.`
        throw badRequest(message, { url: message })
      }
      const original = originalCourseById.get(id)
      if (original && sameJson(original, normalized)) delete draft.courses.upsert[id]
      else draft.courses.upsert[id] = normalized
      draft.courses.removed = draft.courses.removed.filter((x) => x !== id)
      return draft
    })
  })

  router.delete('/courses/:id', async (req, res) => {
    const id = idParam(req.params.id, 'course')
    await commit(res, (draft, st) => {
      if (!st.knownCourseIds.has(id)) throw notFound('This course does not exist.')
      if (draft.courses.removed.includes(id)) return null
      draft.courses.removed.push(id)
      return draft
    })
  })

  router.post('/courses/:id/restore', async (req, res) => {
    const id = idParam(req.params.id, 'course')
    await commit(res, (draft) => {
      if (!(id in draft.courses.upsert) && !draft.courses.removed.includes(id)) return null
      delete draft.courses.upsert[id]
      draft.courses.removed = draft.courses.removed.filter((x) => x !== id)
      return draft
    })
  })

  // --- Paths -------------------------------------------------------------------------
  router.put('/paths/:id', async (req, res) => {
    const id = idParam(req.params.id, 'path')
    const body = requireObjectBody(req.body)
    const path = itemFromBody(body, id, 'path')
    const isNew = body.isNew === true
    await commit(res, (draft, st) => {
      if (isNew && st.knownPathIds.has(id)) {
        throw conflict(`A path with the id "${id}" already exists. Choose another id.`, { id: 'This id is already taken.' })
      }
      const normalized = normalizePath(path)
      const issues = pathIssues(normalized, st.courseById.keys())
      if (issues.length) throw validationError(issues)
      const original = originalPathById.get(id)
      if (original && sameJson(original, normalized)) delete draft.paths.upsert[id]
      else draft.paths.upsert[id] = normalized
      draft.paths.removed = draft.paths.removed.filter((x) => x !== id)
      return draft
    })
  })

  router.delete('/paths/:id', async (req, res) => {
    const id = idParam(req.params.id, 'path')
    await commit(res, (draft, st) => {
      if (!st.knownPathIds.has(id)) throw notFound('This path does not exist.')
      if (draft.paths.removed.includes(id)) return null
      draft.paths.removed.push(id)
      return draft
    })
  })

  router.post('/paths/:id/restore', async (req, res) => {
    const id = idParam(req.params.id, 'path')
    await commit(res, (draft) => {
      if (!(id in draft.paths.upsert) && !draft.paths.removed.includes(id)) return null
      delete draft.paths.upsert[id]
      draft.paths.removed = draft.paths.removed.filter((x) => x !== id)
      return draft
    })
  })

  // --- Whole catalogue ---------------------------------------------------------------
  router.post('/reset', async (req, res) => {
    await commit(res, (draft) => {
      const empty = !Object.keys(draft.courses.upsert).length && !draft.courses.removed.length &&
        !Object.keys(draft.paths.upsert).length && !draft.paths.removed.length
      return empty ? null : emptyOverrides()
    })
  })

  router.post('/import', async (req, res) => {
    const next = parseImport(req.body)
    await commit(res, () => next)
  })

  router.get('/export', async (req, res) => {
    await catalog.refresh({ force: true })
    res.set('Cache-Control', 'no-store')
    res.json({ courses: catalog.getCourses(), paths: catalog.getPaths() })
  })

  router.get('/stats', async (req, res) => {
    const [users, reviews, watchers, notes] = await Promise.all([
      User.countDocuments(),
      Review.countDocuments(),
      User.countDocuments({ watch: { $exists: true, $nin: [null, {}] } }),
      User.aggregate([{ $group: { _id: null, n: { $sum: { $size: { $ifNull: ['$notifications', []] } } } } }]),
    ])
    res.set('Cache-Control', 'no-store')
    res.json({ users, reviews, watchers, notifications: notes[0]?.n ?? 0 })
  })

  return router
}
