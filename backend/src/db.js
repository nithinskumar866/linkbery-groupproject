// Database connection. With MONGODB_URI: connect to it. In development without
// it: start a local MongoDB (mongodb-memory-server) whose data is kept in
// backend/.data/db, so accounts survive restarts. Production requires MONGODB_URI.
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import mongoose from 'mongoose'

export const DEV_DB_PATH = fileURLToPath(new URL('../.data/db', import.meta.url))

let memoryServer = null

/** Connect mongoose. Returns "connected" (real database) or "memory" (local dev database). */
export async function connect(config, log = console) {
  mongoose.set('strictQuery', true)
  if (config.mongodbUri) {
    await mongoose.connect(config.mongodbUri, { serverSelectionTimeoutMS: 10000 })
    log.info('[linkbery] connected to MongoDB.')
    return 'connected'
  }
  if (config.isProduction) throw new Error('MONGODB_URI must be set in production.')

  // Dev dependency: only loaded when it is actually needed.
  const { MongoMemoryServer } = await import('mongodb-memory-server')
  mkdirSync(DEV_DB_PATH, { recursive: true })
  memoryServer = await MongoMemoryServer.create({ instance: { dbPath: DEV_DB_PATH, storageEngine: 'wiredTiger' } })
  await mongoose.connect(memoryServer.getUri('linkbery'))
  log.info(`[linkbery] MONGODB_URI is not set: using a local development database stored in ${DEV_DB_PATH}`)
  log.info('[linkbery] (delete that folder to start fresh; set MONGODB_URI to use a real MongoDB).')
  return 'memory'
}

export async function disconnect() {
  await mongoose.disconnect()
  if (memoryServer) {
    // Keep the files on disk: that's the point of the persistent dev database.
    await memoryServer.stop({ doCleanup: false })
    memoryServer = null
  }
}
