// Shared test setup: a fresh database per file, emptied before every test, and
// a cookie-keeping client that always sends JSON (as the CSRF check requires).
import { randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, inject } from 'vitest'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { Review } from '../src/models/Review.js'
import { User } from '../src/models/User.js'
import { ORIGINAL_COURSES, ORIGINAL_PATHS } from '../src/services/catalog.js'

export const ORIGIN = 'http://localhost:5183'
export const ADMIN_EMAIL = 'admin@linkbery.dev'

export function useDb() {
  beforeAll(async () => {
    await mongoose.connect(inject('mongoUri'), { dbName: `test-${randomUUID()}` })
    await Promise.all([User.init(), Review.init()])
  })
  beforeEach(async () => {
    const collections = await mongoose.connection.db.collections()
    await Promise.all(collections.map((c) => c.deleteMany({})))
  })
  afterAll(async () => {
    await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  })
}

const HIGH = { windowMs: 60000, max: 100000 }

export function testConfig(overrides = {}, env = {}) {
  const config = loadConfig({ NODE_ENV: 'test', BCRYPT_COST: '4', ADMIN_EMAILS: ADMIN_EMAIL, CLIENT_ORIGIN: ORIGIN, ...env })
  config.rateLimits = { auth: HIGH, skillGap: HIGH, general: HIGH }
  return { ...config, ...overrides }
}

export const makeApp = (overrides, env) => createApp({ config: testConfig(overrides, env) })

/** A supertest agent (keeps cookies) whose write methods always send Content-Type: application/json. */
export function client(app) {
  const agent = request.agent(app)
  const write = (method) => (url, body) => {
    const req = agent[method](url).set('Content-Type', 'application/json')
    return body === undefined ? req : req.send(JSON.stringify(body))
  }
  return { agent, get: (url) => agent.get(url), post: write('post'), put: write('put'), patch: write('patch'), del: write('delete') }
}

let n = 0
export async function register(c, overrides = {}) {
  n++
  const body = { name: `Learner ${n}`, email: `learner${n}-${randomUUID().slice(0, 6)}@example.com`, password: 'password123', ...overrides }
  const res = await c.post('/api/auth/register', body)
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`)
  return { ...res.body.user, password: body.password }
}

export async function newUser(app, overrides) {
  const c = client(app)
  const user = await register(c, overrides)
  return { c, user }
}

export const COURSES = ORIGINAL_COURSES
export const PATHS = ORIGINAL_PATHS
export const PAID = ORIGINAL_COURSES.filter((c) => c.price === 'Paid')
export const C1 = ORIGINAL_COURSES[0].id
export const C2 = ORIGINAL_COURSES[1].id
export const C3 = ORIGINAL_COURSES[2].id
