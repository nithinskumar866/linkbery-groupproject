// Profile tab panels added in round 3: Reviews, Notes, Plans and Watching.
import { Link } from 'react-router-dom'
import { BellOff, CalendarDays, Pencil, Star, Trash2 } from 'lucide-react'
import { getCourseById } from '../lib/courses.js'
import { getPathById } from '../lib/paths.js'
import { buildSchedule } from '../lib/planner.js'
import { useProgress } from '../hooks/useProgress.js'
import { usePlans } from '../hooks/usePlans.js'
import { useWatch } from '../hooks/useWatch.js'
import CourseMini from '../components/CourseMini.jsx'
import Linkify from '../components/Linkify.jsx'
import { showToast } from '../components/toast.js'
import { formatDate, formatNumber } from '../components/utils.js'
import { formatDay } from './format.js'
import { ICON } from './iconProps.js'

const courseHref = (id) => `/courses/${encodeURIComponent(id)}`

function Stars({ rating }) {
  return (
    <span className="rv-stars" role="img" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={16} fill={n <= rating ? 'currentColor' : 'none'} aria-hidden="true" />
      ))}
    </span>
  )
}

export function MyReviews({ reviews, empty }) {
  if (!reviews.length) return empty
  const sorted = [...reviews].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
  return (
    <ul className="pf-list">
      {sorted.map((r) => {
        const course = getCourseById(r.courseId)
        return (
          <li key={r.id} className="card pf-item">
            <div className="pf-item-head">
              <Link className="pf-item-title" to={courseHref(r.courseId)}>
                {course?.title || 'Course no longer listed'}
              </Link>
              <Stars rating={r.rating} />
            </div>
            {r.title && <p className="pf-item-strong">{r.title}</p>}
            <p className="pf-item-text pf-clamp">{r.body}</p>
            <div className="pf-item-foot">
              <span className="field-hint">
                {formatDate(r.updatedAt || r.createdAt)}
                {r.helpfulCount ? ` · ${formatNumber(r.helpfulCount)} found it helpful` : ''}
              </span>
              {course && (
                <Link className="btn btn-secondary btn-sm" to={`${courseHref(r.courseId)}#reviews`}>
                  <Pencil {...ICON} size={16} /> Edit on course page
                </Link>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export function MyNotes({ notes, empty }) {
  const entries = Object.entries(notes || {}).sort((a, b) => String(b[1]?.updatedAt).localeCompare(String(a[1]?.updatedAt)))
  if (!entries.length) return empty
  return (
    <ul className="pf-list">
      {entries.map(([courseId, note]) => {
        const course = getCourseById(courseId)
        return (
          <li key={courseId} className="card pf-item">
            <div className="pf-item-head">
              <Link className="pf-item-title" to={courseHref(courseId)}>
                {course?.title || 'Course no longer listed'}
              </Link>
              <span className="field-hint">{formatDate(note.updatedAt)}</span>
            </div>
            <div className="pf-item-text pf-note-text pf-clamp">
              <Linkify text={note.text} />
            </div>
            {course && (
              <div className="pf-item-foot">
                <Link className="btn btn-secondary btn-sm" to={courseHref(courseId)}>
                  <Pencil {...ICON} size={16} /> Open and edit
                </Link>
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function MyPlans({ plans, empty }) {
  const { progress } = useProgress()
  const { deletePlan } = usePlans()
  const entries = Object.entries(plans || {}).filter(([id]) => getPathById(id))
  if (!entries.length) return empty

  // Optimistic: the card disappears at once and comes back if the server says no.
  const onDelete = async (id) => {
    try {
      await deletePlan(id)
      showToast('Study plan deleted.', { type: 'info' })
    } catch (err) {
      showToast(err?.message || 'Could not delete this plan.', { type: 'error' })
    }
  }

  return (
    <ul className="pf-list pf-grid">
      {entries.map(([pathId, plan]) => {
        const path = getPathById(pathId)
        let schedule = null
        try {
          schedule = buildSchedule({
            pathId,
            hoursPerWeek: plan.hoursPerWeek,
            startDate: plan.startDate,
            includeOptional: plan.includeOptional,
            progressMap: progress,
            hoursOverride: plan.hoursOverride || {},
          })
        } catch {
          schedule = null
        }
        return (
          <li key={pathId} className="card pf-item">
            <p className="pg-eyebrow">Study plan</p>
            <Link className="pf-item-title" to={`/paths/${encodeURIComponent(pathId)}/plan`}>
              {path.title}
            </Link>
            <p className="pf-item-text">
              {formatNumber(plan.hoursPerWeek)} hours a week from {formatDay(plan.startDate)}
            </p>
            {schedule && schedule.items.length > 0 ? (
              <p className="pf-item-strong">
                <CalendarDays {...ICON} size={16} /> Finish by {formatDay(schedule.endDate)} · {formatNumber(schedule.weekCount)}{' '}
                {schedule.weekCount === 1 ? 'week' : 'weeks'}
              </p>
            ) : (
              <p className="pf-item-text">Nothing left to schedule.</p>
            )}
            <div className="pf-item-foot">
              <Link className="btn btn-secondary btn-sm" to={`/paths/${encodeURIComponent(pathId)}/plan`}>
                Open plan
              </Link>
              <button type="button" className="btn btn-danger btn-sm" onClick={() => onDelete(pathId)}>
                <Trash2 {...ICON} size={16} /> Delete<span className="visually-hidden"> plan for {path.title}</span>
              </button>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export function MyWatching({ ids, empty }) {
  const { toggleWatch } = useWatch()
  if (!ids?.length) return empty
  const onStop = async (id) => {
    try {
      await toggleWatch(id)
      showToast('Stopped watching this course.', { type: 'info' })
    } catch (err) {
      showToast(err?.message || 'Could not update your watchlist.', { type: 'error' })
    }
  }
  return (
    <>
      <p className="pg-result-count">
        You get an alert when one of these changes price. <Link to="/notifications">See notifications</Link>
      </p>
      <ul className="pf-list">
        {ids.map((id) => {
          const course = getCourseById(id)
          return (
            <li key={id}>
              <CourseMini course={course} className="card pf-watch">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => onStop(id)}>
                  <BellOff {...ICON} size={16} /> Stop watching<span className="visually-hidden">: {course?.title}</span>
                </button>
              </CourseMini>
            </li>
          )
        })}
      </ul>
    </>
  )
}
