import { afterEach, describe, expect, it, vi } from 'vitest'
import { getAllCourses, getAllSkills } from './courses.js'
import { FALLBACK_NOTICE, analyzeJob, extractSkillsBasic, getUserSkills, matchSkill } from './skillGap.js'

const skillNames = new Set(getAllSkills().map((s) => s.name))
const JOB = `Data Analyst
We are looking for a Data Analyst to join our team.
Requirements:
- Strong SQL (Postgres) and Python (pandas)
- Dashboards in Tableau or Power BI
- Statistics and Excel
Nice to have:
- AWS and Docker
`

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function mockFetch(impl) {
  const fn = vi.fn(impl)
  vi.stubGlobal('fetch', fn)
  return fn
}
const okJson = (data) => ({ status: 200, ok: true, json: async () => data })
const hanging = (url, init) =>
  new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
  })

describe('matchSkill', () => {
  it('maps common job-ad terms onto existing Linkbery skills', () => {
    const cases = {
      JS: 'JavaScript', 'React.js': 'React', Node: 'Node.js', ML: 'Machine Learning', DL: 'Deep Learning',
      NLP: 'Natural Language Processing', AWS: 'Amazon Web Services', GCP: 'Cloud Platforms', Azure: 'Cloud Platforms',
      'Power BI': 'Data Visualization Software', Excel: 'Microsoft Excel', sql: 'SQL', Postgres: 'SQL', Mongo: 'NoSQL',
      Docker: 'Docker', K8s: 'Kubernetes', 'CI/CD': 'Continuous Integration', Git: 'Git', Figma: 'Figma',
      SEO: 'Search Engine Optimization', Agile: 'Agile Software Development', Scrum: 'Scrum (Software Development)',
      statistics: 'General Statistics', 'data viz': 'Data Visualization', 'python (pandas)': 'Python Programming',
      'Strong experience with Python': 'Python Programming', 'proficiency in SQL': 'SQL', Tableau: 'Tableau Software',
      ETL: 'Extract Transform Load (ETL)', 'machine-learning': 'Machine Learning',
    }
    for (const [input, expected] of Object.entries(cases)) expect(matchSkill(input), input).toBe(expected)
  })

  it('matches exact names case- and punctuation-insensitively', () => {
    expect(matchSkill('python programming')).toBe('Python Programming')
    expect(matchSkill('  NODE.JS ')).toBe('Node.js')
    expect(matchSkill('extract, transform, load (etl)')).toBe('Extract Transform Load (ETL)')
  })

  it('returns null for unknown skills and bad input', () => {
    expect(matchSkill('Fortran 77')).toBeNull()
    expect(matchSkill('')).toBeNull()
    expect(matchSkill(null)).toBeNull()
  })

  it('only ever returns skills that exist in the course data', () => {
    for (const s of ['js', 'ts', 'aws', 'gcp', 'power bi', 'k8s', 'ci cd', 'nlp', 'seo', 'scrum', 'excel', 'mongo', 'llm']) {
      const m = matchSkill(s)
      if (m) expect(skillNames.has(m), s).toBe(true)
    }
  })
})

describe('extractSkillsBasic', () => {
  it('finds skills, importance and the role without the network', () => {
    const r = extractSkillsBasic(JOB)
    expect(r.role).toBe('Data Analyst')
    const by = Object.fromEntries(r.skills.map((s) => [s.name, s.importance]))
    expect(by).toMatchObject({
      SQL: 'required', 'Python Programming': 'required', 'Tableau Software': 'required',
      'Data Visualization Software': 'required', 'General Statistics': 'required', 'Microsoft Excel': 'required',
      'Amazon Web Services': 'nice', Docker: 'nice',
    })
    for (const s of r.skills) expect(skillNames.has(s.name)).toBe(true)
  })

  it('marks "preferred" sentences as nice and reads labelled titles', () => {
    const r = extractSkillsBasic('Job title: Frontend Developer\nYou will build UIs with React and JavaScript. Experience with Figma is preferred.')
    expect(r.role).toBe('Frontend Developer')
    const by = Object.fromEntries(r.skills.map((s) => [s.name, s.importance]))
    expect(by.React).toBe('required')
    expect(by.JavaScript).toBe('required')
    expect(by.Figma).toBe('nice')
  })

  it('needs uppercase for one-letter languages', () => {
    expect(extractSkillsBasic('We use R and SQL every day for reporting work.').skills.map((s) => s.name)).toContain('R Programming')
    expect(extractSkillsBasic('Grade r report with sql every single day here.').skills.map((s) => s.name)).not.toContain('R Programming')
  })
})

describe('analyzeJob', () => {
  it('validates the text length', async () => {
    await expect(analyzeJob('too short')).rejects.toThrow('Paste at least a few sentences of the job description.')
    await expect(analyzeJob('x'.repeat(6001))).rejects.toThrow('That job description is too long (max 6000 characters).')
  })

  it('uses the AI result and compares with the skills the user has', async () => {
    const fetch = mockFetch(async () =>
      okJson({
        role: 'Data Analyst',
        skills: [
          { name: 'SQL', importance: 'required' },
          { name: 'Python', importance: 'required' },
          { name: 'Tableau', importance: 'nice' },
          { name: 'Looker Modeling Language Wizardry', importance: 'required' },
        ],
      }),
    )
    const r = await analyzeJob(JOB, { haveSkills: ['sql'] })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe('/api/skill-gap')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ text: JOB.trim() })
    expect(r.source).toBe('ai')
    expect(r.notice).toBeNull()
    expect(r.role).toBe('Data Analyst')
    expect(r.skills[0]).toEqual({ name: 'SQL', importance: 'required', matched: 'SQL', have: true })
    expect(r.have).toEqual(['SQL'])
    expect(r.missing).toEqual(['Python Programming', 'Tableau Software'])
    expect(r.unmatched).toEqual(['Looker Modeling Language Wizardry'])
    expect(r.courses.length).toBeGreaterThan(0)
    expect(r.courses.length).toBeLessThanOrEqual(6)
    const covered = new Set(r.courses.flatMap((c) => c.covers))
    expect(covered).toEqual(new Set(['Python Programming', 'Tableau Software']))
  })

  it('falls back to basic matching on a non-200 response', async () => {
    mockFetch(async () => ({ status: 503, ok: false, json: async () => ({ error: 'x' }) }))
    const r = await analyzeJob(JOB)
    expect(r.source).toBe('basic')
    expect(r.notice).toBe(FALLBACK_NOTICE)
    expect(r.missing).toContain('SQL')
  })

  it('falls back on a network error or a malformed response', async () => {
    mockFetch(async () => {
      throw new TypeError('Failed to fetch')
    })
    expect((await analyzeJob(JOB)).source).toBe('basic')
    mockFetch(async () => okJson({ skills: 'nope' }))
    expect((await analyzeJob(JOB)).source).toBe('basic')
  })

  it('falls back after the timeout', async () => {
    mockFetch(hanging)
    const r = await analyzeJob(JOB, { timeoutMs: 20 })
    expect(r.source).toBe('basic')
  })

  it('rejects with an AbortError when the caller aborts', async () => {
    mockFetch(hanging)
    const controller = new AbortController()
    const p = analyzeJob(JOB, { signal: controller.signal })
    controller.abort()
    await expect(p).rejects.toMatchObject({ name: 'AbortError' })
    await expect(analyzeJob(JOB, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('puts required missing skills first and weights them in the course cover', async () => {
    mockFetch(async () => okJson({ role: null, skills: [{ name: 'Figma', importance: 'nice' }, { name: 'Kubernetes', importance: 'required' }] }))
    const r = await analyzeJob(JOB)
    expect(r.missing).toEqual(['Kubernetes', 'Figma'])
    expect(r.courses[0].covers).toContain('Kubernetes')
  })

  it('warns in development for unknown option keys', async () => {
    mockFetch(async () => okJson({ role: null, skills: [] }))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await analyzeJob(JOB, { have: ['SQL'] })
    expect(warn.mock.calls[0][0]).toMatch(/analyzeJob.*"have"/)
  })
})

describe('getUserSkills', () => {
  it('collects skills from completed courses only, most frequent first', () => {
    const [a, b, c] = getAllCourses()
    const skills = getUserSkills({
      [a.id]: { status: 'completed' },
      [b.id]: { status: 'completed' },
      [c.id]: { status: 'planning' },
      'no-such-course': { status: 'completed' },
    })
    const shared = a.skills.filter((s) => b.skills.includes(s))
    expect(new Set(skills)).toEqual(new Set([...a.skills, ...b.skills]))
    if (shared.length) expect(shared).toContain(skills[0])
    expect(getUserSkills({})).toEqual([])
    expect(getUserSkills(null)).toEqual([])
  })
})
