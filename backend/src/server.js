// Entry point: load backend/.env, connect to the database, run the price alert
// check once and listen. Shuts down cleanly on SIGINT / SIGTERM.
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createApp } from './app.js'
import { loadConfig } from './config.js'
import { connect, disconnect } from './db.js'
import { Review } from './models/Review.js'
import { User } from './models/User.js'
import { runAlertCheck } from './services/alerts.js'
import { createCatalog } from './services/catalog.js'

const envFile = fileURLToPath(new URL('../.env', import.meta.url))
if (existsSync(envFile)) process.loadEnvFile(envFile)

let config
try {
  config = loadConfig(process.env)
} catch (err) {
  console.error(`[linkbery] configuration error: ${err.message}`)
  process.exit(1)
}
for (const w of config.warnings) console.warn(`[linkbery] warning: ${w}`)

try {
  config.dbMode = await connect(config, console)
  await Promise.all([User.init(), Review.init()])
} catch (err) {
  console.error(`[linkbery] could not connect to the database: ${err.message}`)
  process.exit(1)
}

const catalog = createCatalog()
await catalog.refresh({ force: true })
try {
  const created = await runAlertCheck(catalog)
  if (created) console.info(`[linkbery] price alert check: ${created} new notification(s).`)
} catch (err) {
  console.error('[linkbery] price alert check failed:', err)
}

const app = createApp({ config, catalog })
const server = app.listen(config.port, () => {
  console.info(`[linkbery] API listening on http://localhost:${config.port}/api (${config.nodeEnv})`)
  if (!config.ollama.OLLAMA_URL) console.info('[linkbery] OLLAMA_URL is not set: the skill gap AI will answer 503.')
})

let stopping = false
async function shutdown(signal) {
  if (stopping) return
  stopping = true
  console.info(`[linkbery] ${signal} received, shutting down...`)
  const force = setTimeout(() => process.exit(1), 10000)
  force.unref()
  server.close()
  server.closeIdleConnections?.()
  try {
    await disconnect()
  } catch (err) {
    console.error('[linkbery] error while closing the database:', err)
  }
  process.exit(0)
}
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
