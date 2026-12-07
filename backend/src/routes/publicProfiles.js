// GET /api/public-profiles/:username (API.md section 4, "Public profiles").
import { Router } from 'express'
import { User } from '../models/User.js'
import { notFound } from '../middleware/errors.js'
import { USERNAME_RE, buildProfilePayload } from '../services/publicProfile.js'

const MISSING = "This profile doesn't exist or isn't public."

export function publicProfileRoutes({ catalog }) {
  const router = Router()
  router.get('/:username', async (req, res) => {
    const username = String(req.params.username).toLowerCase()
    if (!USERNAME_RE.test(username)) throw notFound(MISSING)
    const user = await User.findOne({ 'publicProfile.username': username, 'publicProfile.enabled': true }).lean()
    if (!user) throw notFound(MISSING)
    res.set('Cache-Control', 'no-cache')
    res.json(await buildProfilePayload(user, catalog))
  })
  return router
}
