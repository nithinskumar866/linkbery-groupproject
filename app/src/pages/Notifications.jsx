import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BadgeCheck, Bell, CheckCheck, CircleSlash, Tag, Trash2 } from 'lucide-react'
import { useNotifications } from '../hooks/useNotifications.js'
import { useWatch } from '../hooks/useWatch.js'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import PageBand from '../components/PageBand.jsx'
import { describeNotification, timeAgo } from '../components/notify.js'
import { showToast, toastOnError } from '../components/toast.js'
import { formatDate, formatNumber, usePageTitle } from '../components/utils.js'
import { Empty, Wrap } from './parts.jsx'
import { ICON } from './iconProps.js'

const TYPE_ICON = { 'now-free': BadgeCheck, 'price-change': Tag, 'course-removed': CircleSlash }

export default function Notifications() {
  usePageTitle('Notifications')
  const { notifications, unreadCount, markRead, markAllRead, clearNotifications, refresh } = useNotifications()
  const { watchedIds } = useWatch()
  const [confirm, setConfirm] = useState(false)

  useEffect(() => {
    refresh().catch(() => {})
  }, [refresh])

  const onClear = async () => {
    setConfirm(false)
    if (await toastOnError(clearNotifications(), 'Could not clear your notifications.')) {
      showToast('Notifications cleared.', { type: 'info' })
    }
  }
  const onRead = (id) => toastOnError(markRead(id), 'Could not mark this alert as read.')

  const watching = watchedIds.length

  return (
    <div className="pg-notes-page">
      <PageBand
        crumbs={[{ label: 'Home', to: '/' }, { label: 'Profile', to: '/profile' }, { label: 'Notifications' }]}
        title="Notifications"
        desc="Alerts when a course you watch changes price, becomes free or is removed. Saved to your account."
        aside={
          notifications.length > 0 ? (
            <div className="pg-band-actions">
              <button type="button" className="btn btn-secondary" onClick={() => toastOnError(markAllRead(), 'Could not mark your alerts as read.')} disabled={!unreadCount}>
                <CheckCheck {...ICON} /> Mark all read
              </button>
              <button type="button" className="btn btn-danger" onClick={() => setConfirm(true)}>
                <Trash2 {...ICON} /> Clear all
              </button>
            </div>
          ) : null
        }
      />

      <Wrap className="pg-page-body">
        <p className="pg-result-count">
          {notifications.length > 0 && (
            <>
              <strong>{formatNumber(unreadCount)}</strong> unread of {formatNumber(notifications.length)} ·{' '}
            </>
          )}
          You are watching{' '}
          <Link to="/profile?tab=watching">
            {formatNumber(watching)} {watching === 1 ? 'course' : 'courses'}
          </Link>
          .
        </p>

        {notifications.length === 0 ? (
          <Empty
            icon={Bell}
            title="No notifications yet"
            hint="Select Watch price on any course page. If its price changes or it becomes free, you will see it here and on the bell in the header."
          >
            <Link className="btn btn-secondary" to="/courses">
              Browse courses
            </Link>
          </Empty>
        ) : (
          <ul className="nt-list">
            {notifications.map((n) => {
              const d = describeNotification(n)
              const IconCmp = TYPE_ICON[n.type] || Tag
              return (
                <li key={n.id} className={`card nt-item nt-${n.type} ${n.read ? '' : 'is-unread'}`}>
                  <span className="nt-icon" aria-hidden="true">
                    <IconCmp {...ICON} />
                  </span>
                  <div className="nt-body">
                    <p className="nt-title">
                      {!n.read && <span className="badge badge-brand nt-new">New</span>}
                      {d.title}
                    </p>
                    <p className="nt-text">{d.text}</p>
                    <p className="nt-time">
                      <time dateTime={n.createdAt} title={formatDate(n.createdAt)}>
                        {timeAgo(n.createdAt)}
                      </time>
                    </p>
                  </div>
                  <div className="nt-actions">
                    {n.type !== 'course-removed' && (
                      <Link
                        className="btn btn-secondary btn-sm"
                        to={`/courses/${encodeURIComponent(n.courseId)}`}
                        onClick={() => !n.read && onRead(n.id)}
                      >
                        View course<span className="visually-hidden">: {n.courseTitle}</span>
                      </Link>
                    )}
                    {!n.read && (
                      <button type="button" className="btn btn-link btn-sm" onClick={() => onRead(n.id)}>
                        Mark read<span className="visually-hidden">: {d.title}</span>
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Wrap>

      <ConfirmDialog
        open={confirm}
        title="Clear all notifications?"
        confirmLabel="Clear all"
        danger
        onConfirm={onClear}
        onCancel={() => setConfirm(false)}
      >
        <p>This removes every alert from your account. You keep watching your courses.</p>
      </ConfirmDialog>
    </div>
  )
}
