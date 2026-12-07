import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { User } from '../src/models/User.js'
import { ADMIN_EMAIL, ORIGIN, client, makeApp, register, testConfig, useDb } from './helpers.js'

useDb()

describe('auth', () => {
  it('registers, sets the session cookie and never returns the hash', async () => {
    const c = client(makeApp())
    const res = await c.post('/api/auth/register', { name: '  Asha  ', email: ' Asha@Example.COM ', password: 'password123' })
    expect(res.status).toBe(201)
    expect(res.body.user).toEqual({
      id: expect.any(String), name: 'Asha', email: 'asha@example.com', role: 'student', avatar: null, createdAt: expect.any(String),
    })
    const cookie = res.headers['set-cookie'][0]
    expect(cookie).toMatch(/^linkbery_session=/)
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/SameSite=Lax/i)
    expect(cookie).toMatch(/Path=\//)
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|\$2[aby]\$/)

    const me = await c.get('/api/auth/me')
    expect(me.status).toBe(200)
    expect(me.body.user.email).toBe('asha@example.com')
    const stored = await User.findOne({ email: 'asha@example.com' }).select('+passwordHash').lean()
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$/)
  })

  it('validates register input with friendly field messages', async () => {
    const c = client(makeApp())
    const res = await c.post('/api/auth/register', { name: '', email: 'nope', password: 'short' })
    expect(res.status).toBe(400)
    expect(res.body.error.code).toBe('VALIDATION')
    expect(res.body.error.fields).toEqual({
      name: 'Please enter your name.',
      email: 'Please enter a valid email address.',
      password: 'Password must be at least 8 characters.',
    })
    const long = await c.post('/api/auth/register', { name: 'x'.repeat(81), email: 'a@b.co', password: 'password123' })
    expect(long.body.error.fields.name).toBe('Name must be 80 characters or fewer.')
  })

  it('rejects a duplicate email with 409', async () => {
    const app = makeApp()
    await register(client(app), { email: 'dup@example.com' })
    const res = await client(app).post('/api/auth/register', { name: 'B', email: 'DUP@example.com', password: 'password123' })
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('CONFLICT')
    expect(res.body.error.fields.email).toBeTruthy()
  })

  it('logs in, rejects wrong passwords and unknown emails with the same message', async () => {
    const app = makeApp()
    await register(client(app), { email: 'li@example.com', password: 'password123' })
    const c = client(app)
    const wrong = await c.post('/api/auth/login', { email: 'li@example.com', password: 'nope-nope' })
    const unknown = await c.post('/api/auth/login', { email: 'ghost@example.com', password: 'password123' })
    for (const r of [wrong, unknown]) {
      expect(r.status).toBe(401)
      expect(r.body.error).toEqual({ code: 'UNAUTHENTICATED', message: 'Invalid email or password' })
      expect(r.headers['set-cookie']).toBeUndefined()
    }
    const missing = await c.post('/api/auth/login', { email: '' })
    expect(missing.status).toBe(400)

    const ok = await c.post('/api/auth/login', { email: ' LI@example.com', password: 'password123' })
    expect(ok.status).toBe(200)
    expect(ok.body.user.email).toBe('li@example.com')
    expect((await c.get('/api/auth/me')).body.user.email).toBe('li@example.com')
  })

  it('logs out with 204 and clears the cookie; /me is null, never 401', async () => {
    const app = makeApp()
    const c = client(app)
    await register(c)
    const out = await c.post('/api/auth/logout')
    expect(out.status).toBe(204)
    expect(out.headers['set-cookie'][0]).toMatch(/linkbery_session=;/)
    const me = await c.get('/api/auth/me')
    expect(me.status).toBe(200)
    expect(me.body).toEqual({ user: null })
    expect((await c.get('/api/me/state')).status).toBe(401)
  })

  it('ignores tampered or foreign tokens', async () => {
    const app = makeApp()
    const res = await request(app).get('/api/auth/me').set('Cookie', 'linkbery_session=not-a-jwt')
    expect(res.body.user).toBeNull()
  })

  it('gives the admin role to ADMIN_EMAILS on register and login', async () => {
    const app = makeApp()
    const admin = await register(client(app), { email: ADMIN_EMAIL })
    expect(admin.role).toBe('admin')
    // Demoted in the database, promoted again on the next login.
    await User.updateOne({ email: ADMIN_EMAIL }, { role: 'student' })
    const res = await client(app).post('/api/auth/login', { email: ADMIN_EMAIL, password: 'password123' })
    expect(res.body.user.role).toBe('admin')
  })

  it('password change: wrong old password is 400; success re-issues the cookie and invalidates old sessions', async () => {
    const app = makeApp()
    const c = client(app)
    const user = await register(c, { email: 'pw@example.com' })
    const other = client(app)
    await other.post('/api/auth/login', { email: 'pw@example.com', password: user.password })
    expect((await other.get('/api/auth/me')).body.user).not.toBeNull()

    const bad = await c.post('/api/me/password', { oldPassword: 'wrong-one', newPassword: 'newpassword1' })
    expect(bad.status).toBe(400)
    expect(bad.body.error.fields.oldPassword).toBe('Your current password is incorrect.')
    const short = await c.post('/api/me/password', { oldPassword: user.password, newPassword: 'short' })
    expect(short.body.error.fields.newPassword).toBe('New password must be at least 8 characters.')

    const ok = await c.post('/api/me/password', { oldPassword: user.password, newPassword: 'newpassword1' })
    expect(ok.status).toBe(204)
    expect(ok.headers['set-cookie'][0]).toMatch(/^linkbery_session=/)
    expect((await c.get('/api/auth/me')).body.user.email).toBe('pw@example.com')
    expect((await other.get('/api/auth/me')).body.user).toBeNull()

    expect((await client(app).post('/api/auth/login', { email: 'pw@example.com', password: user.password })).status).toBe(401)
    expect((await client(app).post('/api/auth/login', { email: 'pw@example.com', password: 'newpassword1' })).status).toBe(200)
  })
})

describe('CSRF / origin check', () => {
  it('rejects mutating requests that are not JSON', async () => {
    const app = makeApp()
    const res = await request(app).post('/api/auth/login').type('form').send('email=a@b.co&password=x')
    expect(res.status).toBe(403)
    expect(res.body.error.code).toBe('FORBIDDEN')
    const noType = await request(app).post('/api/auth/logout')
    expect(noType.status).toBe(403)
    const text = await request(app).post('/api/auth/login').set('Content-Type', 'text/plain').send('{}')
    expect(text.status).toBe(403)
  })

  it('rejects a foreign Origin and accepts an allowed one or none', async () => {
    const app = makeApp()
    const body = JSON.stringify({ name: 'A', email: 'o@example.com', password: 'password123' })
    const evil = await request(app).post('/api/auth/register').set('Origin', 'https://evil.example').set('Content-Type', 'application/json').send(body)
    expect(evil.status).toBe(403)
    const good = await request(app).post('/api/auth/register').set('Origin', ORIGIN).set('Content-Type', 'application/json').send(body)
    expect(good.status).toBe(201)
    expect(good.headers['access-control-allow-origin']).toBe(ORIGIN)
    expect(good.headers['access-control-allow-credentials']).toBe('true')
  })

  it('lets GET requests through without a content type', async () => {
    const res = await request(makeApp()).get('/api/auth/me').set('Origin', 'https://evil.example')
    expect(res.status).toBe(200)
    expect(res.headers['access-control-allow-origin']).toBeUndefined()
  })
})

describe('errors and health', () => {
  it('returns 400 for malformed JSON and 404 JSON for unknown API routes', async () => {
    const app = makeApp()
    const bad = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email":')
    expect(bad.status).toBe(400)
    expect(bad.body.error.code).toBe('VALIDATION')
    const missing = await request(app).get('/api/nope')
    expect(missing.status).toBe(404)
    expect(missing.body.error.code).toBe('NOT_FOUND')
  })

  it('rejects bodies over 512 kB', async () => {
    const res = await client(makeApp()).post('/api/auth/login', { email: 'a@b.co', password: 'x'.repeat(600 * 1024) })
    expect(res.status).toBe(413)
    expect(res.body.error.code).toBe('VALIDATION')
  })

  it('reports health', async () => {
    const res = await request(makeApp({ dbMode: 'memory' })).get('/api/health')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ ok: true, db: 'memory', version: expect.any(String) })
  })

  it('sets security headers', async () => {
    const res = await request(makeApp()).get('/api/health')
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['x-powered-by']).toBeUndefined()
  })
})

describe('rate limits', () => {
  it('allows 20 auth attempts per 15 minutes per IP, then answers 429', async () => {
    const config = { ...loadConfig({ NODE_ENV: 'test', BCRYPT_COST: '4', CLIENT_ORIGIN: ORIGIN }) }
    const app = createApp({ config })
    const c = client(app)
    for (let i = 0; i < 20; i++) {
      const r = await c.post('/api/auth/login', { email: 'x@example.com', password: 'password123' })
      expect(r.status).toBe(401)
    }
    const blocked = await c.post('/api/auth/login', { email: 'x@example.com', password: 'password123' })
    expect(blocked.status).toBe(429)
    expect(blocked.body.error.code).toBe('RATE_LIMITED')
    // Other routes still work.
    expect((await c.get('/api/auth/me')).status).toBe(200)
  })

  it('limits everything else at the general rate', async () => {
    const config = testConfig()
    config.rateLimits = { ...config.rateLimits, general: { windowMs: 60000, max: 3 } }
    const c = client(createApp({ config }))
    for (let i = 0; i < 3; i++) expect((await c.get('/api/health')).status).toBe(200)
    expect((await c.get('/api/health')).status).toBe(429)
  })
})
