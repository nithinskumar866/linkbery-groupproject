import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import rawCourses from '../data/courses.json'
import rawPaths from '../data/paths.json'
import { installFakeServer } from './test-utils.js'

/**
 * Fresh copies of the modules, as after a page reload: main.jsx loads the
 * catalogue overrides from the server before courses.js / paths.js are imported.
 */
async function reload({ login = 'admin@linkbery.dev' } = {}) {
  vi.resetModules()
  const overrides = await import('./overrides.js')
  await overrides.loadCatalogOverrides()
  const auth = await import('./auth.js')
  await auth.initAuth()
  if (login && !auth.getCurrentUser()) await auth.logIn({ email: login, password: 'password1' })
  return {
    auth,
    overrides,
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
let server
beforeEach(async () => {
  server = installFakeServer()
  server.addUser({ name: 'Admin', email: 'admin@linkbery.dev', role: 'admin' })
  server.addUser({ name: 'Student', email: 'student@x.io' })
  // The fake server keeps overrides in memory: mirror successful admin calls into it.
  const original = server.fetch.getMockImplementation()
  server.fetch.mockImplementation(async (path, init = {}) => {
    const res = await original(path, init)
    if (res.ok && String(path).startsWith('/api/admin/')) mirror(init.method, String(path), init.body ? JSON.parse(init.body) : undefined)
    return res
  })
  m = await reload()
})
afterEach(() => vi.unstubAllGlobals())

function mirror(method, path, body) {
  const o = server.overrides
  const [, , , kind, id, action] = path.split('/') // "", api, admin, courses|paths|reset|import, id, restore
  if (kind === 'reset') {
    o.courses = { upsert: {}, removed: [] }
    o.paths = { upsert: {}, removed: [] }
    return
  }
  if (kind === 'import') {
    o.courses = body.courses
    o.paths = body.paths
    return
  }
  const section = o[kind]
  const key = decodeURIComponent(id)
  if (method === 'PUT') {
    section.upsert[key] = kind === 'courses' ? body.course : body.path
    section.removed = section.removed.filter((x) => x !== key)
  } else if (method === 'DELETE') {
    if (!section.removed.includes(key)) section.removed.push(key)
  } else if (action === 'restore') {
    delete section.upsert[key]
    section.removed = section.removed.filter((x) => x !== key)
  }
}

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
  it('needs an admin account', async () => {
    await m.auth.logOut()
    await expect(m.admin.saveCourse(NEW_COURSE)).rejects.toThrow('Please log in to use the admin page')
    await m.auth.logIn({ email: 'student@x.io', password: 'password1' })
    await expect(m.admin.saveCourse(NEW_COURSE)).rejects.toThrow(/Only Linkbery admins/)
    expect(server.requests.some((r) => r.path.startsWith('/api/admin/'))).toBe(false)
  })

  it('adds, edits, removes and restores courses on the server with statuses', async () => {
    expect(m.admin.needsReload()).toBe(false)
    expect(m.admin.getOverrideCount()).toBe(0)
    const before = m.admin.getAdminCourses()
    expect(m.admin.getAdminCourses()).toBe(before)
    expect(before.every((x) => x.status === 'original')).toBe(true)

    await m.admin.saveCourse(NEW_COURSE, { isNew: true })
    expect(server.requests.at(-1)).toMatchObject({ method: 'PUT', path: `/api/admin/courses/${NEW_COURSE.id}`, body: { isNew: true } })
    expect(m.admin.needsReload()).toBe(true)
    const added = m.admin.getAdminCourses().find((x) => x.course.id === NEW_COURSE.id)
    expect(added.status).toBe('added')
    expect(added.course).toMatchObject({ skills: ['Unit Testing', 'Software Testing'], rating: 4.5, reviewCount: null, description: null, source: 'admin' })
    await expect(m.admin.saveCourse(NEW_COURSE, { isNew: true })).rejects.toThrow(/already exists/)
    await expect(m.admin.saveCourse({ ...NEW_COURSE, id: 'other-id', url: rawCourses[0].url })).rejects.toThrow(/already uses this URL/)
    await expect(m.admin.saveCourse({ ...NEW_COURSE, title: '' })).rejects.toThrow('Title is required.')

    const first = rawCourses[0]
    await m.admin.saveCourse({ ...first, title: 'Renamed' })
    await m.admin.removeCourse(rawCourses[1].id)
    const statuses = Object.fromEntries(m.admin.getAdminCourses().map((x) => [x.course.id, x.status]))
    expect(statuses[first.id]).toBe('edited')
    expect(statuses[rawCourses[1].id]).toBe('removed')
    expect(m.admin.getAdminCourses()).toHaveLength(rawCourses.length + 1)
    expect(m.admin.getOverrideCount()).toBe(3)

    await m.admin.saveCourse(first)
    expect(m.admin.getOverrideCount()).toBe(2)
    await m.admin.restoreCourse(rawCourses[1].id)
    await m.admin.restoreCourse(NEW_COURSE.id)
    expect(m.admin.getOverrideCount()).toBe(0)
    expect(m.admin.getAdminCourses().some((x) => x.course.id === NEW_COURSE.id)).toBe(false)
  })

  it('a rejected save changes nothing and shows the server message', async () => {
    server.failNext(400, 'VALIDATION', 'Price must be Free, Free to audit or Paid.', { price: 'Unknown price' })
    const err = await m.admin.saveCourse(NEW_COURSE, { isNew: true }).catch((e) => e)
    expect(err).toMatchObject({ message: 'Price must be Free, Free to audit or Paid.', fields: { price: 'Unknown price' } })
    expect(m.admin.getOverrideCount()).toBe(0)
    expect(m.admin.needsReload()).toBe(false)
  })

  it('applies the server overrides to courses.js and paths.js after a reload', async () => {
    const sqlCourse = 'the-structured-query-language-sql'
    await m.admin.saveCourse(NEW_COURSE)
    await m.admin.saveCourse({ ...rawCourses[0], title: 'Renamed' })
    const path = structuredClone(rawPaths[0])
    path.title = 'Edited path'
    await m.admin.savePath(path)
    expect(server.requests.at(-1)).toMatchObject({ method: 'PUT', path: `/api/admin/paths/${path.id}`, body: { path: { title: 'Edited path' } } })
    await m.admin.removeCourse(sqlCourse)
    await expect(m.admin.savePath(path)).rejects.toThrow(/unknown courseId/)
    await m.admin.removePath(rawPaths[1].id)
    // Nothing changes until the reload.
    expect(m.courses.getCourseById(NEW_COURSE.id)).toBeUndefined()

    m = await reload()
    expect(m.admin.needsReload()).toBe(false)
    expect(m.courses.getCourseById(NEW_COURSE.id)?.title).toBe('Intro to Testing')
    expect(m.courses.getCourseById(rawCourses[0].id).title).toBe('Renamed')
    expect(m.courses.getCourseById(sqlCourse)).toBeUndefined()
    expect(m.courses.getAllCourses()).toHaveLength(rawCourses.length)
    expect(m.courses.searchCourses({ query: 'intro to testing' })[0].id).toBe(NEW_COURSE.id)
    expect(m.paths.getPathById(rawPaths[0].id).title).toBe('Edited path')
    expect(m.paths.getPathById(rawPaths[1].id)).toBeUndefined()
    for (const p of m.paths.getAllPaths()) for (const s of p.steps) expect(m.courses.getCourseById(s.courseId)).toBeDefined()

    const exported = JSON.parse(m.admin.exportCoursesJson())
    expect(exported.map((c) => c.id)).toEqual(m.courses.getAllCourses().map((c) => c.id))
    expect(JSON.parse(m.admin.exportPathsJson()).map((p) => p.id)).toEqual(m.paths.getAllPaths().map((p) => p.id))

    await m.admin.resetOverrides()
    expect(server.requests.at(-1)).toMatchObject({ method: 'POST', path: '/api/admin/reset' })
    expect(m.admin.needsReload()).toBe(true)
    m = await reload()
    expect(m.courses.getAllCourses()).toEqual(rawCourses)
  })

  it('uses the bundled data when the server is down or sends junk', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    server.overrides.courses = { upsert: { [rawCourses[0].id]: { ...rawCourses[0], level: 'Wizard' }, 'x-y': 'junk', mismatch: { ...rawCourses[0] } }, removed: 'all' }
    server.overrides.paths = 42
    m = await reload()
    expect(m.courses.getAllCourses()).toEqual(rawCourses)
    expect(m.paths.getAllPaths().map((p) => p.id)).toEqual(rawPaths.map((p) => p.id))

    server.overrides.courses = { upsert: {}, removed: [rawCourses[0].id] }
    server.down = true
    m = await reload({ login: null })
    expect(m.courses.getAllCourses()).toEqual(rawCourses)
    warn.mockRestore()
  })

  it('imports overrides and rejects bad files', async () => {
    await expect(m.admin.importOverrides('nope')).rejects.toThrow('That is not valid JSON.')
    await expect(m.admin.importOverrides('[]')).rejects.toThrow(/does not look like/)
    await expect(m.admin.importOverrides(JSON.stringify({ courses: { upsert: { a: { id: 'b' } } } }))).rejects.toThrow(/different id/)
    const { id: _ignored, ...rest } = NEW_COURSE
    void _ignored
    await expect(m.admin.importOverrides(JSON.stringify({ courses: { upsert: { 'z-z': { ...rest, id: 'z-z' } } } }))).rejects.toThrow(/not valid/)
    const valid = { courses: { upsert: {}, removed: [rawCourses[2].id] }, paths: { upsert: {}, removed: [] } }
    await m.admin.importOverrides(JSON.stringify(valid))
    expect(server.requests.at(-1)).toMatchObject({ method: 'POST', path: '/api/admin/import', body: valid })
    expect(m.admin.getOverrideCount()).toBe(1)
  })
})
