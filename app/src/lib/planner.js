// Study planner (CONTRACT.md section 15): time estimates, a week-by-week
// schedule for a learning path, calendar (.ics) export and saved plans per user.
// Dates are local calendar dates as "YYYY-MM-DD" strings. All date maths runs
// on UTC midnights built from the parsed parts, so time zones never shift a day.
import { api, seg } from './api.js'
import { getCourseById } from './courses.js'
import { getPathById } from './paths.js'
import { createUserStore, isObject, requireUser, warnUnknownKeys } from './userStore.js'

const HOURS_PER_WEEK_ASSUMED = 10
const TYPE_HOURS = {
  'Guided Project': 2,
  'Video Series': 6,
  Course: 20,
  Specialization: 85,
  'Professional Certificate': 190,
  Bootcamp: 300,
}
const KNOWN_DURATIONS = { '1 - 4 weeks': 25, '1 - 3 months': 85, '3 - 6 months': 190 }
const SCHEDULE_KEYS = ['pathId', 'hoursPerWeek', 'startDate', 'includeOptional', 'skipCompleted', 'progressMap', 'hoursOverride']
const MAX_OVERRIDE_HOURS = 2000

// --- Estimates ---------------------------------------------------------------------
const roundTo5 = (n) => Math.max(5, Math.round(n / 5) * 5)

function hoursFromDuration(duration) {
  const d = String(duration).trim().toLowerCase().replace(/\s+/g, ' ').replace(/[–—]/g, '-')
  if (KNOWN_DURATIONS[d]) return { hours: KNOWN_DURATIONS[d], perWeek: true }
  let m = d.match(/^less than (\d+(?:\.\d+)?) hours?$/)
  if (m) return { hours: Number(m[1]), perWeek: false }
  m = d.match(/^(?:about |approx\.? )?(\d+(?:\.\d+)?)(?: ?- ?(\d+(?:\.\d+)?))? ?(minutes?|mins?|hours?|hrs?|weeks?|months?)$/)
  if (!m) return null
  const a = Number(m[1])
  const b = m[2] ? Number(m[2]) : a
  const mid = (a + b) / 2
  const unit = m[3]
  if (unit.startsWith('min')) return { hours: Math.max(1, Math.round(mid / 60)), perWeek: false }
  if (unit.startsWith('h')) return { hours: Math.max(1, Math.round(mid)), perWeek: false }
  if (unit.startsWith('week')) return { hours: roundTo5(mid * HOURS_PER_WEEK_ASSUMED), perWeek: true }
  return { hours: roundTo5(mid * 4.25 * HOURS_PER_WEEK_ASSUMED), perWeek: true }
}

export function estimateHours(course) {
  const duration = typeof course?.duration === 'string' ? course.duration.trim() : ''
  if (duration) {
    const r = hoursFromDuration(duration)
    if (r) {
      return {
        hours: r.hours,
        basis: r.perWeek
          ? `Estimated from “${duration}” at about ${HOURS_PER_WEEK_ASSUMED} hours a week`
          : `Based on the listed length of “${duration}”`,
      }
    }
  }
  const type = TYPE_HOURS[course?.type] ? course.type : 'Course'
  return {
    hours: TYPE_HOURS[type],
    basis: `No length is listed, so this uses a typical ${type.toLowerCase()} (about ${TYPE_HOURS[type]} hours)`,
  }
}

// --- Dates -------------------------------------------------------------------------
const DAY_MS = 86400000

/** "YYYY-MM-DD" -> UTC ms at midnight of that calendar date, or null if invalid. */
export function parseDate(s) {
  const m = typeof s === 'string' ? s.match(/^(\d{4})-(\d{2})-(\d{2})$/) : null
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const ms = Date.UTC(y, mo - 1, d)
  const back = new Date(ms)
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null
  return ms
}

const pad = (n, w = 2) => String(n).padStart(w, '0')
const formatDate = (ms) => {
  const d = new Date(ms)
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}
/** Add whole days to a "YYYY-MM-DD" date. */
export const addDays = (date, days) => formatDate(parseDate(date) + days * DAY_MS)

/** Today's local calendar date as "YYYY-MM-DD". */
export function todayLocal() {
  const d = new Date()
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function checkHoursPerWeek(h) {
  if (!Number.isInteger(h) || h < 1 || h > 60) throw new Error('Hours per week must be a whole number from 1 to 60.')
}
function checkStartDate(date) {
  if (parseDate(date) === null) throw new Error('Please choose a valid start date (YYYY-MM-DD).')
}

function cleanOverrides(hoursOverride) {
  const out = {}
  if (!isObject(hoursOverride)) return out
  for (const [courseId, h] of Object.entries(hoursOverride)) {
    const n = Number(h)
    if (getCourseById(courseId) && h !== null && h !== '' && Number.isFinite(n) && n > 0 && n <= MAX_OVERRIDE_HOURS) {
      out[courseId] = Math.round(n * 10) / 10
    }
  }
  return out
}

const round1 = (n) => Math.round(n * 10) / 10
const EPS = 1e-9

// --- Schedule ----------------------------------------------------------------------
export function buildSchedule(options = {}) {
  warnUnknownKeys('buildSchedule', options, SCHEDULE_KEYS)
  const {
    pathId, hoursPerWeek, startDate, includeOptional = false, skipCompleted = true, progressMap = {}, hoursOverride = {},
  } = options ?? {}
  const path = getPathById(pathId)
  if (!path) throw new Error('Unknown learning path.')
  checkHoursPerWeek(hoursPerWeek)
  checkStartDate(startDate)
  const progress = isObject(progressMap) ? progressMap : {}
  const overrides = cleanOverrides(hoursOverride)
  const H = hoursPerWeek

  const skipped = []
  const items = []
  let cursor = 0 // hours scheduled so far
  for (const step of path.steps) {
    const course = getCourseById(step.courseId)
    if (!course) continue
    if ((step.optional && !includeOptional) || (skipCompleted && progress[step.courseId]?.status === 'completed')) {
      skipped.push(step.courseId)
      continue
    }
    const estimated = !(step.courseId in overrides)
    const hours = estimated ? estimateHours(course).hours : overrides[step.courseId]
    const s = cursor
    const e = cursor + hours
    cursor = e
    // Each week maps H hours onto 7 days, so position x (hours) falls on day 7x/H.
    const dayStart = Math.floor((7 * s) / H + EPS)
    const dayEnd = Math.max(dayStart, Math.ceil((7 * e) / H - EPS) - 1)
    items.push({
      courseId: step.courseId,
      title: step.title,
      hours,
      estimated,
      startDate: addDays(startDate, dayStart),
      endDate: addDays(startDate, dayEnd),
      weekStart: Math.floor(dayStart / 7) + 1,
      weekEnd: Math.floor(dayEnd / 7) + 1,
      _s: s,
      _e: e,
    })
  }

  const totalHours = round1(cursor)
  const weekCount = items.length ? Math.ceil(cursor / H - EPS) : 0
  const weeks = []
  for (let w = 0; w < weekCount; w++) {
    const from = w * H
    const to = from + H
    const parts = []
    for (const it of items) {
      const overlap = Math.min(to, it._e) - Math.max(from, it._s)
      if (overlap > EPS) parts.push({ courseId: it.courseId, hours: round1(overlap) })
    }
    weeks.push({
      index: w + 1,
      start: addDays(startDate, w * 7),
      end: addDays(startDate, w * 7 + 6),
      hours: round1(Math.min(to, cursor) - from),
      items: parts,
    })
  }

  return {
    pathId: path.id,
    hoursPerWeek: H,
    startDate,
    endDate: items.length ? items[items.length - 1].endDate : startDate,
    totalHours,
    weekCount,
    items: items.map(({ _s, _e, ...it }) => it),
    weeks,
    skipped,
  }
}

// --- Calendar export (RFC 5545) ----------------------------------------------------
const utf8 = (s) => new TextEncoder().encode(s).length

/** Escape a TEXT value: backslash, semicolon, comma and newlines. */
export function escapeIcsText(s) {
  return String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n')
}

/** Fold a content line at 75 octets without splitting a UTF-8 character. */
export function foldIcsLine(line) {
  if (utf8(line) <= 75) return line
  const out = []
  let current = ''
  let size = 0
  let limit = 75
  for (const ch of line) {
    const n = utf8(ch)
    if (size + n > limit) {
      out.push(current)
      current = ''
      size = 0
      limit = 74 // continuation lines start with a space
    }
    current += ch
    size += n
  }
  out.push(current)
  return out.join('\r\n ')
}

const icsDate = (date) => date.replace(/-/g, '')
function icsStamp(d = new Date()) {
  return `${pad(d.getUTCFullYear(), 4)}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
}
const hoursText = (h) => `${h} hour${h === 1 ? '' : 's'}`

export function buildIcs(schedule, { pathTitle } = {}) {
  if (!schedule || !Array.isArray(schedule.items)) throw new Error('Nothing to export: build a schedule first.')
  const title = pathTitle || getPathById(schedule.pathId)?.title || 'Linkbery study plan'
  const stamp = icsStamp()
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Linkbery//Study Planner//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(`Linkbery: ${title}`)}`,
  ]
  for (const item of schedule.items) {
    const course = getCourseById(item.courseId)
    const courseTitle = course?.title ?? item.title
    const description = [
      `${item.title}. About ${hoursText(item.hours)} of study${item.estimated ? ' (estimate)' : ''}, part of "${title}".`,
      course?.url ? `Course: ${course.url}` : null,
    ].filter(Boolean).join('\n')
    lines.push(
      'BEGIN:VEVENT',
      `UID:${schedule.pathId}-${item.courseId}@linkbery`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${icsDate(item.startDate)}`,
      `DTEND;VALUE=DATE:${icsDate(addDays(item.endDate, 1))}`,
      `SUMMARY:${escapeIcsText(`Study: ${courseTitle}`)}`,
      `DESCRIPTION:${escapeIcsText(description)}`,
      ...(course?.url ? [`URL:${course.url}`] : []),
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    )
  }
  lines.push('END:VCALENDAR')
  return lines.map(foldIcsLine).join('\r\n') + '\r\n'
}

export const icsFileName = (pathId) => `linkbery-${pathId}-plan.ics`

// --- Saved plans per user (PUT/DELETE /api/me/plans/:pathId) ----------------------
const EMPTY = Object.freeze({})

function cleanPlan(p) {
  if (!isObject(p) || !Number.isInteger(p.hoursPerWeek) || p.hoursPerWeek < 1 || p.hoursPerWeek > 60 || parseDate(p.startDate) === null) return null
  return {
    hoursPerWeek: p.hoursPerWeek,
    startDate: p.startDate,
    includeOptional: p.includeOptional === true,
    hoursOverride: cleanOverrides(p.hoursOverride),
    updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : null,
  }
}

const store = createUserStore({
  key: 'plans',
  empty: EMPTY,
  parse(raw) {
    if (!isObject(raw)) return EMPTY
    const out = {}
    for (const [pathId, p] of Object.entries(raw)) {
      const plan = getPathById(pathId) && cleanPlan(p)
      if (plan) out[pathId] = plan
    }
    return Object.keys(out).length ? out : EMPTY
  },
})

export const getPlans = () => store.get()
export const getPlan = (pathId) => store.get()[pathId] ?? null

/** Optimistic. Resolves to the saved plan; rolls back and rejects on error. */
export async function savePlan(pathId, { hoursPerWeek, startDate, includeOptional = false, hoursOverride = {} } = {}) {
  requireUser('Please log in to save your study plan')
  if (!getPathById(pathId)) throw new Error('Unknown learning path.')
  checkHoursPerWeek(hoursPerWeek)
  checkStartDate(startDate)
  const body = { hoursPerWeek, startDate, includeOptional: includeOptional === true, hoursOverride: cleanOverrides(hoursOverride) }
  const plan = { ...body, updatedAt: new Date().toISOString() }
  await store.writeEntry(pathId, plan, () => api(`/api/me/plans/${seg(pathId)}`, { method: 'PUT', body }), (res) => res?.plans)
  return getPlan(pathId) ?? plan
}

export async function deletePlan(pathId) {
  requireUser('Please log in to manage your study plans')
  if (!(pathId in store.get())) return
  await store.writeEntry(pathId, undefined, () => api(`/api/me/plans/${seg(pathId)}`, { method: 'DELETE' }), (res) => res?.plans)
}

export const subscribePlans = (listener) => store.subscribe(listener)
