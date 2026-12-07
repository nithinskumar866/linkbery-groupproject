// Skill extraction for the job skill-gap finder (CONTRACT.md section 14).
// Plain ESM with no dependencies (Node 20 fetch). Used by the Vercel function
// (api/skill-gap.js) and by the dev server middleware in vite.config.js.
// The browser never sees OLLAMA_URL or OLLAMA_API_KEY.

export const MIN_TEXT = 30
export const MAX_TEXT = 6000
export const MAX_SKILLS = 40
export const MAX_NAME = 60
export const TIMEOUT_MS = 25000
const DEFAULT_MODEL = 'llama3.1:8b'
const AI_ERROR = 'The AI service did not respond.'

export const SYSTEM_PROMPT = `You extract skills from job descriptions.
Reply with JSON only, exactly in this shape:
{"role": string or null, "skills": [{"name": string, "importance": "required" or "nice"}]}
Rules:
- "role" is the job title from the posting, or null if there is none.
- List concrete skills, tools, technologies, methods and fields of knowledge only (for example "SQL", "Python", "Tableau", "Agile", "Financial modeling").
- One skill per item. Split combined items: "Tableau or Power BI" becomes two items.
- Use short, common names (at most a few words). No sentences, no years of experience, no degrees.
- Skip generic personal traits (motivated, detail-oriented, team player, passionate) unless the posting explicitly asks for them as a skill, such as "communication skills".
- "importance" is "nice" when the posting calls it preferred, a plus, a bonus, nice to have or optional; otherwise "required".
- Do not invent skills that are not in the text.`

// Combined names that must not be split on "/".
const KEEP_SLASH = new Set(['ci/cd', 'tcp/ip', 'pl/sql', 'a/b testing', 'a/b', 'i/o', 'ui/ux', 'ux/ui', 'p/l'])

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

function cleanName(s) {
  return String(s)
    .replace(/\s+/g, ' ')
    .replace(/^[\s"'`*•·\-–—:;,.]+|[\s"'`*•·\-–—:;,]+$/g, '')
    .replace(/\s*\b(?:etc\.?|e\.g\.?|i\.e\.?)$/i, '')
    .replace(/^(?:e\.g\.?|i\.e\.?)\s*/i, '')
    .trim()
}

/** "Tableau or Power BI" -> ["Tableau", "Power BI"]; "HTML/CSS" -> ["HTML", "CSS"]; "CI/CD" stays. */
export function splitSkillName(name) {
  const cleaned = cleanName(name)
  if (!cleaned) return []
  let parts = cleaned.split(/\s+(?:and\/or|or)\s+/i)
  parts = parts.flatMap((p) => {
    if (!p.includes('/') || KEEP_SLASH.has(p.toLowerCase())) return [p]
    const pieces = p.split('/').map((x) => x.trim())
    // Split alternatives ("HTML/CSS", "AWS/GCP"); known codes like "TCP/IP" are kept above.
    return pieces.every((x) => x.length >= 2) ? pieces : [p]
  })
  return parts.map(cleanName).filter(Boolean)
}

function normalizeImportance(v) {
  const s = String(v ?? '').toLowerCase()
  return /nice|prefer|plus|bonus|optional|desir|good to have|advantage/.test(s) ? 'nice' : 'required'
}

/**
 * Validate and clean the model's JSON. Returns { role, skills } or null when it
 * does not have the expected shape. Extra keys are ignored.
 */
export function cleanModelOutput(data) {
  if (!isObject(data)) return null
  let list = data.skills
  if (!Array.isArray(list)) {
    // Some models nest the answer one level down.
    const inner = Object.values(data).find((v) => isObject(v) && Array.isArray(v.skills))
    if (!inner) return null
    data = inner
    list = inner.skills
  }
  let role = typeof data.role === 'string' ? data.role.replace(/\s+/g, ' ').trim() : null
  if (!role || /^(null|none|n\/a|unknown)$/i.test(role)) role = null
  if (role && role.length > 100) role = role.slice(0, 100).trim()

  const byKey = new Map()
  for (const item of list) {
    let name
    let importance = 'required'
    if (typeof item === 'string') name = item
    else if (isObject(item) && typeof (item.name ?? item.skill) === 'string') {
      name = item.name ?? item.skill
      importance = normalizeImportance(item.importance)
    } else continue
    for (const part of splitSkillName(name)) {
      const clean = part.length > MAX_NAME ? part.slice(0, MAX_NAME).trim() : part
      const key = clean.toLowerCase()
      if (!clean) continue
      const prev = byKey.get(key)
      if (!prev) byKey.set(key, { name: clean, importance })
      else if (importance === 'required') prev.importance = 'required'
    }
  }
  return { role, skills: [...byKey.values()].slice(0, MAX_SKILLS) }
}

function parseContent(content) {
  if (typeof content !== 'string') return null
  try {
    return JSON.parse(content)
  } catch {
    // Tolerate code fences or text around the JSON object.
    const start = content.indexOf('{')
    const end = content.lastIndexOf('}')
    if (start < 0 || end <= start) return null
    try {
      return JSON.parse(content.slice(start, end + 1))
    } catch {
      return null
    }
  }
}

/**
 * handleSkillGap(body, env, fetchImpl) -> { status, json }
 * Never throws.
 */
export async function handleSkillGap(body, env = {}, fetchImpl = globalThis.fetch) {
  const text = isObject(body) && typeof body.text === 'string' ? body.text.trim() : ''
  if (text.length < MIN_TEXT) return { status: 400, json: { error: 'Paste at least a few sentences of the job description.' } }
  if (text.length > MAX_TEXT) return { status: 400, json: { error: `That job description is too long (max ${MAX_TEXT} characters).` } }

  const baseUrl = typeof env?.OLLAMA_URL === 'string' ? env.OLLAMA_URL.trim().replace(/\/+$/, '') : ''
  if (!baseUrl) return { status: 503, json: { error: 'The AI service is not configured.' } }
  const model = (typeof env.OLLAMA_MODEL === 'string' && env.OLLAMA_MODEL.trim()) || DEFAULT_MODEL
  const headers = { 'Content-Type': 'application/json' }
  if (typeof env.OLLAMA_API_KEY === 'string' && env.OLLAMA_API_KEY.trim()) headers.Authorization = `Bearer ${env.OLLAMA_API_KEY.trim()}`

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetchImpl(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model,
        stream: false,
        format: 'json',
        options: { temperature: 0 },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: `Job description:\n"""\n${text}\n"""` },
        ],
      }),
    })
    if (!res || !res.ok) return { status: 502, json: { error: AI_ERROR } }
    const data = await res.json()
    const cleaned = cleanModelOutput(parseContent(data?.message?.content))
    if (!cleaned) return { status: 502, json: { error: AI_ERROR } }
    return { status: 200, json: cleaned }
  } catch {
    return { status: 502, json: { error: AI_ERROR } }
  } finally {
    clearTimeout(timer)
  }
}
