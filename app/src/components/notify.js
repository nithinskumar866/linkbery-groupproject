// Text helpers for watchlist notifications (CONTRACT.md section 19).

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
const UNITS = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
]

/** "3 hours ago", "yesterday", "just now". */
export function timeAgo(iso, now = Date.now()) {
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const secs = Math.round((t - now) / 1000)
  for (const [unit, size] of UNITS) {
    if (Math.abs(secs) >= size) return rtf.format(Math.round(secs / size), unit)
  }
  return 'just now'
}

const price = (p) => p || 'no listed price'

/** { title, text } for a notification. */
export function describeNotification(n) {
  const course = n.courseTitle || 'A course you watch'
  if (n.type === 'now-free') {
    return { title: `${course} is now ${n.to === 'Free to audit' ? 'free to audit' : 'free'}`, text: `It was ${price(n.from)}.` }
  }
  if (n.type === 'course-removed') {
    return { title: `${course} was removed`, text: 'It is no longer listed on Linkbery, so we stopped watching it.' }
  }
  return { title: `${course} changed price`, text: `From ${price(n.from)} to ${price(n.to)}.` }
}
