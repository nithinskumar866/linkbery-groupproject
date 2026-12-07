// Shared zod schemas and messages. Messages follow the browser versions in
// app/src/lib/*.js so the UI shows the same sentences.
import { z } from 'zod'
import { KEBAB_RE } from '../../../app/src/lib/validation.js'
import { notFound, badRequest } from '../middleware/errors.js'

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
export const MIN_PASSWORD = 8
export const MAX_PASSWORD = 200
export const MAX_AVATAR = 300 * 1024

export const nameSchema = z
  .string({ error: 'Please enter your name.' })
  .trim()
  .min(1, 'Please enter your name.')
  .max(80, 'Name must be 80 characters or fewer.')

export const emailSchema = z
  .string({ error: 'Please enter your email address.' })
  .trim()
  .toLowerCase()
  .min(1, 'Please enter your email address.')
  .max(254, 'Please enter a valid email address.')
  .regex(EMAIL_RE, 'Please enter a valid email address.')

export const passwordSchema = (label = 'Password') =>
  z
    .string({ error: `${label} must be at least ${MIN_PASSWORD} characters.` })
    .min(MIN_PASSWORD, `${label} must be at least ${MIN_PASSWORD} characters.`)
    .max(MAX_PASSWORD, `${label} must be ${MAX_PASSWORD} characters or fewer.`)

const DATA_URL_RE = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/]+=*$/
const IMAGE_PATH_RE = /^\/images\/[A-Za-z0-9._/-]+$/

/** null | "" -> null; a data URL (<= 300 kB) or an /images/... path. */
export const avatarSchema = z.union([z.null(), z.string()], { error: 'Invalid profile picture.' }).transform((v, ctx) => {
  if (v === null || v === '') return null
  if (v.length > MAX_AVATAR) {
    ctx.addIssue({ code: 'custom', message: 'That picture is too large. Choose one under 300 kB.' })
    return z.NEVER
  }
  if (DATA_URL_RE.test(v) || (IMAGE_PATH_RE.test(v) && !v.includes('..'))) return v
  ctx.addIssue({ code: 'custom', message: 'Invalid profile picture. Use a PNG, JPEG, WebP or GIF image.' })
  return z.NEVER
})

export const isSlug = (id) => typeof id === 'string' && id.length <= 120 && KEBAB_RE.test(id)

/** The course for a route param, or 404. */
export function requireCourse(catalog, id) {
  const course = isSlug(id) ? catalog.getCourse(id) : undefined
  if (!course) throw notFound('This course no longer exists.')
  return course
}

export function requirePath(catalog, id) {
  const path = isSlug(id) ? catalog.getPath(id) : undefined
  if (!path) throw notFound('Unknown learning path.')
  return path
}

/** A well-formed slug for DELETE routes (the course may have been removed since). */
export function requireSlug(id, what = 'course') {
  if (!isSlug(id)) throw notFound(what === 'path' ? 'Unknown learning path.' : 'This course no longer exists.')
  return id
}

export function requireObjectBody(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw badRequest('The request body must be a JSON object.')
  return body
}
