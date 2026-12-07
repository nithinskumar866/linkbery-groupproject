import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth.js'
import { useNotifications } from '../hooks/useNotifications.js'
import { Bell, CheckCheck } from './icons.js'
import { describeNotification, timeAgo } from './notify.js'
import { toastOnError } from './toast.js'

/** Header bell for logged-in users: unread badge and a panel with the latest 5 alerts. */
export default function NotificationBell() {
  const { user } = useAuth()
  const { notifications, unreadCount, markRead, markAllRead, refresh } = useNotifications()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const buttonRef = useRef(null)
  const uid = useId()

  // Opening the panel fetches the latest alerts (an admin may have changed a price meanwhile).
  useEffect(() => {
    if (open) refresh().catch(() => {})
  }, [open, refresh])

  useEffect(() => {
    if (!open) return undefined
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (!user) return null
  const latest = notifications.slice(0, 5)
  const close = () => setOpen(false)
  const label = unreadCount ? `Notifications, ${unreadCount} unread` : 'Notifications'

  return (
    <div
      className="bell"
      ref={ref}
      onBlur={(e) => {
        if (open && e.relatedTarget && !ref.current?.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className={`btn btn-ghost btn-icon bell-button ${open ? 'is-open' : ''}`}
        aria-label={label}
        aria-expanded={open}
        aria-controls={`${uid}-panel`}
        onClick={() => setOpen((o) => !o)}
      >
        <Bell />
        {unreadCount > 0 && (
          <span className="bell-count" aria-hidden="true">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>
      {open && (
        <div className="menu bell-panel" id={`${uid}-panel`} role="region" aria-label="Latest notifications">
          <div className="bell-head">
            <span className="bell-title">Notifications</span>
            {unreadCount > 0 && (
              <button type="button" className="btn btn-link btn-sm bell-mark" onClick={() => toastOnError(markAllRead(), 'Could not mark your alerts as read.')}>
                <CheckCheck size={16} /> Mark all read
              </button>
            )}
          </div>
          {latest.length === 0 ? (
            <p className="bell-empty">
              No alerts yet. Use <strong>Watch price</strong> on a course page and we will tell you here when its price
              changes.
            </p>
          ) : (
            <ul className="bell-list">
              {latest.map((n) => {
                const d = describeNotification(n)
                return (
                  <li key={n.id}>
                    <Link
                      className={`bell-item ${n.read ? '' : 'is-unread'}`}
                      to={n.type === 'course-removed' ? '/notifications' : `/courses/${encodeURIComponent(n.courseId)}`}
                      onClick={() => {
                        if (!n.read) toastOnError(markRead(n.id), 'Could not mark this alert as read.')
                        close()
                      }}
                    >
                      <span className="bell-dot" aria-hidden="true" />
                      <span className="bell-item-text">
                        <span className="bell-item-title">
                          {!n.read && <span className="visually-hidden">Unread: </span>}
                          {d.title}
                        </span>
                        <span className="bell-item-sub">
                          {d.text} · {timeAgo(n.createdAt)}
                        </span>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
          <Link className="bell-all" to="/notifications" onClick={close}>
            See all notifications
          </Link>
        </div>
      )}
    </div>
  )
}
