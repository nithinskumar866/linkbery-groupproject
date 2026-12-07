// Vercel Node function: POST /api/skill-gap (CONTRACT.md section 14).
import { handleSkillGap } from '../server/skillGap.js'

export const config = { maxDuration: 30 }

function parseBody(body) {
  if (typeof body === 'string') {
    try {
      return JSON.parse(body)
    } catch {
      return null
    }
  }
  if (body instanceof Uint8Array) {
    return parseBody(new TextDecoder().decode(body))
  }
  return body ?? null
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    res.status(405).json({ error: 'Method not allowed. Use POST.' })
    return
  }
  const { status, json } = await handleSkillGap(parseBody(req.body), process.env)
  res.status(status).json(json)
}
