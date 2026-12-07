import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeServer, installMemoryStorage } from './test-utils.js'

const storage = installMemoryStorage()
const auth = await import('./auth.js')
const session = await import('./session.js')
const saved = await import('./saved.js')
const progress = await import('./progress.js')
const migration = await import('./migration.js')
const { getAllCourses } = await import('./courses.js')

const [c1, c2, c3] = getAllCourses().map((c) => c.id)
let server

/** What round 1–3 left in the browser for one local account. */
function seedLegacy(localId, email, { saved: s = [c1, 'gone-course'], progress: p = { [c2]: { status: 'completed', updatedAt: '2025-12-01T00:00:00.000Z' } } } = {}) {
  const users = JSON.parse(storage.getItem('linkbery.users') ?? '[]')
  users.push({ id: localId, email, name: 'Old', salt: 'x', hash: 'y' })
  storage.setItem('linkbery.users', JSON.stringify(users))
  storage.setItem('linkbery.session', JSON.stringify({ userId: localId }))
  storage.setItem(`linkbery.saved.${localId}`, JSON.stringify(s))
  storage.setItem(`linkbery.progress.${localId}`, JSON.stringify(p))
  storage.setItem(`linkbery.notes.${localId}`, JSON.stringify({ [c3]: { text: 'old note', updatedAt: '2025-12-01T00:00:00.000Z' } }))
  storage.setItem(`linkbery.notifications.${localId}`, '[]')
}

beforeEach(() => {
  storage.clear()
  session.resetSession()
  server = installFakeServer({ knownCourse: (id) => getAllCourses().some((c) => c.id === id) })
})
afterEach(() => vi.unstubAllGlobals())

describe('importing old browser data', () => {
  it('finds nothing for guests or clean browsers', async () => {
    expect(migration.findLegacyData()).toBeNull()
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    expect(migration.findLegacyData()).toBeNull()
  })

  it('matches the old account by email and imports it once', async () => {
    seedLegacy('local-1', 'a@x.io')
    seedLegacy('local-2', 'other@x.io', { saved: [c3] })
    storage.setItem('linkbery.theme', 'dark')
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })

    const found = migration.findLegacyData()
    expect(found).toMatchObject({ localId: 'local-1', counts: { saved: 2, progress: 1, notes: 1 }, total: 4 })

    const imported = await migration.importLegacyData(found)
    expect(server.requests.at(-1)).toMatchObject({
      method: 'POST',
      path: '/api/me/import',
      body: { saved: [c1, 'gone-course'], progress: { [c2]: { status: 'completed' } }, notes: { [c3]: { text: 'old note' } } },
    })
    expect(imported).toMatchObject({ saved: 1, progress: 1, notes: 1 })
    // The merged state from the answer is applied straight away.
    expect(saved.getSavedIds()).toEqual([c1])
    expect(progress.getStatus(c2)).toBe('completed')
    // Old keys for that account are gone; other accounts and the theme stay.
    expect(storage.getItem('linkbery.saved.local-1')).toBeNull()
    expect(storage.getItem('linkbery.notifications.local-1')).toBeNull()
    expect(storage.getItem('linkbery.saved.local-2')).not.toBeNull()
    expect(JSON.parse(storage.getItem('linkbery.users')).map((u) => u.id)).toEqual(['local-2'])
    expect(storage.getItem('linkbery.theme')).toBe('dark')
    expect(migration.findLegacyData()).toBeNull()
  })

  it('offers the only old account even with another email, but not one of several', async () => {
    seedLegacy('local-1', 'old@x.io')
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    expect(migration.findLegacyData()?.localId).toBe('local-1')
    seedLegacy('local-2', 'someone@x.io')
    expect(migration.findLegacyData()).toBeNull()
  })

  it('"Not now" hides it for this account and keeps the data; a failed import keeps it too', async () => {
    seedLegacy('local-1', 'a@x.io')
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    server.down = true
    await expect(migration.importLegacyData()).rejects.toThrow(/Can’t reach Linkbery/)
    expect(storage.getItem('linkbery.saved.local-1')).not.toBeNull()
    expect(migration.findLegacyData()).not.toBeNull()

    migration.dismissLegacyData()
    expect(migration.findLegacyData()).toBeNull()
    expect(storage.getItem('linkbery.saved.local-1')).not.toBeNull()
  })
})
