// Admin (CONTRACT.md section 20; backend/API.md "Catalogue overrides and admin").
// Only accounts with role "admin" may use it; the server checks again.
// Edits are stored on the server as overrides on top of the bundled catalogue.
// courses.js and paths.js apply them once at page load, so changes show after a reload.
// This module keeps its own copy of the overrides, updated after each successful save,
// so the admin lists show the new statuses straight away.
import originalCourses from '../data/courses.json'
import originalPaths from '../data/paths.json'
import { api, seg } from './api.js'
import { getCurrentUser, isAdmin } from './auth.js'
import { emptyOverrides, mergeSection, parseOverrides, readOverrides } from './overrides.js'
import { COURSE_FIELDS, KEBAB_RE, courseIssues, firstByField, pathIssues } from './validation.js'

const originalCourseIds = new Set(originalCourses.map((c) => c.id))
const originalPathIds = new Set(originalPaths.map((p) => p.id))
const originalCourseById = new Map(originalCourses.map((c) => [c.id, c]))
const originalPathById = new Map(originalPaths.map((p) => [p.id, p]))

// --- Normalising form input --------------------------------------------------------------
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

/** Trim text, turn "" into null for optional fields, parse numbers and fill defaults. */
export function normalizeCourse(input, existing) {
  const c = input && typeof input === 'object' ? input : {}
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
  const p = input && typeof input === 'object' ? input : {}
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
      ? p.steps.map((s) => ({
          courseId: text(s?.courseId),
          title: text(s?.title),
          note: text(s?.note),
          optional: s?.optional === true,
        }))
      : p.steps,
  }
}

// --- Snapshot of the current overrides and the lists built from them ------------------------
let current = readOverrides()
let snapFrom = null
let snap = null

function state() {
  if (snap && snapFrom === current) return snap
  const overrides = current
  const validCourse = (c) => courseIssues(c).length === 0
  const mergedCourses = mergeSection(originalCourses, overrides.courses, validCourse, 'course')
  const courseIds = new Set(mergedCourses.map((c) => c.id))
  const validPath = (p) => pathIssues(p).length === 0
  const mergedPaths = mergeSection(originalPaths, overrides.paths, validPath, 'path')
    .map((p) => ({ ...p, steps: p.steps.filter((s) => courseIds.has(s.courseId)) }))

  const statusOf = (section, originals, id) => {
    if (section.removed.includes(id)) return 'removed'
    if (id in section.upsert) return originals.has(id) ? 'edited' : 'added'
    return 'original'
  }
  const list = (originalsList, originals, section, valid) => {
    const out = originalsList.map((item) => {
      const replacement = section.upsert[item.id]
      return { item: replacement && valid(replacement) ? replacement : item, status: statusOf(section, originals, item.id) }
    })
    for (const [id, item] of Object.entries(section.upsert)) {
      if (!originals.has(id) && valid(item)) out.push({ item, status: statusOf(section, originals, id) })
    }
    return out
  }

  snapFrom = current
  snap = {
    overrides,
    mergedCourses,
    mergedPaths,
    courseIds,
    adminCourses: list(originalCourses, originalCourseIds, overrides.courses, validCourse).map(({ item, status }) => ({ course: item, status })),
    adminPaths: list(originalPaths, originalPathIds, overrides.paths, validPath).map(({ item, status }) => ({ path: item, status })),
    count:
      new Set([...Object.keys(overrides.courses.upsert), ...overrides.courses.removed]).size +
      new Set([...Object.keys(overrides.paths.upsert), ...overrides.paths.removed]).size,
  }
  return snap
}

// --- Validation ------------------------------------------------------------------------------
export function validateCourse(course) {
  const existing = course && typeof course.id === 'string' ? state().mergedCourses.find((c) => c.id === course.id) : null
  return firstByField(courseIssues(normalizeCourse(course, existing)))
}

export function validatePath(path) {
  return firstByField(pathIssues(normalizePath(path), state().courseIds))
}

// --- Reads -----------------------------------------------------------------------------------
export const getAdminCourses = () => state().adminCourses
export const getAdminPaths = () => state().adminPaths
export const getOverrideCount = () => state().count

let wroteThisSession = false
export const needsReload = () => wroteThisSession

// --- Writes ----------------------------------------------------------------------------------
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

function requireAdmin() {
  if (!getCurrentUser()) throw new Error('Please log in to use the admin page')
  if (!isAdmin()) throw new Error('Only Linkbery admins can change the catalogue.')
}

function commit(overrides) {
  current = overrides
  wroteThisSession = true
  emit()
}

const clone = (o) => ({
  courses: { upsert: { ...o.courses.upsert }, removed: [...o.courses.removed] },
  paths: { upsert: { ...o.paths.upsert }, removed: [...o.paths.removed] },
})

/**
 * Add or update a course. Pass { isNew: true } from a "new course" form so an
 * id that is already taken is rejected instead of overwriting that course.
 * Checked here first for instant messages, then saved on the server.
 */
export async function saveCourse(course, { isNew = false } = {}) {
  requireAdmin()
  const { mergedCourses, adminCourses } = state()
  const id = typeof course?.id === 'string' ? course.id.trim() : ''
  const known = adminCourses.find((x) => x.course.id === id)
  if (isNew && id && (known || originalCourseIds.has(id))) throw new Error(`A course with the id "${id}" already exists. Choose another id.`)
  if (id && !known && !KEBAB_RE.test(id)) throw new Error('Id must be kebab-case: lowercase letters, numbers and single hyphens (e.g. "intro-to-sql").')
  const normalized = normalizeCourse(course, known?.course)
  const issues = courseIssues(normalized)
  if (issues.length) throw new Error(issues[0][1])
  const sameUrl = mergedCourses.find((c) => c.url === normalized.url && c.id !== normalized.id)
  if (sameUrl) throw new Error(`Another course ("${sameUrl.title}") already uses this URL.`)

  await api(`/api/admin/courses/${seg(normalized.id)}`, { method: 'PUT', body: { course: normalized, isNew: Boolean(isNew) } })
  const next = clone(current)
  const original = originalCourseById.get(normalized.id)
  if (original && JSON.stringify(original) === JSON.stringify(normalized)) delete next.courses.upsert[normalized.id]
  else next.courses.upsert[normalized.id] = normalized
  next.courses.removed = next.courses.removed.filter((x) => x !== normalized.id)
  commit(next)
}

export async function removeCourse(id) {
  requireAdmin()
  const { overrides, adminCourses } = state()
  if (!adminCourses.some((x) => x.course.id === id)) throw new Error('This course does not exist.')
  if (overrides.courses.removed.includes(id)) return
  await api(`/api/admin/courses/${seg(id)}`, { method: 'DELETE' })
  const next = clone(current)
  if (!next.courses.removed.includes(id)) next.courses.removed.push(id)
  commit(next)
}

export async function restoreCourse(id) {
  requireAdmin()
  const { overrides } = state()
  if (!(id in overrides.courses.upsert) && !overrides.courses.removed.includes(id)) return
  await api(`/api/admin/courses/${seg(id)}/restore`, { method: 'POST' })
  const next = clone(current)
  delete next.courses.upsert[id]
  next.courses.removed = next.courses.removed.filter((x) => x !== id)
  commit(next)
}

export async function savePath(path, { isNew = false } = {}) {
  requireAdmin()
  const { adminPaths, courseIds } = state()
  const id = typeof path?.id === 'string' ? path.id.trim() : ''
  const known = adminPaths.find((x) => x.path.id === id)
  if (isNew && id && (known || originalPathIds.has(id))) throw new Error(`A path with the id "${id}" already exists. Choose another id.`)
  const normalized = normalizePath(path)
  const issues = pathIssues(normalized, courseIds)
  if (issues.length) throw new Error(issues[0][1])

  await api(`/api/admin/paths/${seg(normalized.id)}`, { method: 'PUT', body: { path: normalized, isNew: Boolean(isNew) } })
  const next = clone(current)
  const original = originalPathById.get(normalized.id)
  if (original && JSON.stringify(original) === JSON.stringify(normalized)) delete next.paths.upsert[normalized.id]
  else next.paths.upsert[normalized.id] = normalized
  next.paths.removed = next.paths.removed.filter((x) => x !== normalized.id)
  commit(next)
}

export async function removePath(id) {
  requireAdmin()
  const { overrides, adminPaths } = state()
  if (!adminPaths.some((x) => x.path.id === id)) throw new Error('This path does not exist.')
  if (overrides.paths.removed.includes(id)) return
  await api(`/api/admin/paths/${seg(id)}`, { method: 'DELETE' })
  const next = clone(current)
  if (!next.paths.removed.includes(id)) next.paths.removed.push(id)
  commit(next)
}

export async function restorePath(id) {
  requireAdmin()
  const { overrides } = state()
  if (!(id in overrides.paths.upsert) && !overrides.paths.removed.includes(id)) return
  await api(`/api/admin/paths/${seg(id)}/restore`, { method: 'POST' })
  const next = clone(current)
  delete next.paths.upsert[id]
  next.paths.removed = next.paths.removed.filter((x) => x !== id)
  commit(next)
}

export async function resetOverrides() {
  requireAdmin()
  if (state().count === 0) return
  await api('/api/admin/reset', { method: 'POST' })
  commit(emptyOverrides())
}

/** Counts for the Data tab: { users, reviews, watchers, notifications }. */
export async function getAdminStats() {
  requireAdmin()
  return api('/api/admin/stats')
}

// --- Export / import -------------------------------------------------------------------------
/** The merged course list in the same one-course-per-line format as src/data/courses.json. */
export function exportCoursesJson() {
  return '[\n' + state().mergedCourses.map((c) => '  ' + JSON.stringify(c)).join(',\n') + '\n]\n'
}

export function exportPathsJson() {
  return JSON.stringify(state().mergedPaths, null, 2) + '\n'
}

export async function importOverrides(jsonString) {
  requireAdmin()
  let data
  try {
    data = JSON.parse(String(jsonString ?? ''))
  } catch {
    throw new Error('That is not valid JSON.')
  }
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
  const badShape = new Error('That file does not look like Linkbery admin overrides ({ courses: { upsert, removed }, paths: { upsert, removed } }).')
  if (!isObj(data)) throw badShape
  const out = emptyOverrides()
  for (const key of ['courses', 'paths']) {
    const section = data[key]
    if (section === undefined) continue
    if (!isObj(section)) throw badShape
    const { upsert = {}, removed = [] } = section
    if (!isObj(upsert) || !Array.isArray(removed) || removed.some((id) => typeof id !== 'string')) throw badShape
    for (const [id, item] of Object.entries(upsert)) {
      if (!isObj(item) || item.id !== id) throw new Error(`The ${key === 'courses' ? 'course' : 'path'} "${id}" in the file has a missing or different id.`)
      const issues = key === 'courses' ? courseIssues(item) : pathIssues(item)
      if (issues.length) throw new Error(`The ${key === 'courses' ? 'course' : 'path'} "${id}" in the file is not valid: ${issues[0][1]}`)
    }
    out[key] = { upsert: { ...upsert }, removed: [...new Set(removed)] }
  }
  await api('/api/admin/import', { method: 'POST', body: out })
  commit(parseOverrides(out))
}

export function subscribeAdmin(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
