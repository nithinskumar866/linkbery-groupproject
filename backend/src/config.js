// Environment parsing with defaults and validation (API.md section 1).
// loadConfig() never reads files: server.js loads backend/.env first.

const DEV_JWT_SECRET = 'linkbery-dev-secret-do-not-use-in-production-0000'
const MIN_SECRET = 32

const list = (v) =>
  String(v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

function bool(v, fallback) {
  if (v === undefined || v === null || String(v).trim() === '') return fallback
  return /^(1|true|yes|on)$/i.test(String(v).trim())
}

function int(v, fallback, name) {
  if (v === undefined || String(v).trim() === '') return fallback
  const n = Number(v)
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be a whole number (got "${v}").`)
  return n
}

/**
 * Build the config object from an env map. Throws with a clear message when a
 * production setting is missing or invalid. `warnings` lists dev fallbacks used.
 */
export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development'
  const isProduction = nodeEnv === 'production'
  const isTest = nodeEnv === 'test'
  const warnings = []

  let jwtSecret = (env.JWT_SECRET ?? '').trim()
  if (isProduction) {
    if (jwtSecret.length < MIN_SECRET) throw new Error(`JWT_SECRET must be set to at least ${MIN_SECRET} characters in production.`)
  } else if (!jwtSecret) {
    jwtSecret = DEV_JWT_SECRET
    if (!isTest) warnings.push('JWT_SECRET is not set: using a fixed development secret. Set JWT_SECRET before deploying.')
  }

  const mongodbUri = (env.MONGODB_URI ?? '').trim() || null
  if (isProduction && !mongodbUri) throw new Error('MONGODB_URI must be set in production.')

  const clientOrigins = list(env.CLIENT_ORIGIN || 'http://localhost:5183').map((o) => o.replace(/\/+$/, ''))

  return {
    nodeEnv,
    isProduction,
    isTest,
    port: int(env.PORT, 4000, 'PORT'),
    mongodbUri,
    jwtSecret,
    clientOrigins,
    cookieSecure: bool(env.COOKIE_SECURE, isProduction),
    adminEmails: list(env.ADMIN_EMAILS).map((e) => e.toLowerCase()),
    bcryptCost: int(env.BCRYPT_COST, 12, 'BCRYPT_COST'),
    ollama: {
      OLLAMA_URL: (env.OLLAMA_URL ?? '').trim(),
      OLLAMA_MODEL: (env.OLLAMA_MODEL ?? '').trim(),
      OLLAMA_API_KEY: (env.OLLAMA_API_KEY ?? '').trim(),
    },
    rateLimits: {
      auth: { windowMs: 15 * 60 * 1000, max: 20 },
      skillGap: { windowMs: 60 * 1000, max: 10 },
      general: { windowMs: 60 * 1000, max: 300 },
    },
    // Injected in tests; the skill gap route uses globalThis.fetch otherwise.
    fetch: null,
    warnings,
  }
}
