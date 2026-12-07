// Public learning profile (CONTRACT.md section 16 with the round 4 changes in
// backend/API.md). The settings live on the server:
//   publicProfile = { username, enabled, headline, bio, show } (PUT /api/me/public-profile)
// When enabled, anyone can open /u/<username>; the server builds the payload.
// Old self-contained "?p=" links (round 3) still decode here.
import { api, seg } from './api.js'
import { getCurrentUser } from './auth.js'
import { getCourseById } from './courses.js'
import { getAllPaths, getPathById, getPathProgress } from './paths.js'
import { getProgress } from './progress.js'
import { getReviewsByUser } from './reviews.js'
import { getUserSkills } from './skillGap.js'
import { createUserStore, isObject, requireUser } from './userStore.js'

export const MAX_HEADLINE = 80
export const MAX_BIO = 300
export const USERNAME_MIN = 3
export const USERNAME_MAX = 30
export const USERNAME_RE = /^[a-z0-9-]{3,30}$/
const MAX_NAME = 80
const MAX_COMPLETED = 60
const MAX_IN_PROGRESS = 30
const MAX_PATHS = 12
const MAX_SKILLS = 12
const MAX_REVIEWS = 12
const MAX_REVIEW_TITLE = 100
const SHOW_KEYS = ['completed', 'inProgress', 'paths', 'skills', 'reviews']

const DEFAULT_SHOW = Object.freeze(Object.fromEntries(SHOW_KEYS.map((k) => [k, true])))
const DEFAULT_SETTINGS = Object.freeze({ username: null, enabled: false, headline: '', bio: '', show: DEFAULT_SHOW })

function cleanSettings(data) {
  if (!isObject(data)) return DEFAULT_SETTINGS
  const show = { ...DEFAULT_SHOW }
  if (isObject(data.show)) for (const k of SHOW_KEYS) if (typeof data.show[k] === 'boolean') show[k] = data.show[k]
  return {
    username: typeof data.username === 'string' && data.username ? data.username : null,
    enabled: data.enabled === true,
    headline: typeof data.headline === 'string' ? data.headline.slice(0, MAX_HEADLINE) : '',
    bio: typeof data.bio === 'string' ? data.bio.slice(0, MAX_BIO) : '',
    show,
  }
}

const store = createUserStore({ key: 'publicProfile', empty: DEFAULT_SETTINGS, parse: cleanSettings })

/** { username, enabled, headline, bio, show } (stable between changes). */
export const getPublicSettings = () => store.get()

/** Lowercase, hyphenated version of a name, usable as a username (may be "" for odd names). */
export const nameSlug = (name) =>
  String(name ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)

/** A starting suggestion for the username field. */
export function suggestUsername(name = getCurrentUser()?.name) {
  const base = nameSlug(name).slice(0, USERNAME_MAX).replace(/-+$/g, '')
  return base.length >= USERNAME_MIN ? base : base ? `${base}-learner` : 'learner'
}

/** Friendly message for an invalid username, or null when it is fine. */
export function usernameIssue(username) {
  const u = String(username ?? '')
  if (u.length < USERNAME_MIN || u.length > USERNAME_MAX) return `Usernames are ${USERNAME_MIN} to ${USERNAME_MAX} characters long.`
  if (!USERNAME_RE.test(u)) return 'Use lowercase letters, numbers and hyphens only.'
  return null
}

/**
 * Save part of the settings ({ username?, enabled?, headline?, bio?, show? }).
 * Optimistic; resolves to the saved settings. A taken username rejects with the server's message.
 */
export async function savePublicSettings(partial = {}) {
  requireUser('Please log in to edit your public profile')
  const current = store.get()
  const p = isObject(partial) ? partial : {}
  const body = {}
  if (p.username !== undefined) {
    const username = String(p.username ?? '').trim().toLowerCase()
    const issue = usernameIssue(username)
    if (issue) throw new Error(issue)
    body.username = username
  }
  if (p.enabled !== undefined) {
    body.enabled = p.enabled === true
    if (body.enabled && !(body.username ?? current.username)) throw new Error('Choose a username before turning on your public profile.')
  }
  if (p.headline !== undefined) {
    const headline = String(p.headline ?? '').trim()
    if (headline.length > MAX_HEADLINE) throw new Error(`Headline must be ${MAX_HEADLINE} characters or fewer.`)
    body.headline = headline
  }
  if (p.bio !== undefined) {
    const bio = String(p.bio ?? '').trim()
    if (bio.length > MAX_BIO) throw new Error(`Bio must be ${MAX_BIO} characters or fewer.`)
    body.bio = bio
  }
  if (isObject(p.show)) {
    body.show = { ...current.show }
    for (const k of SHOW_KEYS) if (k in p.show) body.show[k] = Boolean(p.show[k])
  }
  const next = { ...current, ...body }
  await store.writeAll(next, () => api('/api/me/public-profile', { method: 'PUT', body }), (res) => res?.publicProfile)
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

/**
 * Validate and clean a full ProfilePayload (from the server or a decoded link).
 * Never throws: returns null when the data is unusable. Drops unknown course and path ids.
 */
export function cleanProfile(data) {
  try {
    if (!isObject(data) || data.v !== 1) return null
    const name = str(data.name, MAX_NAME)
    if (!name) return null
    const seenPaths = new Set()
    const seenReviews = new Set()
    return {
      v: 1,
      name,
      headline: str(data.headline, MAX_HEADLINE),
      bio: typeof data.bio === 'string' ? data.bio.trim().slice(0, MAX_BIO) : '',
      memberSince: typeof data.memberSince === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(data.memberSince) ? data.memberSince : null,
      completed: courseIds(data.completed, MAX_COMPLETED),
      inProgress: courseIds(data.inProgress, MAX_IN_PROGRESS),
      paths: list(data.paths)
        .filter((x) => isObject(x) && typeof x.id === 'string' && getPathById(x.id) && !seenPaths.has(x.id) && seenPaths.add(x.id))
        .map(({ id, percent }) => ({ id, percent: Math.max(0, Math.min(100, Math.round(Number(percent) || 0))) }))
        .slice(0, MAX_PATHS),
      skills: [...new Set(list(data.skills).map((s) => str(s, 60)).filter(Boolean))].slice(0, MAX_SKILLS),
      reviews: list(data.reviews)
        .filter((x) => isObject(x) && typeof x.courseId === 'string' && getCourseById(x.courseId) && Number.isInteger(x.rating) && x.rating >= 1 && x.rating <= 5 && !seenReviews.has(x.courseId) && seenReviews.add(x.courseId))
        .map(({ courseId, rating, title }) => ({ courseId, rating, title: str(title, MAX_REVIEW_TITLE) }))
        .slice(0, MAX_REVIEWS),
    }
  } catch {
    return null
  }
}

/** Decode an old "?p=" link. Never throws. */
export function decodeProfile(encoded) {
  try {
    if (typeof encoded !== 'string' || !encoded || encoded.length > 20000) return null
    const d = JSON.parse(fromBase64Url(encoded.trim()))
    if (!isObject(d)) return null
    return cleanProfile({
      v: d.v,
      name: d.n,
      headline: d.h,
      bio: d.b,
      memberSince: d.m,
      completed: d.c,
      inProgress: d.i,
      paths: list(d.p).filter(Array.isArray).map(([id, percent]) => ({ id, percent })),
      skills: d.s,
      reviews: list(d.r).filter(Array.isArray).map(([courseId, rating, title]) => ({ courseId, rating, title })),
    })
  } catch {
    return null
  }
}

/** "/u/<username>" (relative) when the profile is public, otherwise "". */
export function getPublicProfileUrl() {
  if (!getCurrentUser()) return ''
  const { username, enabled } = getPublicSettings()
  return enabled && username ? `/u/${username}` : ''
}

/**
 * Fetch a public profile from the server. Resolves to a clean ProfilePayload, or
 * null when it does not exist or is private. Rejects with an ApiError otherwise.
 */
export async function fetchPublicProfile(username, { signal } = {}) {
  try {
    const data = await api(`/api/public-profiles/${seg(username)}`, { signal })
    return cleanProfile(data?.profile ?? data)
  } catch (err) {
    if (err?.status === 404) return null
    throw err
  }
}
