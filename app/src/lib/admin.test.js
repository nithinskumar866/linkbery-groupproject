import { beforeEach, describe, expect, it, vi } from 'vitest'
import rawCourses from '../data/courses.json'
import rawPaths from '../data/paths.json'
import { installMemoryStorage } from './test-utils.js'

const storage = installMemoryStorage()
const KEY = 'linkbery.admin.overrides'

async function reload() {
  vi.resetModules()
  return {
    auth: await import('./auth.js'),
    courses: await import('./courses.js'),
    paths: await import('./paths.js'),
    admin: await import('./admin.js'),
  }
}

const NEW_COURSE = {
  id: 'intro-to-testing',
  title: 'Intro to Testing',
  provider: 'Linkbery Academy',
  platform: 'YouTube',
  url: 'https://www.youtube.com/watch?v=testing-intro',
  skills: 'Unit Testing, Software Testing, Unit Testing',
  categories: ['software'],
  level: 'Beginner',
  type: 'Video Series',
  rating: '4.5',
  reviewCount: '',
  price: 'Free',
}

let m
beforeEach(async () => {
  storage.clear()
  m = await reload()
  await m.auth.signUp({ name: 'Admin', email: 'admin@x.io', password: 'secret1' })
})

describe('validation', () => {
  it('validateCourse returns {} for real courses and field messages otherwise', () => {
    expect(m.admin.validateCourse(rawCourses[0])).toEqual({})
    expect(m.admin.validateCourse(NEW_COURSE)).toEqual({})
    const errors = m.admin.validateCourse({ ...NEW_COURSE, id: 'Bad Id', url: 'http://x.io', rating: 7, categories: [], title: ' ' })
    expect(Object.keys(errors).sort()).toEqual(['categories', 'id', 'rating', 'title', 'url'])
    expect(errors.url).toBe('URL must start with https://.')
  })

  it('validatePath checks shape and course ids', () => {
    expect(m.admin.validatePath(rawPaths[0])).toEqual({})
    const bad = structuredClone(rawPaths[0])
    bad.steps[0].courseId = 'nope'
    bad.icon = 'chart'
    const errors = m.admin.validatePath(bad)
    expect(errors.steps).toMatch(/Step 1 .*"nope"/)
    expect(errors.icon).toMatch(/fa-/)
  })
})

describe('admin edits', () => {
  it('needs a login', async () => {
    await m.auth.logOut()
    expect(() => m.admin.saveCourse(NEW_COURSE)).toThrow('Please log in to use the admin page')
  })

  it('adds, edits, removes and restores courses with statuses', () => {
    expect(m.admin.needsReload()).toBe(false)
    expect(m.admin.getOverrideCount()).toBe(0)
    const before = m.admin.getAdminCourses()
    expect(m.admin.getAdminCourses()).toBe(before)
    expect(before.every((x) => x.status === 'original')).toBe(true)

    m.admin.saveCourse(NEW_COURSE, { isNew: true })
    expect(m.admin.needsReload()).toBe(true)
    const added = m.admin.getAdminCourses().find((x) => x.course.id === NEW_COURSE.id)
    expect(added.status).toBe('added')
    expect(added.course).toMatchObject({ skills: ['Unit Testing', 'Software Testing'], rating: 4.5, reviewCount: null, description: null, source: 'admin' })
    expect(() => m.admin.saveCourse(NEW_COURSE, { isNew: true })).toThrow(/already exists/)
    expect(() => m.admin.saveCourse({ ...NEW_COURSE, id: 'other-id', url: rawCourses[0].url })).toThrow(/already uses this URL/)
    expect(() => m.admin.saveCourse({ ...NEW_COURSE, title: '' })).toThrow('Title is required.')

    const first = rawCourses[0]
    m.admin.saveCourse({ ...first, title: 'Renamed' })
    m.admin.removeCourse(rawCourses[1].id)
    const statuses = Object.fromEntries(m.admin.getAdminCourses().map((x) => [x.course.id, x.status]))
    expect(statuses[first.id]).toBe('edited')
    expect(statuses[rawCourses[1].id]).toBe('removed')
    expect(m.admin.getAdminCourses()).toHaveLength(rawCourses.length + 1)
    expect(m.admin.getOverrideCount()).toBe(3)

    // Saving an edit identical to the original drops the override.
    m.admin.saveCourse(first)
    expect(m.admin.getOverrideCount()).toBe(2)
    m.admin.restoreCourse(rawCourses[1].id)
    m.admin.restoreCourse(NEW_COURSE.id)
    expect(m.admin.getOverrideCount()).toBe(0)
    expect(m.admin.getAdminCourses().some((x) => x.course.id === NEW_COURSE.id)).toBe(false)
  })

  it('applies overrides to courses.js and paths.js after a reload', async () => {
    const sqlCourse = 'the-structured-query-language-sql'
    m.admin.saveCourse(NEW_COURSE)
    m.admin.saveCourse({ ...rawCourses[0], title: 'Renamed' })
    const path = structuredClone(rawPaths[0])
    path.title = 'Edited path'
    m.admin.savePath(path)
    // A path cannot be saved with a removed course, but removing it later just drops the step.
    m.admin.removeCourse(sqlCourse)
    expect(() => m.admin.savePath(path)).toThrow(/unknown courseId/)
    m.admin.removePath(rawPaths[1].id)
    // Nothing changes until the reload.
    expect(m.courses.getCourseById(NEW_COURSE.id)).toBeUndefined()

    m = await reload()
    expect(m.admin.needsReload()).toBe(false)
    expect(m.courses.getCourseById(NEW_COURSE.id)?.title).toBe('Intro to Testing')
    expect(m.courses.getCourseById(rawCourses[0].id).title).toBe('Renamed')
    expect(m.courses.getCourseById(sqlCourse)).toBeUndefined()
    expect(m.courses.getAllCourses()).toHaveLength(rawCourses.length)
    expect(m.courses.getAllSkills().some((s) => s.name === 'Unit Testing')).toBe(true)
    expect(m.courses.searchCourses({ query: 'intro to testing' })[0].id).toBe(NEW_COURSE.id)
    expect(m.paths.getPathById(rawPaths[0].id).title).toBe('Edited path')
    expect(m.paths.getPathById(rawPaths[1].id)).toBeUndefined()
    // Steps pointing at the removed course are dropped.
    for (const p of m.paths.getAllPaths()) for (const s of p.steps) expect(m.courses.getCourseById(s.courseId)).toBeDefined()

    const exported = JSON.parse(m.admin.exportCoursesJson())
    expect(exported.map((c) => c.id)).toEqual(m.courses.getAllCourses().map((c) => c.id))
    expect(JSON.parse(m.admin.exportPathsJson()).map((p) => p.id)).toEqual(m.paths.getAllPaths().map((p) => p.id))

    m.admin.resetOverrides()
    expect(m.admin.needsReload()).toBe(true)
    m = await reload()
    expect(m.courses.getAllCourses()).toEqual(rawCourses)
  })

  it('ignores corrupt or invalid overrides', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    storage.setItem(KEY, '{broken')
    m = await reload()
    expect(m.courses.getAllCourses()).toEqual(rawCourses)
    storage.setItem(KEY, JSON.stringify({
      courses: { upsert: { [rawCourses[0].id]: { ...rawCourses[0], level: 'Wizard' }, 'x-y': 'junk', mismatch: { ...rawCourses[0] } }, removed: 'all' },
      paths: 42,
    }))
    m = await reload()
    expect(m.courses.getAllCourses()).toEqual(rawCourses)
    expect(m.paths.getAllPaths().map((p) => p.id)).toEqual(rawPaths.map((p) => p.id))
    warn.mockRestore()
  })

  it('imports overrides and rejects bad files', () => {
    expect(() => m.admin.importOverrides('nope')).toThrow('That is not valid JSON.')
    expect(() => m.admin.importOverrides('[]')).toThrow(/does not look like/)
    expect(() => m.admin.importOverrides(JSON.stringify({ courses: { upsert: { a: { id: 'b' } } } }))).toThrow(/different id/)
    const { id: _ignored, ...rest } = NEW_COURSE
    void _ignored
    expect(() => m.admin.importOverrides(JSON.stringify({ courses: { upsert: { 'z-z': { ...rest, id: 'z-z' } } } }))).toThrow(/not valid/)
    const valid = { courses: { upsert: {}, removed: [rawCourses[2].id] }, paths: { upsert: {}, removed: [] } }
    m.admin.importOverrides(JSON.stringify(valid))
    expect(JSON.parse(storage.getItem(KEY))).toEqual(valid)
    expect(m.admin.getOverrideCount()).toBe(1)
  })
})
