import { describe, expect, it, vi } from 'vitest'
import { client, makeApp, useDb } from './helpers.js'

useDb()

const TEXT = 'We are hiring a data analyst with strong SQL and Python skills. Tableau is a plus.'
const OLLAMA = { OLLAMA_URL: 'http://ollama.test:11434', OLLAMA_MODEL: '', OLLAMA_API_KEY: '' }
const reply = (content, ok = true) => vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => ({ message: { content } }) }))

describe('POST /api/skill-gap', () => {
  it('returns { role, skills } from the model', async () => {
    const fetch = reply(JSON.stringify({ role: 'Data Analyst', skills: [{ name: 'SQL', importance: 'required' }, { name: 'Tableau', importance: 'preferred' }] }))
    const res = await client(makeApp({ ollama: OLLAMA, fetch })).post('/api/skill-gap', { text: TEXT })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ role: 'Data Analyst', skills: [{ name: 'SQL', importance: 'required' }, { name: 'Tableau', importance: 'nice' }] })
    expect(fetch.mock.calls[0][0]).toBe('http://ollama.test:11434/api/chat')
  })

  it('returns 400 VALIDATION for short or missing text without calling the model', async () => {
    const fetch = vi.fn()
    const c = client(makeApp({ ollama: OLLAMA, fetch }))
    const res = await c.post('/api/skill-gap', { text: 'too short' })
    expect(res.status).toBe(400)
    expect(res.body.error).toEqual({
      code: 'VALIDATION',
      message: 'Paste at least a few sentences of the job description.',
      fields: { text: 'Paste at least a few sentences of the job description.' },
    })
    expect((await c.post('/api/skill-gap', {})).status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('returns 503 AI_UNAVAILABLE when OLLAMA_URL is not set', async () => {
    const res = await client(makeApp({ ollama: { OLLAMA_URL: '' }, fetch: vi.fn() })).post('/api/skill-gap', { text: TEXT })
    expect(res.status).toBe(503)
    expect(res.body.error).toEqual({ code: 'AI_UNAVAILABLE', message: 'The AI service is not configured.' })
  })

  it('returns 502 AI_UNAVAILABLE on bad model output or a network error', async () => {
    const bad = await client(makeApp({ ollama: OLLAMA, fetch: reply('not json') })).post('/api/skill-gap', { text: TEXT })
    expect(bad.status).toBe(502)
    expect(bad.body.error).toEqual({ code: 'AI_UNAVAILABLE', message: 'The AI service did not respond.' })
    const down = vi.fn(async () => {
      throw new Error('ECONNREFUSED')
    })
    expect((await client(makeApp({ ollama: OLLAMA, fetch: down })).post('/api/skill-gap', { text: TEXT })).status).toBe(502)
  })

  it('is rate limited per IP', async () => {
    const config = { windowMs: 60000, max: 2 }
    const limited = makeApp({ ollama: OLLAMA, fetch: reply('{"role":null,"skills":[]}'), rateLimits: { auth: config, skillGap: config, general: { windowMs: 60000, max: 1000 } } })
    const c = client(limited)
    expect((await c.post('/api/skill-gap', { text: TEXT })).status).toBe(200)
    expect((await c.post('/api/skill-gap', { text: TEXT })).status).toBe(200)
    const blocked = await c.post('/api/skill-gap', { text: TEXT })
    expect(blocked.status).toBe(429)
    expect(blocked.body.error.code).toBe('RATE_LIMITED')
  })
})
