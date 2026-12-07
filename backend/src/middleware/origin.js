// CSRF protection (API.md section 2): mutating requests must be JSON and, when
// an Origin header is present, come from an allowed origin. Browsers can't send
// a cross-site application/json request without a CORS preflight, which only
// CLIENT_ORIGIN passes.
import { forbidden } from './errors.js'

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export function originCheck(config) {
  const allowed = new Set(config.clientOrigins)
  return function checkOrigin(req, res, next) {
    if (!MUTATING.has(req.method)) return next()
    const origin = req.get('origin')
    if (origin && !allowed.has(origin.replace(/\/+$/, ''))) {
      return next(forbidden('This request came from a site that is not allowed to use Linkbery.'))
    }
    // Checked on the header itself: req.is() returns null for requests without a body.
    const type = String(req.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (type !== 'application/json') {
      return next(forbidden('Requests that change data must be sent as JSON (Content-Type: application/json).'))
    }
    next()
  }
}
