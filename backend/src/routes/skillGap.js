// POST /api/skill-gap { text } -> { role, skills } (round 3 contract), with errors
// in the standard { error: { code, message } } shape.
import { Router } from 'express'
import { AppError } from '../middleware/errors.js'
import { handleSkillGap } from '../services/skillGap.js'

export function skillGapRoutes({ config, limits }) {
  const router = Router()
  router.post('/', limits.skillGap, async (req, res) => {
    const fetchImpl = config.fetch ?? globalThis.fetch
    const { status, json } = await handleSkillGap(req.body, config.ollama, fetchImpl)
    res.set('Cache-Control', 'no-store')
    if (status === 200) return res.json(json)
    if (status === 400) throw new AppError('VALIDATION', json.error, { fields: { text: json.error } })
    throw new AppError('AI_UNAVAILABLE', json.error, { status })
  })
  return router
}
