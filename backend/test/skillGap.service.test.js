import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanModelOutput, handleSkillGap, splitSkillName } from '../src/services/skillGap.js'

const TEXT = 'We need a data analyst with SQL, Python and Tableau or Power BI experience.'
const ENV = { OLLAMA_URL: 'http://ollama.test:11434/' }
const reply = (content, ok = true) => vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => ({ message: { content } }) }))

afterEach(() => vi.useRealTimers())

describe('handleSkillGap', () => {
  it('rejects missing, short and long text with 400', async () => {
    const f = vi.fn()
    expect((await handleSkillGap(null, ENV, f)).status).toBe(400)
    expect((await handleSkillGap({ text: 'short' }, ENV, f)).status).toBe(400)
    expect((await handleSkillGap({ text: 'x'.repeat(6001) }, ENV, f)).status).toBe(400)
    expect(f).not.toHaveBeenCalled()
  })

  it('returns 503 when OLLAMA_URL is not set', async () => {
    const r = await handleSkillGap({ text: TEXT }, {}, vi.fn())
    expect(r.status).toBe(503)
    expect(r.json.error).toBeTruthy()
  })

  it('calls Ollama /api/chat and returns cleaned skills', async () => {
    const f = reply(JSON.stringify({
      role: 'Data Analyst',
      skills: [
        { name: 'SQL', importance: 'required' },
        { name: 'sql', importance: 'required' },
        { name: 'Tableau or Power BI', importance: 'preferred' },
        { name: 'HTML/CSS', importance: 'required' },
        { name: 'CI/CD', importance: 'required' },
        'Python',
        { name: 'x'.repeat(80) },
        { nonsense: true },
      ],
      extra: 'ignored',
    }))
    const r = await handleSkillGap({ text: `  ${TEXT}  ` }, ENV, f)
    expect(r.status).toBe(200)
    expect(r.json.role).toBe('Data Analyst')
    expect(r.json.skills).toEqual([
      { name: 'SQL', importance: 'required' },
      { name: 'Tableau', importance: 'nice' },
      { name: 'Power BI', importance: 'nice' },
      { name: 'HTML', importance: 'required' },
      { name: 'CSS', importance: 'required' },
      { name: 'CI/CD', importance: 'required' },
      { name: 'Python', importance: 'required' },
      { name: 'x'.repeat(60), importance: 'required' },
    ])
    expect(Object.keys(r.json)).toEqual(['role', 'skills'])

    const [url, init] = f.mock.calls[0]
    expect(url).toBe('http://ollama.test:11434/api/chat')
    const body = JSON.parse(init.body)
    expect(body).toMatchObject({ model: 'llama3.1:8b', stream: false, format: 'json', options: { temperature: 0 } })
    expect(body.messages[0].role).toBe('system')
    expect(body.messages[1].content).toContain(TEXT)
    expect(init.headers.Authorization).toBeUndefined()
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it('sends the API key and model from env', async () => {
    const f = reply('{"role":null,"skills":[]}')
    const r = await handleSkillGap({ text: TEXT }, { ...ENV, OLLAMA_MODEL: 'other:1b', OLLAMA_API_KEY: 'k123' }, f)
    expect(r).toEqual({ status: 200, json: { role: null, skills: [] } })
    expect(f.mock.calls[0][1].headers.Authorization).toBe('Bearer k123')
    expect(JSON.parse(f.mock.calls[0][1].body).model).toBe('other:1b')
  })

  it('caps the list at 40 skills', async () => {
    const skills = Array.from({ length: 50 }, (_, i) => ({ name: `Skill ${i}`, importance: 'required' }))
    const r = await handleSkillGap({ text: TEXT }, ENV, reply(JSON.stringify({ role: null, skills })))
    expect(r.json.skills).toHaveLength(40)
  })

  it('returns 502 for Ollama errors, bad output and network failures', async () => {
    const err = { status: 502, json: { error: 'The AI service did not respond.' } }
    expect(await handleSkillGap({ text: TEXT }, ENV, reply('{}', false))).toEqual(err)
    expect(await handleSkillGap({ text: TEXT }, ENV, reply('not json at all'))).toEqual(err)
    expect(await handleSkillGap({ text: TEXT }, ENV, reply('{"skills":"SQL"}'))).toEqual(err)
    const failing = vi.fn(async () => {
      throw new Error('ECONNREFUSED')
    })
    expect(await handleSkillGap({ text: TEXT }, ENV, failing)).toEqual(err)
  })

  it('times out after 25 seconds', async () => {
    vi.useFakeTimers()
    const f = vi.fn((url, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('aborted')))
    }))
    const p = handleSkillGap({ text: TEXT }, ENV, f)
    await vi.advanceTimersByTimeAsync(25000)
    expect((await p).status).toBe(502)
  })
})

describe('output cleaning', () => {
  it('splits alternatives but keeps known codes', () => {
    expect(splitSkillName('Tableau or Power BI')).toEqual(['Tableau', 'Power BI'])
    expect(splitSkillName('AWS/GCP')).toEqual(['AWS', 'GCP'])
    expect(splitSkillName('TCP/IP')).toEqual(['TCP/IP'])
    expect(splitSkillName(' "Python", ')).toEqual(['Python'])
  })

  it('accepts nested answers and treats "null" roles as null', () => {
    expect(cleanModelOutput({ role: 'null', skills: [] })).toEqual({ role: null, skills: [] })
    expect(cleanModelOutput({ result: { role: 'Dev', skills: ['Go'] } })).toEqual({ role: 'Dev', skills: [{ name: 'Go', importance: 'required' }] })
    expect(cleanModelOutput([])).toBeNull()
  })
})
