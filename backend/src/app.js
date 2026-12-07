// createApp({ config }) -> Express app. Never listens or connects: server.js
// does that, and tests use their own in-memory database.
import cookieParser from 'cookie-parser'
import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import mongoose from 'mongoose'
import pkg from '../package.json' with { type: 'json' }
import { createAuth } from './middleware/auth.js'
import { apiNotFound, errorHandler } from './middleware/errors.js'
import { originCheck } from './middleware/origin.js'
import { createRateLimits } from './middleware/rateLimits.js'
import { adminRoutes } from './routes/admin.js'
import { authRoutes } from './routes/auth.js'
import { catalogRoutes } from './routes/catalog.js'
import { meRoutes } from './routes/me.js'
import { publicProfileRoutes } from './routes/publicProfiles.js'
import { reviewRoutes } from './routes/reviews.js'
import { skillGapRoutes } from './routes/skillGap.js'
import { createCatalog } from './services/catalog.js'

export function createApp({ config, catalog = createCatalog() } = {}) {
  if (!config) throw new Error('createApp needs a config (see src/config.js).')
  const app = express()
  const auth = createAuth(config)
  const limits = createRateLimits(config)
  const deps = { config, catalog, auth, limits }
  const allowedOrigins = new Set(config.clientOrigins)

  app.locals.catalog = catalog
  app.set('trust proxy', 1)
  app.set('etag', 'weak')
  if (config.isTest) app.set('quietErrors', true)

  app.use(helmet())
  app.use(
    '/api',
    cors({
      origin: (origin, cb) => cb(null, !origin || allowedOrigins.has(origin)),
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type'],
      maxAge: 600,
    }),
  )
  app.use('/api', limits.general)
  app.use(cookieParser())
  app.use('/api', originCheck(config))
  app.use(express.json({ limit: '512kb' }))

  app.get('/api/health', (req, res) => {
    const connected = mongoose.connection.readyState === 1
    res.set('Cache-Control', 'no-store')
    res.status(connected ? 200 : 503).json({ ok: connected, db: config.dbMode ?? 'connected', version: pkg.version })
  })

  // Pick up catalogue changes made by another server process (cheap version check, throttled).
  app.use('/api', async (req, res, next) => {
    await catalog.refresh()
    next()
  })

  app.use('/api/auth', authRoutes(deps))
  app.use('/api/me', meRoutes(deps))
  app.use('/api', reviewRoutes(deps))
  app.use('/api/public-profiles', publicProfileRoutes(deps))
  app.use('/api/catalog', catalogRoutes(deps))
  app.use('/api/admin', adminRoutes(deps))
  app.use('/api/skill-gap', skillGapRoutes(deps))

  app.use('/api', apiNotFound)
  app.use(errorHandler)
  return app
}
