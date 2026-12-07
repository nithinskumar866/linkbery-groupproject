// GET /api/catalog/overrides: the admin overrides the client applies on top of
// its bundled catalogue. Express adds an ETag, so unchanged data returns 304.
import { Router } from 'express'

export function catalogRoutes({ catalog }) {
  const router = Router()
  router.get('/overrides', async (req, res) => {
    const st = await catalog.refresh({ force: true })
    res.set('Cache-Control', 'no-cache')
    res.json({ version: st.version, courses: st.overrides.courses, paths: st.overrides.paths })
  })
  return router
}
