// Rate limits per IP (API.md section 2): auth 20 / 15 min, skill gap 10 / min,
// everything else 300 / min. Limits come from config so tests can change them.
import { rateLimit } from 'express-rate-limit'

function limiter({ windowMs, max }, message) {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler(req, res) {
      res.status(429).json({ error: { code: 'RATE_LIMITED', message } })
    },
  })
}

export function createRateLimits(config) {
  const l = config.rateLimits
  return {
    auth: limiter(l.auth, 'Too many attempts. Please wait a few minutes and try again.'),
    skillGap: limiter(l.skillGap, 'Too many job descriptions in a short time. Please wait a minute and try again.'),
    general: limiter(l.general, 'Too many requests. Please slow down and try again in a minute.'),
  }
}
