// Course and learning-path validation rules, shared by `npm run data`
// (scripts/build-courses.mjs) and the admin page (src/lib/admin.js).
// Plain ESM with no imports so it runs in Node and in the browser.

export const CATEGORY_SLUGS = Object.freeze([
  'development', 'coding', 'ui-ux', 'data-science', 'ai-ml', 'cybersecurity', 'cloud', 'math', 'software', 'science',
  'business', 'project-management', 'marketing', 'design', 'photography', 'music', 'film', 'fitness',
])
export const COURSE_LEVELS = Object.freeze(['Beginner', 'Intermediate', 'Advanced', 'Mixed'])
export const COURSE_TYPES = Object.freeze(['Professional Certificate', 'Specialization', 'Course', 'Guided Project', 'Video Series', 'Bootcamp'])
export const COURSE_PRICES = Object.freeze(['Free', 'Paid', 'Free to audit', null])
// "admin" marks courses added on the admin page.
export const COURSE_SOURCES = Object.freeze(['csv', 'legacy-site', 'sample', 'admin'])
export const COURSE_FIELDS = Object.freeze([
  'id', 'title', 'provider', 'platform', 'url', 'description', 'skills', 'categories',
  'level', 'type', 'duration', 'rating', 'reviewCount', 'price', 'image', 'source',
])

export const PATH_FIELDS = Object.freeze(['id', 'title', 'description', 'goal', 'level', 'categories', 'icon', 'steps'])
export const STEP_FIELDS = Object.freeze(['courseId', 'title', 'note', 'optional'])
export const PATH_LEVELS = Object.freeze(['Beginner', 'Intermediate', 'Advanced'])
export const MIN_STEPS = 4
export const MAX_STEPS = 6

export const KEBAB_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/
const BROKEN_ENCODING_RE = /[\u0080-\u009f�]/

const LABELS = {
  id: 'Id', title: 'Title', provider: 'Provider', platform: 'Platform', url: 'URL', description: 'Description',
  goal: 'Goal', icon: 'Icon', note: 'Note',
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const nonEmpty = (v) => typeof v === 'string' && v.trim() !== ''

/**
 * Every problem with one course as [field, message] pairs (several per field
 * possible). Checks a single record only: duplicate ids/urls across the list
 * are checked by the callers.
 */
export function courseIssues(c) {
  const issues = []
  const add = (field, message) => issues.push([field, message])
  if (!isObject(c)) return [['course', 'A course must be an object.']]

  for (const f of COURSE_FIELDS) if (!(f in c)) add(f, `Missing field "${f}".`)
  for (const f of Object.keys(c)) if (!COURSE_FIELDS.includes(f)) add(f, `Unknown field "${f}".`)

  for (const f of ['id', 'title', 'provider', 'platform', 'url']) {
    if (f in c && !nonEmpty(c[f])) add(f, `${LABELS[f]} is required.`)
  }
  if (nonEmpty(c.id) && !KEBAB_RE.test(c.id)) add('id', 'Id must be kebab-case: lowercase letters, numbers and single hyphens (e.g. "intro-to-sql").')
  if (nonEmpty(c.url)) {
    try {
      if (new URL(c.url).protocol !== 'https:') add('url', 'URL must start with https://.')
    } catch {
      add('url', 'URL is not a valid web address.')
    }
  }
  if ('skills' in c) {
    if (!Array.isArray(c.skills) || !c.skills.length) add('skills', 'Add at least one skill.')
    else if (c.skills.some((s) => typeof s !== 'string' || !s || s !== s.trim())) add('skills', 'Skills must be non-empty text without leading or trailing spaces.')
    else if (new Set(c.skills).size !== c.skills.length) add('skills', 'Each skill can only be listed once.')
  }
  if ('categories' in c) {
    if (!Array.isArray(c.categories) || !c.categories.length) add('categories', 'Choose at least one category.')
    else for (const k of c.categories) if (!CATEGORY_SLUGS.includes(k)) add('categories', `Unknown category "${k}".`)
  }
  if ('level' in c && !COURSE_LEVELS.includes(c.level)) add('level', `Level must be one of: ${COURSE_LEVELS.join(', ')}.`)
  if ('type' in c && !COURSE_TYPES.includes(c.type)) add('type', `Type must be one of: ${COURSE_TYPES.join(', ')}.`)
  if ('price' in c && !COURSE_PRICES.includes(c.price)) add('price', 'Price must be Free, Free to audit, Paid or empty.')
  if ('source' in c && !COURSE_SOURCES.includes(c.source)) add('source', `Invalid source "${c.source}".`)
  if ('rating' in c && c.rating !== null && !(typeof c.rating === 'number' && c.rating >= 0 && c.rating <= 5)) add('rating', 'Rating must be a number from 0 to 5, or empty.')
  if ('reviewCount' in c && c.reviewCount !== null && !(Number.isInteger(c.reviewCount) && c.reviewCount >= 0)) add('reviewCount', 'Review count must be a whole number, or empty.')
  if ('description' in c && c.description !== null && typeof c.description !== 'string') add('description', 'Description must be text or empty.')
  if ('duration' in c && c.duration !== null && typeof c.duration !== 'string') add('duration', 'Duration must be text or empty.')
  if ('image' in c && c.image !== null && !(typeof c.image === 'string' && c.image.startsWith('/images/'))) add('image', 'Image must be a path starting with /images/, or empty.')
  for (const f of COURSE_FIELDS) {
    if (f in c && BROKEN_ENCODING_RE.test(JSON.stringify(c[f]) ?? '')) add(f, 'Contains broken-encoding characters.')
  }
  return issues
}

/**
 * Every problem with one path as [field, message] pairs. Step problems are
 * reported under "steps" and start with "Step n". When knownCourseIds (an
 * iterable) is given, step course ids must be in it.
 */
export function pathIssues(p, knownCourseIds) {
  const issues = []
  const add = (field, message) => issues.push([field, message])
  if (!isObject(p)) return [['path', 'A path must be an object.']]
  const known = knownCourseIds ? new Set(knownCourseIds) : null

  for (const f of PATH_FIELDS) if (!(f in p)) add(f, `Missing field "${f}".`)
  for (const f of Object.keys(p)) if (!PATH_FIELDS.includes(f)) add(f, `Unknown field "${f}".`)
  if (typeof p.id !== 'string' || !KEBAB_RE.test(p.id)) add('id', 'Id must be kebab-case: lowercase letters, numbers and single hyphens (e.g. "web-developer").')
  for (const f of ['title', 'description', 'goal', 'icon']) {
    if (!nonEmpty(p[f])) add(f, `${LABELS[f]} is required.`)
  }
  if (nonEmpty(p.icon) && !p.icon.startsWith('fa-')) add('icon', 'Icon must be a Font Awesome class like "fa-code".')
  if (!PATH_LEVELS.includes(p.level)) add('level', `Level must be one of: ${PATH_LEVELS.join(', ')}.`)
  if (!Array.isArray(p.categories) || !p.categories.length) add('categories', 'Choose at least one category.')
  else for (const k of p.categories) if (!CATEGORY_SLUGS.includes(k)) add('categories', `Unknown category "${k}".`)

  if (!Array.isArray(p.steps)) {
    add('steps', 'Steps must be a list.')
    return issues
  }
  if (p.steps.length < MIN_STEPS || p.steps.length > MAX_STEPS) add('steps', `A path needs ${MIN_STEPS} to ${MAX_STEPS} steps (it has ${p.steps.length}).`)
  if (!p.steps.some((s) => s?.optional === false)) add('steps', 'At least one step must be required (not optional).')
  const seen = new Set()
  p.steps.forEach((s, i) => {
    const at = `Step ${i + 1}`
    if (!isObject(s)) {
      add('steps', `${at} is not valid.`)
      return
    }
    for (const f of STEP_FIELDS) if (!(f in s)) add('steps', `${at}: missing field "${f}".`)
    for (const f of Object.keys(s)) if (!STEP_FIELDS.includes(f)) add('steps', `${at}: unknown field "${f}".`)
    if (!nonEmpty(s.courseId)) add('steps', `${at}: choose a course.`)
    else if (known && !known.has(s.courseId)) add('steps', `${at} uses an unknown courseId "${s.courseId}".`)
    if (nonEmpty(s.courseId) && seen.has(s.courseId)) add('steps', `${at}: course "${s.courseId}" appears twice in this path.`)
    seen.add(s.courseId)
    for (const f of ['title', 'note']) if (!nonEmpty(s[f])) add('steps', `${at}: ${LABELS[f].toLowerCase()} is required.`)
    if (typeof s.optional !== 'boolean') add('steps', `${at}: optional must be true or false.`)
  })
  return issues
}

/** Collapse [field, message] pairs into { field: firstMessage }. */
export function firstByField(issues) {
  const out = {}
  for (const [field, message] of issues) if (!(field in out)) out[field] = message
  return out
}
