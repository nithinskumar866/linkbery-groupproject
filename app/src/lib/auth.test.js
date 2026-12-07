import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeServer } from './test-utils.js'

const auth = await import('./auth.js')
const session = await import('./session.js')
const saved = await import('./saved.js')
const { getAllCourses } = await import('./courses.js')

const [c1] = getAllCourses()
let server

beforeEach(() => {
  session.resetSession()
  server = installFakeServer()
})
afterEach(() => vi.unstubAllGlobals())

describe('initAuth', () => {
  it('a guest stays a guest', async () => {
    await expect(auth.initAuth()).resolves.toEqual({ user: null, offline: false })
    expect(auth.getCurrentUser()).toBeNull()
    expect(auth.isServerReachable()).toBe(true)
  })

  it('restores the session and hydrates the account data from /api/me/state', async () => {
    server.addUser({ name: 'Ada', email: 'ada@x.io', data: { saved: [c1.id, 'no-such-course'], progress: { [c1.id]: { status: 'completed', updatedAt: '2026-01-02T00:00:00.000Z' } } } })
    await auth.logIn({ email: 'ada@x.io', password: 'password1' })
    session.resetSession() // a fresh page load: the cookie is still there

    const result = await auth.initAuth()
    expect(result.offline).toBe(false)
    expect(result.user).toMatchObject({ name: 'Ada', email: 'ada@x.io', role: 'student' })
    expect(saved.getSavedIds()).toEqual([c1.id]) // unknown ids are dropped
    expect(server.requests.map((r) => r.path)).toEqual(expect.arrayContaining(['/api/auth/me', '/api/me/state']))
  })

  it('with the server down it resolves as an offline guest and never throws', async () => {
    server.down = true
    await expect(auth.initAuth()).resolves.toEqual({ user: null, offline: true })
    expect(auth.isServerReachable()).toBe(false)
    expect(saved.getSavedIds()).toEqual([])
  })

  it('gives up after the timeout when the server stalls', async () => {
    server.hang = true
    const started = Date.now()
    await expect(auth.initAuth({ timeoutMs: 50 })).resolves.toEqual({ user: null, offline: true })
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('a server error (not a network failure) still counts as reachable', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    server.failNext(500, 'INTERNAL', 'Boom')
    await expect(auth.initAuth()).resolves.toEqual({ user: null, offline: false })
    err.mockRestore()
  })
})

describe('accounts', () => {
  it('signs up with validation, normalises the email and starts a session', async () => {
    await expect(auth.signUp({ name: '', email: 'a@x.io', password: 'password1' })).rejects.toThrow('Please enter your name.')
    await expect(auth.signUp({ name: 'A', email: 'nope', password: 'password1' })).rejects.toThrow('Please enter a valid email address.')
    await expect(auth.signUp({ name: 'A', email: 'a@x.io', password: 'short12' })).rejects.toThrow('Password must be at least 8 characters.')
    expect(server.requests).toHaveLength(0)

    const listener = vi.fn()
    const unsub = auth.subscribeAuth(listener)
    const user = await auth.signUp({ name: ' Ada ', email: ' ADA@X.io ', password: 'password1' })
    expect(user).toMatchObject({ name: 'Ada', email: 'ada@x.io', role: 'student' })
    expect(Object.keys(user).sort()).toEqual(['avatar', 'createdAt', 'email', 'id', 'name', 'role'])
    expect(auth.getCurrentUser()).toBe(user)
    expect(auth.getCurrentUser()).toBe(auth.getCurrentUser())
    expect(listener).toHaveBeenCalledWith(user)
    expect(auth.isAdmin()).toBe(false)
    unsub()
  })

  it('shows the server’s messages for duplicate emails and wrong passwords', async () => {
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    await auth.logOut()
    await expect(auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })).rejects.toThrow(/already exists/)
    await expect(auth.logIn({ email: 'a@x.io', password: 'wrong-password' })).rejects.toThrow('Invalid email or password')
    await expect(auth.logIn({ email: '', password: '' })).rejects.toThrow('Please enter your email and password.')
    expect(auth.getCurrentUser()).toBeNull()
  })

  it('admin@linkbery.dev is an admin; isAdmin reads the role', async () => {
    const user = await auth.signUp({ name: 'Admin', email: 'admin@linkbery.dev', password: 'password1' })
    expect(user.role).toBe('admin')
    expect(auth.isAdmin()).toBe(true)
    expect(auth.isAdmin({ role: 'student' })).toBe(false)
    expect(auth.isAdmin(null)).toBe(false)
  })

  it('logging out clears the user and their cached data', async () => {
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    await saved.toggleSaved(c1.id)
    expect(saved.getSavedIds()).toEqual([c1.id])
    await auth.logOut()
    expect(auth.getCurrentUser()).toBeNull()
    expect(saved.getSavedIds()).toEqual([])
    await auth.logIn({ email: 'a@x.io', password: 'password1' })
    expect(saved.getSavedIds()).toEqual([c1.id]) // it was on the server all along
  })

  it('stays logged in when logging out fails because the server is unreachable', async () => {
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    server.down = true
    await expect(auth.logOut()).rejects.toThrow(/can’t be reached/)
    expect(auth.getCurrentUser()).not.toBeNull()
  })

  it('updates the profile and changes the password', async () => {
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    const before = auth.getCurrentUser()
    const updated = await auth.updateProfile({ name: '  New Name ', avatar: '/images/pic-1.jpg' })
    expect(updated).toMatchObject({ id: before.id, name: 'New Name', avatar: '/images/pic-1.jpg' })
    expect(server.requests.at(-1)).toMatchObject({ method: 'PATCH', path: '/api/me', body: { name: 'New Name', avatar: '/images/pic-1.jpg' } })
    await expect(auth.updateProfile({ email: 'bad' })).rejects.toThrow('Please enter a valid email address.')

    await expect(auth.changePassword({ oldPassword: 'password1', newPassword: 'short' })).rejects.toThrow('New password must be at least 8 characters.')
    await expect(auth.changePassword({ oldPassword: 'nope-nope', newPassword: 'password2' })).rejects.toThrow('Your current password is incorrect.')
    await expect(auth.changePassword({ oldPassword: 'password1', newPassword: 'password2' })).resolves.toBeUndefined()
    await auth.logOut()
    await expect(auth.logIn({ email: 'a@x.io', password: 'password2' })).resolves.toMatchObject({ name: 'New Name' })
  })

  it('requires a session for profile changes', async () => {
    await expect(auth.updateProfile({ name: 'X' })).rejects.toThrow('Please log in first.')
    await expect(auth.changePassword({ oldPassword: 'a', newPassword: 'password2' })).rejects.toThrow('Please log in first.')
  })

  it('an expired session logs out locally and tells the UI', async () => {
    const expired = vi.fn()
    auth.onSessionExpired(expired)
    await auth.signUp({ name: 'A', email: 'a@x.io', password: 'password1' })
    server.expireSession()
    await expect(saved.toggleSaved(c1.id)).rejects.toThrow(/session has expired/)
    expect(auth.getCurrentUser()).toBeNull()
    expect(expired).toHaveBeenCalledTimes(1)
    auth.onSessionExpired(null)
  })
})
