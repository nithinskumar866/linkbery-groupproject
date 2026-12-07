import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth.js'
import { useWatch } from '../hooks/useWatch.js'
import { Bell } from './icons.js'
import { showToast } from './toast.js'

/** "Watch price" toggle for the course side card. Guests go to /login and come back. */
export default function WatchButton({ courseId, courseTitle, className = '' }) {
  const { user } = useAuth()
  const { isWatched, toggleWatch } = useWatch()
  const navigate = useNavigate()
  const location = useLocation()
  const [busy, setBusy] = useState(false)
  const on = Boolean(user) && isWatched(courseId)

  const onClick = async () => {
    if (!user) {
      navigate('/login', { state: { from: location, message: 'Log in to watch course prices and get alerts.' } })
      return
    }
    if (busy) return
    setBusy(true)
    try {
      const now = await toggleWatch(courseId)
      showToast(now ? 'Watching the price. You will get an alert here if it changes.' : 'Stopped watching this course.', {
        type: now ? 'success' : 'info',
      })
    } catch (err) {
      showToast(err?.message || 'Could not update your watchlist.', { type: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      className={`btn btn-secondary watch-btn ${on ? 'is-active' : ''} ${className}`.trim()}
      onClick={onClick}
      aria-pressed={on}
      aria-busy={busy || undefined}
      disabled={busy}
      aria-label={courseTitle ? `Watch price: ${courseTitle}` : undefined}
    >
      <Bell fill={on ? 'currentColor' : 'none'} />
      {on ? 'Watching price' : 'Watch price'}
    </button>
  )
}
