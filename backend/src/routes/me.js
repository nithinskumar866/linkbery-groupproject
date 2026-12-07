// Everything under /api/me: the logged-in user's account and data (API.md section 4).
import bcrypt from 'bcryptjs'
import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { Review } from '../models/Review.js'
import { SHOW_KEYS, STATUSES, User, toUserDTO } from '../models/User.js'
import { badRequest, conflict, notFound, parseBody } from '../middleware/errors.js'
import { checkUserWatch, priceOrNull } from '../services/alerts.js'
import { MAX_BIO, MAX_HEADLINE, USERNAME_RE, toPublicProfileDTO } from '../services/publicProfile.js'
import { toReviewDTO } from '../services/reviews.js'
import { notesOf, notificationsOf, plansOf, progressOf, savedOf, stateOf, watchOf } from '../services/userState.js'
import {
  avatarSchema, emailSchema, isSlug, nameSchema, passwordSchema, requireCourse, requireObjectBody, requirePath, requireSlug,
} from '../services/validators.js'

export const MAX_SAVED = 1000
export const MAX_NOTE_LENGTH = 5000
const MAX_OVERRIDE_HOURS = 2000
const MAX_OVERRIDE_KEYS = 100
const MAX_IMPORT_ENTRIES = 2000

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const nowIso = () => new Date().toISOString()
const isoOrNull = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null)

/** "YYYY-MM-DD" that is a real calendar date (same rule as planner.js#parseDate). */
export function isValidDate(s) {
  const m = typeof s === 'string' ? s.match(/^(\d{4})-(\d{2})-(\d{2})$/) : null
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const back = new Date(Date.UTC(y, mo - 1, d))
  return back.getUTCFullYear() === y && back.getUTCMonth() === mo - 1 && back.getUTCDate() === d
}

/** Same as cleanOverrides in planner.js: drop unknown courses and unusable values. */
function cleanHoursOverride(hoursOverride, catalog) {
  const out = {}
  if (!isObject(hoursOverride)) return out
  for (const [courseId, h] of Object.entries(hoursOverride).slice(0, MAX_OVERRIDE_KEYS)) {
    const n = Number(h)
    if (catalog.getCourse(courseId) && h !== null && h !== '' && Number.isFinite(n) && n > 0 && n <= MAX_OVERRIDE_HOURS) {
      out[courseId] = Math.round(n * 10) / 10
    }
  }
  return out
}

const HOURS_MSG = 'Hours per week must be a whole number from 1 to 60.'
const DATE_MSG = 'Please choose a valid start date (YYYY-MM-DD).'
const planSchema = z.object({
  hoursPerWeek: z.number({ error: HOURS_MSG }).int(HOURS_MSG).min(1, HOURS_MSG).max(60, HOURS_MSG),
  startDate: z.string({ error: DATE_MSG }).refine(isValidDate, DATE_MSG),
  includeOptional: z.boolean({ error: 'includeOptional must be true or false.' }).optional().default(false),
  hoursOverride: z.record(z.string(), z.unknown(), { error: 'hoursOverride must be an object.' }).optional().default({}),
})

const statusSchema = z.object({
  status: z.union([z.enum(STATUSES), z.null()], { error: `Unknown status. Use one of: ${STATUSES.join(', ')}.` }),
})

const noteSchema = z.object({
  text: z
    .string({ error: 'Note text is required.' })
    .trim()
    .max(MAX_NOTE_LENGTH, `Notes can be up to ${MAX_NOTE_LENGTH} characters.`),
})

const profileSchema = z.object({
  name: nameSchema.optional(),
  email: emailSchema.optional(),
  avatar: avatarSchema.optional(),
})

const passwordChangeSchema = z.object({
  oldPassword: z.string({ error: 'Please enter your current password.' }).min(1, 'Please enter your current password.'),
  newPassword: passwordSchema('New password'),
})

const USERNAME_MSG = 'Usernames are 3 to 30 characters: lowercase letters, numbers and hyphens.'
const publicProfileSchema = z.object({
  username: z
    .union([z.null(), z.string().trim().toLowerCase().regex(USERNAME_RE, USERNAME_MSG)], { error: USERNAME_MSG })
    .optional(),
  enabled: z.boolean({ error: 'enabled must be true or false.' }).optional(),
  headline: z.string({ error: 'Headline must be text.' }).trim().max(MAX_HEADLINE, `Headline must be ${MAX_HEADLINE} characters or fewer.`).optional(),
  bio: z.string({ error: 'Bio must be text.' }).trim().max(MAX_BIO, `Bio must be ${MAX_BIO} characters or fewer.`).optional(),
  show: z.record(z.string(), z.boolean(), { error: 'show must map each section to true or false.' }).optional(),
})

const findNew = (userId, update) => User.findByIdAndUpdate(userId, update, { new: true, runValidators: true })

export function meRoutes({ config, catalog, auth, limits }) {
  const router = Router()
  router.use(auth.requireUser)

  // --- State ------------------------------------------------------------------------
  router.get('/state', (req, res) => {
    res.set('Cache-Control', 'no-store')
    res.json(stateOf(req.user, catalog))
  })

  // --- Account ----------------------------------------------------------------------
  router.patch('/', async (req, res) => {
    const body = parseBody(profileSchema, requireObjectBody(req.body))
    const user = req.user
    const set = {}
    if (body.name !== undefined && body.name !== user.name) set.name = body.name
    if (body.email !== undefined && body.email !== user.email) {
      if (await User.exists({ email: body.email, _id: { $ne: user._id } })) {
        throw conflict('Another account already uses this email.', { email: 'Another account already uses this email.' })
      }
      // Admin addresses can only be claimed by registering them (see README).
      if (config.adminEmails.includes(body.email) && user.role !== 'admin') {
        throw badRequest('That email address is reserved.', { email: 'That email address is reserved.' })
      }
      set.email = body.email
    }
    if (body.avatar !== undefined && body.avatar !== user.avatar) set.avatar = body.avatar
    let next = user
    if (Object.keys(set).length) {
      next = await findNew(user._id, { $set: set })
      if (set.name) await Review.updateMany({ userId: user._id }, { $set: { userName: set.name } })
    }
    res.json({ user: toUserDTO(next) })
  })

  router.post('/password', limits.auth, async (req, res) => {
    const { oldPassword, newPassword } = parseBody(passwordChangeSchema, requireObjectBody(req.body))
    const withHash = await User.findById(req.user._id).select('+passwordHash')
    if (!(await bcrypt.compare(oldPassword.slice(0, 200), withHash.passwordHash))) {
      throw badRequest('Your current password is incorrect.', { oldPassword: 'Your current password is incorrect.' })
    }
    const passwordHash = await bcrypt.hash(newPassword, config.bcryptCost)
    const next = await findNew(req.user._id, { $set: { passwordHash }, $inc: { tokenVersion: 1 } })
    auth.issueCookie(res, next)
    res.status(204).end()
  })

  router.delete('/', limits.auth, async (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : ''
    if (!password) throw badRequest('Please enter your password to delete your account.', { password: 'Please enter your password.' })
    const withHash = await User.findById(req.user._id).select('+passwordHash')
    if (!(await bcrypt.compare(password.slice(0, 200), withHash.passwordHash))) {
      throw badRequest('Your password is incorrect.', { password: 'Your password is incorrect.' })
    }
    await Review.deleteMany({ userId: req.user._id })
    await Review.updateMany({ helpful: req.user._id }, { $pull: { helpful: req.user._id } })
    await User.deleteOne({ _id: req.user._id })
    auth.clearCookie(res)
    res.status(204).end()
  })

  // --- Saved ------------------------------------------------------------------------
  router.put('/saved/:courseId', async (req, res) => {
    const { id } = requireCourse(catalog, req.params.courseId)
    let user = req.user
    if (!user.saved.includes(id)) {
      if (user.saved.length >= MAX_SAVED) throw badRequest(`You can save up to ${MAX_SAVED} courses.`)
      user = await findNew(user._id, { $addToSet: { saved: id } })
    }
    res.json({ saved: savedOf(user, catalog) })
  })

  router.delete('/saved/:courseId', async (req, res) => {
    const id = requireSlug(req.params.courseId)
    const user = req.user.saved.includes(id) ? await findNew(req.user._id, { $pull: { saved: id } }) : req.user
    res.json({ saved: savedOf(user, catalog) })
  })

  // --- Progress ---------------------------------------------------------------------
  router.put('/progress/:courseId', async (req, res) => {
    const { id } = requireCourse(catalog, req.params.courseId)
    const { status } = parseBody(statusSchema, requireObjectBody(req.body))
    const current = req.user.progress.get(id)
    let user = req.user
    if (status === null) {
      if (current) user = await findNew(user._id, { $unset: { [`progress.${id}`]: 1 } })
    } else if (current?.status !== status) {
      user = await findNew(user._id, { $set: { [`progress.${id}`]: { status, updatedAt: nowIso() } } })
    }
    res.json({ progress: progressOf(user, catalog) })
  })

  router.delete('/progress/:courseId', async (req, res) => {
    const id = requireSlug(req.params.courseId)
    const user = req.user.progress.has(id) ? await findNew(req.user._id, { $unset: { [`progress.${id}`]: 1 } }) : req.user
    res.json({ progress: progressOf(user, catalog) })
  })

  // --- Notes ------------------------------------------------------------------------
  router.put('/notes/:courseId', async (req, res) => {
    const { id } = requireCourse(catalog, req.params.courseId)
    const { text } = parseBody(noteSchema, requireObjectBody(req.body))
    const current = req.user.notes.get(id)
    let user = req.user
    if (!text) {
      if (current) user = await findNew(user._id, { $unset: { [`notes.${id}`]: 1 } })
    } else if (current?.text !== text) {
      user = await findNew(user._id, { $set: { [`notes.${id}`]: { text, updatedAt: nowIso() } } })
    }
    res.json({ notes: notesOf(user, catalog) })
  })

  router.delete('/notes/:courseId', async (req, res) => {
    const id = requireSlug(req.params.courseId)
    const user = req.user.notes.has(id) ? await findNew(req.user._id, { $unset: { [`notes.${id}`]: 1 } }) : req.user
    res.json({ notes: notesOf(user, catalog) })
  })

  // --- Plans ------------------------------------------------------------------------
  router.put('/plans/:pathId', async (req, res) => {
    const { id } = requirePath(catalog, req.params.pathId)
    const body = parseBody(planSchema, requireObjectBody(req.body))
    const plan = {
      hoursPerWeek: body.hoursPerWeek,
      startDate: body.startDate,
      includeOptional: body.includeOptional === true,
      hoursOverride: cleanHoursOverride(body.hoursOverride, catalog),
      updatedAt: nowIso(),
    }
    const user = await findNew(req.user._id, { $set: { [`plans.${id}`]: plan } })
    res.json({ plans: plansOf(user, catalog) })
  })

  router.delete('/plans/:pathId', async (req, res) => {
    const id = requireSlug(req.params.pathId, 'path')
    const user = req.user.plans.has(id) ? await findNew(req.user._id, { $unset: { [`plans.${id}`]: 1 } }) : req.user
    res.json({ plans: plansOf(user, catalog) })
  })

  // --- Watchlist --------------------------------------------------------------------
  router.put('/watch/:courseId', async (req, res) => {
    const course = requireCourse(catalog, req.params.courseId)
    const current = req.user.watch.get(course.id)
    let user = req.user
    if (!current || current.removed) {
      const snapshot = { price: priceOrNull(course.price), title: course.title, removed: false, watchedAt: nowIso() }
      user = await findNew(user._id, { $set: { [`watch.${course.id}`]: snapshot } })
    }
    res.json({ watch: watchOf(user, catalog) })
  })

  router.delete('/watch/:courseId', async (req, res) => {
    const id = requireSlug(req.params.courseId)
    const user = req.user.watch.has(id) ? await findNew(req.user._id, { $unset: { [`watch.${id}`]: 1 } }) : req.user
    res.json({ watch: watchOf(user, catalog) })
  })

  // --- Notifications ----------------------------------------------------------------
  router.get('/notifications', (req, res) => {
    res.set('Cache-Control', 'no-store')
    res.json({ notifications: notificationsOf(req.user) })
  })

  router.post('/notifications/read-all', async (req, res) => {
    const user = req.user.notifications.some((n) => !n.read)
      ? await findNew(req.user._id, { $set: { 'notifications.$[].read': true } })
      : req.user
    res.json({ notifications: notificationsOf(user) })
  })

  router.post('/notifications/:id/read', async (req, res) => {
    const { id } = req.params
    if (!mongoose.isValidObjectId(id) || !req.user.notifications.some((n) => String(n._id) === id)) {
      throw notFound('This notification no longer exists.')
    }
    const user = await User.findOneAndUpdate(
      { _id: req.user._id, 'notifications._id': id },
      { $set: { 'notifications.$.read': true } },
      { new: true },
    )
    res.json({ notifications: notificationsOf(user ?? req.user) })
  })

  router.delete('/notifications', async (req, res) => {
    const user = req.user.notifications.length ? await findNew(req.user._id, { $set: { notifications: [] } }) : req.user
    res.json({ notifications: notificationsOf(user) })
  })

  // --- Public profile settings -------------------------------------------------------
  router.put('/public-profile', async (req, res) => {
    const body = parseBody(publicProfileSchema, requireObjectBody(req.body))
    const current = toPublicProfileDTO(req.user.publicProfile)
    const next = { ...current, show: { ...current.show } }
    if (body.username !== undefined) next.username = body.username
    if (body.enabled !== undefined) next.enabled = body.enabled
    if (body.headline !== undefined) next.headline = body.headline
    if (body.bio !== undefined) next.bio = body.bio
    if (body.show) for (const k of SHOW_KEYS) if (k in body.show) next.show[k] = body.show[k]
    if (next.enabled && !next.username) {
      throw badRequest('Choose a username before making your profile public.', { username: 'Choose a username before making your profile public.' })
    }
    if (next.username && next.username !== current.username) {
      const taken = await User.exists({ 'publicProfile.username': next.username, _id: { $ne: req.user._id } })
      if (taken) throw conflict('That username is taken. Try another one.', { username: 'That username is taken. Try another one.' })
    }
    const user = await findNew(req.user._id, { $set: { publicProfile: next } })
    res.json({ publicProfile: toPublicProfileDTO(user.publicProfile) })
  })

  // --- My reviews -------------------------------------------------------------------
  router.get('/reviews', async (req, res) => {
    const list = await Review.find({ userId: req.user._id }).sort({ createdAt: -1, _id: 1 }).lean()
    res.json({ reviews: list.filter((r) => catalog.getCourse(r.courseId)).map((r) => toReviewDTO(r, req.user)) })
  })

  // --- Import from the old browser storage ---------------------------------------------
  router.post('/import', async (req, res) => {
    const body = requireObjectBody(req.body)
    const tooBig = (v) => (Array.isArray(v) ? v.length : isObject(v) ? Object.keys(v).length : 0) > MAX_IMPORT_ENTRIES
    if (['saved', 'progress', 'notes', 'plans', 'watch'].some((k) => tooBig(body[k]))) {
      throw badRequest('That is too much data to import.')
    }
    const user = req.user
    const set = {}
    const imported = { saved: 0, progress: 0, notes: 0, plans: 0, watch: 0 }
    // An imported entry wins only when it is newer than what the server has.
    const newer = (incoming, existing) => !existing || (incoming && (!existing.updatedAt || incoming > existing.updatedAt))

    let saved = null
    if (Array.isArray(body.saved)) {
      const add = [...new Set(body.saved.filter((id) => isSlug(id) && catalog.getCourse(id) && !user.saved.includes(id)))]
      const room = Math.max(0, MAX_SAVED - user.saved.length)
      saved = add.slice(0, room)
      imported.saved = saved.length
    }

    if (isObject(body.progress)) {
      for (const [id, e] of Object.entries(body.progress)) {
        if (!isSlug(id) || !catalog.getCourse(id) || !isObject(e) || !STATUSES.includes(e.status)) continue
        const updatedAt = isoOrNull(e.updatedAt)
        if (!newer(updatedAt, user.progress.get(id))) continue
        set[`progress.${id}`] = { status: e.status, updatedAt: updatedAt ?? nowIso() }
        imported.progress++
      }
    }

    if (isObject(body.notes)) {
      for (const [id, e] of Object.entries(body.notes)) {
        if (!isSlug(id) || !catalog.getCourse(id) || !isObject(e) || typeof e.text !== 'string') continue
        const text = e.text.trim()
        if (!text || text.length > MAX_NOTE_LENGTH) continue
        const updatedAt = isoOrNull(e.updatedAt)
        if (!newer(updatedAt, user.notes.get(id))) continue
        set[`notes.${id}`] = { text, updatedAt: updatedAt ?? nowIso() }
        imported.notes++
      }
    }

    if (isObject(body.plans)) {
      for (const [id, p] of Object.entries(body.plans)) {
        if (!isSlug(id) || !catalog.getPath(id) || !isObject(p)) continue
        if (!Number.isInteger(p.hoursPerWeek) || p.hoursPerWeek < 1 || p.hoursPerWeek > 60 || !isValidDate(p.startDate)) continue
        const updatedAt = isoOrNull(p.updatedAt)
        if (!newer(updatedAt, user.plans.get(id))) continue
        set[`plans.${id}`] = {
          hoursPerWeek: p.hoursPerWeek,
          startDate: p.startDate,
          includeOptional: p.includeOptional === true,
          hoursOverride: cleanHoursOverride(p.hoursOverride, catalog),
          updatedAt: updatedAt ?? nowIso(),
        }
        imported.plans++
      }
    }

    let watchImported = false
    if (isObject(body.watch)) {
      for (const [id, s] of Object.entries(body.watch)) {
        const course = isSlug(id) ? catalog.getCourse(id) : null
        if (!course || !isObject(s)) continue
        const existing = user.watch.get(id)
        if (existing && !existing.removed) continue
        // Keep the old snapshot price so a change since then still raises an alert.
        set[`watch.${id}`] = {
          price: 'price' in s ? priceOrNull(s.price) : priceOrNull(course.price),
          title: typeof s.title === 'string' && s.title ? s.title.slice(0, 300) : course.title,
          removed: false,
          watchedAt: isoOrNull(s.watchedAt) ?? nowIso(),
        }
        imported.watch++
        watchImported = true
      }
    }

    const update = {}
    if (Object.keys(set).length) update.$set = set
    if (saved?.length) update.$addToSet = { saved: { $each: saved } }
    let next = user
    if (Object.keys(update).length) next = await findNew(user._id, update)
    if (watchImported && (await checkUserWatch(next, catalog))) next = await User.findById(user._id)
    res.json({ imported, state: stateOf(next, catalog) })
  })

  return router
}

