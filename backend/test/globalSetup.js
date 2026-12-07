// One in-memory MongoDB for the whole run; every test file uses its own database.
import { MongoMemoryServer } from 'mongodb-memory-server'

let server

export async function setup(project) {
  server = await MongoMemoryServer.create()
  project.provide('mongoUri', server.getUri())
}

export async function teardown() {
  await server?.stop()
}
