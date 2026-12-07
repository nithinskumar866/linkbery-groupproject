import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeServer } from './test-utils.js'

const auth = await import('./auth.js')
const session = await import('./session.js')
const planner = await import('./planner.js')
const { getCourseById } = await import('./courses.js')
const { getPathById } = await import('./paths.js')

const { estimateHours, buildSchedule, buildIcs, icsFileName, foldIcsLine, escapeIcsText } = planner
const path = getPathById('data-analyst')
const required = path.steps.filter((s) => !s.optional)

beforeEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  session.resetSession()
})

describe('estimateHours', () => {
  it('reads the duration', () => {
    expect(estimateHours({ duration: 'Less Than 2 Hours', type: 'Course' }).hours).toBe(2)
    expect(estimateHours({ duration: '8 Hours', type: 'Course' }).hours).toBe(8)
    expect(estimateHours({ duration: '1 - 4 Weeks', type: 'Course' }).hours).toBe(25)
    expect(estimateHours({ duration: '1 - 3 Months', type: 'Course' }).hours).toBe(85)
    const r = estimateHours({ duration: '3 - 6 Months', type: 'Course' })
    expect(r.hours).toBe(190)
    expect(r.basis).toBe('Estimated from “3 - 6 Months” at about 10 hours a week')
  })

  it('falls back to the course type', () => {
    const expected = { 'Guided Project': 2, 'Video Series': 6, Course: 20, Specialization: 85, 'Professional Certificate': 190, Bootcamp: 300 }
    for (const [type, hours] of Object.entries(expected)) expect(estimateHours({ duration: null, type }).hours, type).toBe(hours)
    expect(estimateHours({ duration: 'whenever', type: 'Bootcamp' }).hours).toBe(300)
    expect(typeof estimateHours({ duration: null, type: 'Course' }).basis).toBe('string')
  })
})

describe('buildSchedule', () => {
  const base = { pathId: 'data-analyst', hoursPerWeek: 10, startDate: '2026-03-28' }

  it('validates its input', () => {
    expect(() => buildSchedule({ ...base, pathId: 'nope' })).toThrow('Unknown learning path.')
    for (const h of [0, 61, 2.5, '10', undefined]) expect(() => buildSchedule({ ...base, hoursPerWeek: h })).toThrow(/Hours per week/)
    for (const d of ['2026-02-30', '28/03/2026', '', null]) expect(() => buildSchedule({ ...base, startDate: d })).toThrow(/start date/)
  })

  it('schedules required steps back to back and fills weeks', () => {
    const s = buildSchedule(base)
    expect(s.items.map((i) => i.courseId)).toEqual(required.map((st) => st.courseId))
    expect(s.skipped).toEqual(path.steps.filter((st) => st.optional).map((st) => st.courseId))
    const total = s.items.reduce((sum, i) => sum + i.hours, 0)
    expect(s.totalHours).toBe(total)
    expect(s.weekCount).toBe(Math.ceil(total / 10))
    expect(s.weeks).toHaveLength(s.weekCount)
    expect(s.items[0].startDate).toBe('2026-03-28')
    expect(s.items[0].weekStart).toBe(1)
    expect(s.weeks[0]).toMatchObject({ index: 1, start: '2026-03-28', end: '2026-04-03' })
    // Crosses the DST change in many zones without shifting a day.
    expect(s.weeks[1].start).toBe('2026-04-04')
    for (const w of s.weeks.slice(0, -1)) expect(w.hours).toBe(10)
    for (const w of s.weeks) expect(w.items.reduce((a, i) => a + i.hours, 0)).toBeCloseTo(w.hours, 5)
    expect(s.endDate).toBe(s.items.at(-1).endDate)
    // Items follow each other: each starts on or after the previous one ends.
    for (let i = 1; i < s.items.length; i++) expect(s.items[i].startDate >= s.items[i - 1].endDate).toBe(true)
  })

  it('uses hour overrides, optional steps and completed courses', () => {
    const [first, second] = required
    const s = buildSchedule({
      ...base,
      hoursPerWeek: 7,
      includeOptional: true,
      progressMap: { [first.courseId]: { status: 'completed' } },
      hoursOverride: { [second.courseId]: 14 },
    })
    expect(s.skipped).toEqual([first.courseId])
    expect(s.items[0]).toMatchObject({ courseId: second.courseId, hours: 14, estimated: false, startDate: '2026-03-28', endDate: '2026-04-10', weekStart: 1, weekEnd: 2 })
    expect(s.items).toHaveLength(path.steps.length - 1)
    expect(s.items[1].estimated).toBe(true)
    expect(s.items[1].startDate).toBe('2026-04-11')

    const all = buildSchedule({ ...base, skipCompleted: false, progressMap: { [first.courseId]: { status: 'completed' } } })
    expect(all.items[0].courseId).toBe(first.courseId)
  })

  it('a 1-hour course in a 10-hour week is a single day', () => {
    const s = buildSchedule({ ...base, hoursOverride: Object.fromEntries(required.map((st) => [st.courseId, 1])) })
    expect(s.items[0]).toMatchObject({ startDate: '2026-03-28', endDate: '2026-03-28' })
    expect(s.weekCount).toBe(1)
  })

  it('warns in development for unknown option keys', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    buildSchedule({ ...base, hours: 5 })
    expect(warn.mock.calls[0][0]).toMatch(/buildSchedule.*"hours"/)
  })
})

describe('buildIcs', () => {
  it('produces a valid calendar', () => {
    const s = buildSchedule({ pathId: 'data-analyst', hoursPerWeek: 10, startDate: '2026-12-28' })
    const ics = buildIcs(s, { pathTitle: 'Become a Data Analyst, fast; now' })
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true)
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true)
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/)
    for (const line of ics.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75)
    const events = ics.split('BEGIN:VEVENT').length - 1
    expect(events).toBe(s.items.length)
    const unfolded = ics.replace(/\r\n /g, '')
    expect(unfolded).toContain('X-WR-CALNAME:Linkbery: Become a Data Analyst\\, fast\\; now')
    const first = s.items[0]
    expect(unfolded).toContain(`DTSTART;VALUE=DATE:${first.startDate.replace(/-/g, '')}`)
    expect(unfolded).toContain(`SUMMARY:Study: ${escapeIcsText(getCourseById(first.courseId).title)}`)
    expect(unfolded).toContain(`UID:data-analyst-${first.courseId}@linkbery`)
    expect(unfolded).toContain(getCourseById(first.courseId).url)
    expect(unfolded).toMatch(/DTSTAMP:\d{8}T\d{6}Z/)
    // DTEND is exclusive: the day after the last study day.
    const last = s.items.at(-1)
    const end = new Date(Date.UTC(...last.endDate.split('-').map((n, i) => Number(n) - (i === 1 ? 1 : 0))) + 86400000)
    expect(unfolded).toContain(`DTEND;VALUE=DATE:${end.toISOString().slice(0, 10).replace(/-/g, '')}`)
  })

  it('escapes text and folds long lines on character boundaries', () => {
    expect(escapeIcsText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne')
    const long = `SUMMARY:${'é'.repeat(100)}`
    const folded = foldIcsLine(long)
    for (const line of folded.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75)
    expect(folded.replace(/\r\n /g, '')).toBe(long)
    expect(icsFileName('data-analyst')).toBe('linkbery-data-analyst-plan.ics')
  })
})

describe('saved plans', () => {
  it('guests cannot save', async () => {
    expect(planner.getPlans()).toEqual({})
    await expect(planner.savePlan('data-analyst', { hoursPerWeek: 5, startDate: '2026-01-01' })).rejects.toThrow('Please log in to save your study plan')
  })

  it('saves, reads and deletes on the server with a stable snapshot', async () => {
    const server = installFakeServer()
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    const listener = vi.fn()
    const unsub = planner.subscribePlans(listener)
    const before = planner.getPlans()
    expect(planner.getPlans()).toBe(before)
    const plan = await planner.savePlan('data-analyst', { hoursPerWeek: 5, startDate: '2026-01-01', includeOptional: true, hoursOverride: { 'no-such': 3 } })
    expect(plan).toMatchObject({ hoursPerWeek: 5, startDate: '2026-01-01', includeOptional: true, hoursOverride: {} })
    expect(typeof plan.updatedAt).toBe('string')
    expect(server.requests.at(-1)).toMatchObject({
      method: 'PUT',
      path: '/api/me/plans/data-analyst',
      body: { hoursPerWeek: 5, startDate: '2026-01-01', includeOptional: true, hoursOverride: {} },
    })
    expect(listener).toHaveBeenCalled()
    const after = planner.getPlans()
    expect(after).not.toBe(before)
    expect(planner.getPlans()).toBe(after)
    expect(planner.getPlan('data-analyst')).toEqual(plan)
    await expect(planner.savePlan('data-analyst', { hoursPerWeek: 0, startDate: '2026-01-01' })).rejects.toThrow()
    await expect(planner.savePlan('nope', { hoursPerWeek: 5, startDate: '2026-01-01' })).rejects.toThrow()

    server.failNext(500, 'INTERNAL', 'Boom')
    await expect(planner.deletePlan('data-analyst')).rejects.toThrow('Boom')
    expect(planner.getPlan('data-analyst')).toEqual(plan) // rolled back

    await auth.logOut()
    await auth.signUp({ name: 'B', email: 'b@x.io', password: 'password1' })
    expect(planner.getPlan('data-analyst')).toBeNull()
    await auth.logOut()
    await auth.logIn({ email: 'a@x.io', password: 'password1' })
    await planner.deletePlan('data-analyst')
    expect(planner.getPlans()).toEqual({})
    unsub()
  })
})
