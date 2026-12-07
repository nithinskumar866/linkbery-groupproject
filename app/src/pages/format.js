// Small text helpers shared by the pages.

/** "Provider · Platform", or the platform once when they are the same. */
export function byline(course) {
  if (!course) return ''
  const { provider, platform } = course
  if (provider && platform && provider.trim().toLowerCase() === platform.trim().toLowerCase()) return platform
  return [provider, platform].filter(Boolean).join(' · ')
}

/** "Beginner · 5 courses" */
export function pathMeta(path) {
  const n = path?.steps?.length || 0
  return [path?.level, `${n} ${n === 1 ? 'course' : 'courses'}`].filter(Boolean).join(' · ')
}

/** Local "YYYY-MM-DD" -> "16 Nov 2026" (options as for toLocaleDateString). */
export function formatDay(ymd, opts = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ''
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', opts)
}
