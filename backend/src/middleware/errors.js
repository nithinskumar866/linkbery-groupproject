// Error helpers and the final error handler. Every error response has the shape
// { error: { code, message, fields? } } (API.md section 2). Stack traces and
// database errors never reach the client.
import { ZodError } from 'zod'

const STATUS_BY_CODE = {
  VALIDATION: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  AI_UNAVAILABLE: 503,
  INTERNAL: 500,
}

export class AppError extends Error {
  constructor(code, message, { status, fields } = {}) {
    super(message)
    this.name = 'AppError'
    this.code = code
    this.status = status ?? STATUS_BY_CODE[code] ?? 500
    if (fields && Object.keys(fields).length) this.fields = fields
  }
}

export const badRequest = (message, fields) => new AppError('VALIDATION', message, { fields })
export const notFound = (message = 'Not found.') => new AppError('NOT_FOUND', message)
export const conflict = (message, fields) => new AppError('CONFLICT', message, { fields })
export const forbidden = (message = "You don't have permission to do that.") => new AppError('FORBIDDEN', message)
export const unauthenticated = (message = 'Please log in first.') => new AppError('UNAUTHENTICATED', message)

/** { fieldPath: firstMessage } from a ZodError. Nested paths are joined with dots. */
export function zodFields(err) {
  const fields = {}
  for (const issue of err.issues) {
    const key = issue.path.length ? issue.path.join('.') : '_'
    if (!(key in fields)) fields[key] = issue.message
  }
  return fields
}

/** Parse with a zod schema; throw a 400 with `fields` on failure. */
export function parseBody(schema, data) {
  const result = schema.safeParse(data ?? {})
  if (!result.success) throw toAppError(result.error)
  return result.data
}

function toAppError(err) {
  if (err instanceof AppError) return err
  if (err instanceof ZodError) {
    const fields = zodFields(err)
    const first = Object.values(fields)[0] ?? 'Please check the form and try again.'
    return new AppError('VALIDATION', first, { fields })
  }
  // body-parser errors
  if (err?.type === 'entity.parse.failed') return new AppError('VALIDATION', 'The request body is not valid JSON.')
  if (err?.type === 'entity.too.large') return new AppError('VALIDATION', 'That request is too large.', { status: 413 })
  if (err?.type === 'encoding.unsupported' || err?.type === 'charset.unsupported') {
    return new AppError('VALIDATION', 'Unsupported request encoding.', { status: 415 })
  }
  // MongoDB duplicate key
  if (err?.code === 11000 || err?.cause?.code === 11000) {
    const key = Object.keys(err.keyPattern ?? err.cause?.keyPattern ?? {})[0] ?? ''
    if (key === 'email') return new AppError('CONFLICT', 'An account with this email already exists.', { fields: { email: 'An account with this email already exists.' } })
    if (key.endsWith('username')) return new AppError('CONFLICT', 'That username is taken. Try another one.', { fields: { username: 'That username is taken. Try another one.' } })
    return new AppError('CONFLICT', 'That already exists.')
  }
  if (err?.name === 'CastError') return new AppError('NOT_FOUND', 'Not found.')
  if (err?.name === 'ValidationError' && err.errors) {
    const fields = {}
    for (const [k, v] of Object.entries(err.errors)) fields[k] = v.message
    return new AppError('VALIDATION', Object.values(fields)[0] ?? 'Invalid data.', { fields })
  }
  return null
}

/** 404 JSON for unknown /api routes. */
export function apiNotFound(req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'This API route does not exist.' } })
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  let appErr = toAppError(err)
  if (!appErr) {
    if (!req.app.get('quietErrors')) console.error('[linkbery] unexpected error:', err)
    appErr = new AppError('INTERNAL', 'Something went wrong on our side. Please try again.')
  }
  if (res.headersSent) return
  const body = { code: appErr.code, message: appErr.message }
  if (appErr.fields) body.fields = appErr.fields
  res.status(appErr.status).json({ error: body })
}
