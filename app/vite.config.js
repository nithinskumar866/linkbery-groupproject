import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { handleSkillGap } from './server/skillGap.js'

const MAX_BODY_BYTES = 100_000

// Dev only: serve POST /api/skill-gap with the same handler as the Vercel
// function (api/skill-gap.js), using env from .env / .env.local.
function skillGapDevApi(env) {
  return {
    name: 'linkbery-skill-gap-dev-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/skill-gap', (req, res, next) => {
        if (req.url && !['/', ''].includes(req.url.split('?')[0])) return next()
        const send = (status, json) => {
          res.statusCode = status
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.setHeader('Cache-Control', 'no-store')
          res.end(JSON.stringify(json))
        }
        if (req.method !== 'POST') {
          res.setHeader('Allow', 'POST')
          return send(405, { error: 'Method not allowed. Use POST.' })
        }
        const chunks = []
        let size = 0
        let tooLarge = false
        req.on('data', (chunk) => {
          size += chunk.length
          if (size > MAX_BODY_BYTES) tooLarge = true
          else chunks.push(chunk)
        })
        req.on('error', () => send(400, { error: 'Could not read the request.' }))
        req.on('end', async () => {
          if (tooLarge) return send(413, { error: 'The request is too large.' })
          let body = null
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          } catch {
            body = null
          }
          try {
            const { status, json } = await handleSkillGap(body, env)
            send(status, json)
          } catch {
            send(500, { error: 'Something went wrong.' })
          }
        })
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [react(), skillGapDevApi(env)],
  }
})
