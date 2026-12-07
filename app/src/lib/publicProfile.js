// Public learning profile (CONTRACT.md section 16). There is no server, so a
// public profile is a self-contained link: the data is encoded in the URL.
// Settings per user: linkbery.public.<userId> = { headline, bio, show }.
import { getCurrentUser } from './auth.js'
import { getCourseById } from './courses.js'
import { getAllPaths, getPathById, getPathProgress } from './paths.js'
import { getProgress } from './progress.js'
import { getReviewsByUser } from './reviews.js'
import { getUserSkills } from './skillGap.js'
import { createUserStore, isObject } from './userStore.js'

export const MAX_HEADLINE = 80
export const MAX_BIO = 300
const MAX_NAME = 80
const MAX_COMPLETED = 60
const MAX_IN_PROGRESS = 30
const MAX_PATHS = 12
const MAX_SKILLS = 12
const MAX_REVIEWS = 12
const MAX_REVIEW_TITLE = 100
const SHOW_KEYS = ['completed', 'inProgress', 'paths', 'skills', 'reviews']

const DEFAULT_SHOW = Object.freeze(Object.fromEntries(SHOW_KEYS.map((k) => [k, true])))
const DEFAULT_SETTINGS = Object.freeze({ headline: '', bio: '', show: DEFAULT_SHOW })

function cleanSettings(data) {
  if (!isObject(data)) return DEFAULT_SETTINGS
  const show = { ...DEFAULT_SHOW }
  if (isObject(data.show)) for (const k of SHOW_KEYS) if (typeof data.show[k] === 'boolean') show[k] = data.show[k]
  return {
    headline: typeof data.headline === 'string' ? data.headline.slice(0, MAX_HEADLINE) : '',
    bio: typeof data.bio === 'string' ? data.bio.slice(0, MAX_BIO) : '',
    show,
  }
}

const store = createUserStore({
  prefix: 'linkbery.public.',
  empty: DEFAULT_SETTINGS,
  failMessage: 'Could not save your profile settings in this browser.',
  parse: cleanSettings,
})

export const getPublicSettings = () => store.get()

export function savePublicSettings(partial = {}) {
  const user = getCurrentUser()
  if (!user) throw new Error('Please log in to edit your public profile')
  const current = store.get()
  const p = isObject(partial) ? partial : {}
  const next = { headline: current.headline, bio: current.bio, show: { ...current.show } }
  if (p.headline !== undefined) {
    const headline = String(p.headline ?? '').trim()
    if (headline.length > MAX_HEADLINE) throw new Error(`Headline must be ${MAX_HEADLINE} characters or fewer.`)
    next.headline = headline
  }
  if (p.bio !== undefined) {
    const bio = String(p.bio ?? '').trim()
    if (bio.length > MAX_BIO) throw new Error(`Bio must be ${MAX_BIO} characters or fewer.`)
    next.bio = bio
  }
  if (isObject(p.show)) for (const k of SHOW_KEYS) if (k in p.show) next.show[k] = Boolean(p.show[k])
  store.write(user.id, next)
  return store.get()
}

export const subscribePublicSettings = (listener) => store.subscribe(listener)

// --- Payload ---------------------------------------------------------------------------
function memberSince(createdAt) {
  const d = new Date(createdAt)
  if (Number.isNaN(d.getTime())) return null
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

const byUpdatedDesc = (map) => (a, b) => String(map[b].updatedAt ?? '').localeCompare(String(map[a].updatedAt ?? ''))

export function buildPublicProfile() {
  const user = getCurrentUser()
  if (!user) throw new Error('Please log in to share your profile')
  const settings = getPublicSettings()
  const progress = getProgress()
  const ids = Object.keys(progress).sort(byUpdatedDesc(progress))
  const withStatus = (status) => ids.filter((id) => progress[id].status === status)
  const show = settings.show

  return {
    v: 1,
    name: user.name.slice(0, MAX_NAME),
    headline: settings.headline,
    bio: settings.bio,
    memberSince: memberSince(user.createdAt),
    completed: show.completed ? withStatus('completed').slice(0, MAX_COMPLETED) : [],
    inProgress: show.inProgress ? withStatus('in-progress').slice(0, MAX_IN_PROGRESS) : [],
    paths: show.paths
      ? getAllPaths()
          .map((p) => ({ id: p.id, ...getPathProgress(p.id, progress) }))
          .filter((p) => p.completed > 0 || p.inProgress > 0)
          .sort((a, b) => b.percent - a.percent)
          .slice(0, MAX_PATHS)
          .map(({ id, percent }) => ({ id, percent }))
      : [],
    skills: show.skills ? getUserSkills(progress).slice(0, MAX_SKILLS) : [],
    reviews: show.reviews
      ? getReviewsByUser(user.id).slice(0, MAX_REVIEWS).map((r) => ({ courseId: r.courseId, rating: r.rating, title: r.title }))
      : [],
  }
}

// --- Encoding: base64url of UTF-8 JSON with compact keys ------------------------------
function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(str) {
  if (!/^[A-Za-z0-9_-]+$/.test(str)) throw new Error('not base64url')
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4)
  const bin = atob(b64)
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

export function encodeProfile(payload) {
  const p = payload ?? {}
  const compact = {
    v: 1,
    n: p.name ?? '',
    h: p.headline || undefined,
    b: p.bio || undefined,
    m: p.memberSince || undefined,
    c: p.completed?.length ? p.completed : undefined,
    i: p.inProgress?.length ? p.inProgress : undefined,
    p: p.paths?.length ? p.paths.map((x) => [x.id, x.percent]) : undefined,
    s: p.skills?.length ? p.skills : undefined,
    r: p.reviews?.length ? p.reviews.map((x) => (x.title ? [x.courseId, x.rating, x.title] : [x.courseId, x.rating])) : undefined,
  }
  return toBase64Url(JSON.stringify(compact))
}

const str = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const list = (v) => (Array.isArray(v) ? v : [])
const courseIds = (v, max) => [...new Set(list(v).filter((id) => typeof id === 'string' && getCourseById(id)))].slice(0, max)

export function decodeProfile(encoded) {
  try {
    if (typeof encoded !== 'string' || !encoded || encoded.length > 20000) return null
    const data = JSON.parse(fromBase64Url(encoded.trim()))
    if (!isObject(data) || data.v !== 1) return null
    const name = str(data.n, MAX_NAME)
    if (!name) return null
    const seenPaths = new Set()
    const seenReviews = new Set()
    return {
      v: 1,
      name,
      headline: str(data.h, MAX_HEADLINE),
      bio: typeof data.b === 'string' ? data.b.trim().slice(0, MAX_BIO) : '',
      memberSince: typeof data.m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(data.m) ? data.m : null,
      completed: courseIds(data.c, MAX_COMPLETED),
      inProgress: courseIds(data.i, MAX_IN_PROGRESS),
      paths: list(data.p)
        .filter((x) => Array.isArray(x) && typeof x[0] === 'string' && getPathById(x[0]) && !seenPaths.has(x[0]) && seenPaths.add(x[0]))
        .map(([id, percent]) => ({ id, percent: Math.max(0, Math.min(100, Math.round(Number(percent) || 0))) }))
        .slice(0, MAX_PATHS),
      skills: [...new Set(list(data.s).map((s) => str(s, 60)).filter(Boolean))].slice(0, MAX_SKILLS),
      reviews: list(data.r)
        .filter((x) => Array.isArray(x) && typeof x[0] === 'string' && getCourseById(x[0]) && Number.isInteger(x[1]) && x[1] >= 1 && x[1] <= 5 && !seenReviews.has(x[0]) && seenReviews.add(x[0]))
        .map(([courseId, rating, title]) => ({ courseId, rating, title: str(title, MAX_REVIEW_TITLE) }))
        .slice(0, MAX_REVIEWS),
    }
  } catch {
    return null
  }
}

const nameSlug = (name) =>
  String(name ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)

/** "/u/<name-slug>?p=<encoded>" (relative), or "" when logged out. */
export function getPublicProfileUrl() {
  if (!getCurrentUser()) return ''
  const payload = buildPublicProfile()
  return `/u/${nameSlug(payload.name) || 'learner'}?p=${encodeProfile(payload)}`
}
