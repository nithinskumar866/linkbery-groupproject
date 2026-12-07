import { useId, useMemo, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { CalendarDays, Download, Save, Trash2 } from 'lucide-react'
import { getCourseById } from '../lib/courses.js'
import { getPathById } from '../lib/paths.js'
import { buildIcs, buildSchedule, estimateHours, icsFileName } from '../lib/planner.js'
import { useAuth } from '../hooks/useAuth.js'
import { usePlans } from '../hooks/usePlans.js'
import { useProgress } from '../hooks/useProgress.js'
import PageBand from '../components/PageBand.jsx'
import { downloadText } from '../components/download.js'
import { showToast } from '../components/toast.js'
import { formatDate, formatNumber, usePageTitle } from '../components/utils.js'
import NotFound from './NotFound.jsx'
import { Note, Wrap } from './parts.jsx'
import { ICON } from './iconProps.js'
import { formatDay } from './format.js'

/** Today as "YYYY-MM-DD" in local time. */
function todayLocal() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const hoursText = (h) => {
  const n = Math.round(Number(h) * 10) / 10
  return `${formatNumber(n)} ${n === 1 ? 'hour' : 'hours'}`
}

function initialSettings(plan) {
  return {
    hours: String(plan?.hoursPerWeek ?? 5),
    startDate: plan?.startDate || todayLocal(),
    includeOptional: Boolean(plan?.includeOptional),
    skipCompleted: true,
    overrides: plan?.hoursOverride && typeof plan.hoursOverride === 'object' ? plan.hoursOverride : {},
  }
}

export default function PathPlan() {
  const { id } = useParams()
  const path = getPathById(id)
  usePageTitle(path ? `Study plan: ${path.title}` : 'Path not found')
  if (!path) {
    return <NotFound title="Learning path not found" message="This learning path does not exist or was removed." />
  }
  return <Planner key={path.id} path={path} />
}

function Planner({ path }) {
  const uid = useId()
  const location = useLocation()
  const { user } = useAuth()
  const { progress } = useProgress()
  const { getPlan, savePlan, deletePlan } = usePlans()
  const saved = user ? getPlan(path.id) : null
  const [s, setS] = useState(() => initialSettings(saved))
  const [busy, setBusy] = useState(null) // null | "save" | "delete"
  const update = (patch) => setS((cur) => ({ ...cur, ...patch }))

  const hoursPerWeek = /^\d+$/.test(s.hours) ? Number(s.hours) : NaN
  const hoursError = !Number.isInteger(hoursPerWeek) || hoursPerWeek < 1 || hoursPerWeek > 60 ? 'Enter a whole number from 1 to 60.' : null
  const dateError = /^\d{4}-\d{2}-\d{2}$/.test(s.startDate) ? null : 'Pick a start date.'

  const { schedule, error } = useMemo(() => {
    if (hoursError || dateError) return { schedule: null, error: null }
    try {
      return {
        schedule: buildSchedule({
          pathId: path.id,
          hoursPerWeek,
          startDate: s.startDate,
          includeOptional: s.includeOptional,
          skipCompleted: s.skipCompleted,
          progressMap: progress,
          hoursOverride: s.overrides,
        }),
        error: null,
      }
    } catch (err) {
      return { schedule: null, error: err?.message || 'Could not build a schedule.' }
    }
  }, [path.id, hoursPerWeek, hoursError, dateError, s, progress])

  const setOverride = (courseId, raw) => {
    const next = { ...s.overrides }
    const n = Number(raw)
    if (raw === '' || !Number.isFinite(n) || n <= 0) delete next[courseId]
    else next[courseId] = Math.min(1000, Math.round(n * 10) / 10)
    update({ overrides: next })
  }

  const onDownload = () => {
    if (!schedule) return
    downloadText(icsFileName(path.id), buildIcs(schedule, { pathTitle: path.title }), 'text/calendar')
    showToast('Calendar file downloaded. Open it to add the study blocks to your calendar.', { type: 'success' })
  }

  const onSave = async () => {
    if (!schedule || busy) return
    setBusy('save')
    try {
      await savePlan(path.id, {
        hoursPerWeek,
        startDate: s.startDate,
        includeOptional: s.includeOptional,
        hoursOverride: s.overrides,
      })
      showToast('Study plan saved to your profile.', { type: 'success' })
    } catch (err) {
      showToast(err?.message || 'Could not save this plan.', { type: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const onDelete = async () => {
    if (busy) return
    setBusy('delete')
    try {
      await deletePlan(path.id)
      showToast('Study plan deleted.', { type: 'info' })
    } catch (err) {
      showToast(err?.message || 'Could not delete this plan.', { type: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const skippedText = (courseId) => {
    const step = path.steps.find((st) => st.courseId === courseId)
    if (s.skipCompleted && progress?.[courseId]?.status === 'completed') return 'completed'
    return step?.optional ? 'optional' : 'skipped'
  }
  const hasOptional = path.steps.some((st) => st.optional)

  return (
    <div className="pg-plan">
      <PageBand
        crumbs={[
          { label: 'Home', to: '/' },
          { label: 'Learning paths', to: '/paths' },
          { label: path.title, to: `/paths/${encodeURIComponent(path.id)}` },
          { label: 'Study plan' },
        ]}
        title="Plan your schedule"
        desc={`Turn “${path.title}” into weekly study blocks you can add to your calendar.`}
      />

      <Wrap className="pg-page-body">
        <div className="pg-plan-top">
          <form className="card pg-form-card pg-plan-form" onSubmit={(e) => e.preventDefault()} aria-labelledby={`${uid}-set-h`}>
            <h2 id={`${uid}-set-h`} className="pg-h3">
              Your time
            </h2>
            <div className="pg-form-row">
              <div className="field">
                <label className="field-label" htmlFor={`${uid}-hours`}>
                  Hours per week
                </label>
                <input
                  id={`${uid}-hours`}
                  className="input"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={60}
                  step={1}
                  value={s.hours}
                  onChange={(e) => update({ hours: e.target.value })}
                  aria-invalid={hoursError ? true : undefined}
                  aria-describedby={hoursError ? `${uid}-hours-err` : `${uid}-hours-hint`}
                />
                {hoursError ? (
                  <span id={`${uid}-hours-err`} className="field-error">
                    {hoursError}
                  </span>
                ) : (
                  <span id={`${uid}-hours-hint`} className="field-hint">
                    About {formatNumber(Math.round((hoursPerWeek / 7) * 10) / 10)} hours a day.
                  </span>
                )}
              </div>
              <div className="field">
                <label className="field-label" htmlFor={`${uid}-start`}>
                  Start date
                </label>
                <input
                  id={`${uid}-start`}
                  className="input"
                  type="date"
                  value={s.startDate}
                  onChange={(e) => update({ startDate: e.target.value })}
                  aria-invalid={dateError ? true : undefined}
                  aria-describedby={dateError ? `${uid}-start-err` : undefined}
                />
                {dateError && (
                  <span id={`${uid}-start-err`} className="field-error">
                    {dateError}
                  </span>
                )}
              </div>
            </div>
            <div className="pg-plan-checks">
              {hasOptional && (
                <label className="check-row pg-check">
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={s.includeOptional}
                    onChange={(e) => update({ includeOptional: e.target.checked })}
                  />
                  <span>Include optional steps</span>
                </label>
              )}
              <label className="check-row pg-check">
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={s.skipCompleted}
                  onChange={(e) => update({ skipCompleted: e.target.checked })}
                />
                <span>Skip courses I have completed</span>
              </label>
            </div>
          </form>

          <aside className="pg-plan-side" aria-labelledby={`${uid}-sum-h`}>
            <div className="pg-side-card">
              <div className="pg-side-body">
                <h2 id={`${uid}-sum-h`} className="pg-side-label">
                  Your plan
                </h2>
                {schedule && schedule.items.length > 0 ? (
                  <>
                    <p className="pg-plan-finish">
                      <span className="pg-plan-finish-label">Finish by</span>
                      <span className="pg-plan-finish-date">{formatDay(schedule.endDate, { day: 'numeric', month: 'long', year: 'numeric' })}</span>
                    </p>
                    <dl className="pg-plan-stats">
                      <div>
                        <dt>Total</dt>
                        <dd>{hoursText(schedule.totalHours)}</dd>
                      </div>
                      <div>
                        <dt>Weeks</dt>
                        <dd>{formatNumber(schedule.weekCount)}</dd>
                      </div>
                      <div>
                        <dt>Courses</dt>
                        <dd>{formatNumber(schedule.items.length)}</dd>
                      </div>
                    </dl>
                    <button type="button" className="btn btn-primary pg-btn-block pg-btn-lg" onClick={onDownload}>
                      <Download {...ICON} /> Download calendar (.ics)
                    </button>
                    {user ? (
                      <div className="pg-plan-save">
                        <button type="button" className="btn btn-secondary pg-btn-block" onClick={onSave} disabled={Boolean(busy)}>
                          <Save {...ICON} /> {busy === 'save' ? 'Saving…' : saved ? 'Update saved plan' : 'Save plan'}
                        </button>
                        {saved && (
                          <button type="button" className="btn btn-danger pg-btn-block" onClick={onDelete} disabled={Boolean(busy)}>
                            <Trash2 {...ICON} /> Delete saved plan
                          </button>
                        )}
                      </div>
                    ) : (
                      <p className="pg-side-note">
                        This is a preview.{' '}
                        <Link to="/login" state={{ from: location, message: 'Log in to save your study plan.' }}>
                          Log in
                        </Link>{' '}
                        to save it to your profile.
                      </p>
                    )}
                    <p className="pg-side-note">
                      {saved?.updatedAt ? `Saved ${formatDate(saved.updatedAt)}. ` : ''}Saved plans are kept in your account.
                    </p>
                  </>
                ) : schedule ? (
                  <p className="pg-side-note">Every course in this path is completed or skipped, so there is nothing to schedule.</p>
                ) : (
                  <p className="pg-side-note">{error || 'Fix the highlighted fields to see your plan.'}</p>
                )}
              </div>
            </div>
          </aside>
        </div>

        {schedule && schedule.items.length > 0 && (
          <>
            <section className="card pg-plan-courses" aria-labelledby={`${uid}-courses-h`}>
              <h2 id={`${uid}-courses-h`} className="pg-h3">
                Courses and hours
              </h2>
              <p className="pg-section-desc pg-plan-courses-desc">
                Hours are estimates from each course’s listed duration. Change any of them to match your pace.
              </p>
              <ol className="pg-plan-items">
                {schedule.items.map((it) => {
                  const course = getCourseById(it.courseId)
                  const est = estimateHours(course)
                  const override = s.overrides[it.courseId]
                  const inputId = `${uid}-h-${it.courseId}`
                  return (
                    <li key={it.courseId} className="pg-plan-item">
                      <div className="pg-plan-item-main">
                        <span className="pg-plan-item-step">{it.title}</span>
                        <Link className="pg-plan-item-title" to={`/courses/${encodeURIComponent(it.courseId)}`}>
                          {course?.title || it.courseId}
                        </Link>
                        <span className="pg-plan-item-meta">
                          {it.weekStart === it.weekEnd ? `Week ${it.weekStart}` : `Weeks ${it.weekStart}–${it.weekEnd}`} ·{' '}
                          {formatDay(it.startDate, { day: 'numeric', month: 'short' })} to{' '}
                          {formatDay(it.endDate, { day: 'numeric', month: 'short', year: 'numeric' })}
                        </span>
                        <span className="pg-plan-item-basis" id={`${inputId}-basis`}>
                          {override ? `You set ${hoursText(override)}. ` : ''}
                          {est.basis}.
                        </span>
                      </div>
                      <div className="pg-plan-item-hours">
                        <label className="field-label" htmlFor={inputId}>
                          Hours
                        </label>
                        <div className="pg-plan-hours-row">
                          <input
                            id={inputId}
                            className="input input-sm pg-plan-hours"
                            type="number"
                            inputMode="decimal"
                            min={0.5}
                            max={1000}
                            step={0.5}
                            value={override ?? ''}
                            placeholder={String(est.hours)}
                            onChange={(e) => setOverride(it.courseId, e.target.value)}
                            aria-describedby={`${inputId}-basis`}
                          />
                          {override != null && (
                            <button type="button" className="btn btn-link btn-sm" onClick={() => setOverride(it.courseId, '')}>
                              Reset
                            </button>
                          )}
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ol>
              {schedule.skipped.length > 0 && (
                <Note type="info">
                  Not scheduled:{' '}
                  {schedule.skipped.map((cid, i) => (
                    <span key={cid}>
                      {i > 0 && ', '}
                      {getCourseById(cid)?.title || cid} ({skippedText(cid)})
                    </span>
                  ))}
                  .
                </Note>
              )}
            </section>

            <section aria-labelledby={`${uid}-weeks-h`} className="pg-plan-weeks-wrap">
              <div className="pg-section-head">
                <div className="pg-section-head-text">
                  <h2 id={`${uid}-weeks-h`} className="pg-h3">
                    Week by week
                  </h2>
                  <p className="pg-section-desc">
                    {formatNumber(schedule.weekCount)} {schedule.weekCount === 1 ? 'week' : 'weeks'} at up to {hoursText(schedule.hoursPerWeek)} a week.
                  </p>
                </div>
              </div>
              <ol className="pg-weeks">
                {schedule.weeks.map((w) => (
                  <li key={w.index} className="pg-week">
                    <div className="pg-week-rail" aria-hidden="true">
                      <CalendarDays {...ICON} size={16} />
                    </div>
                    <div className="card pg-week-card">
                      <div className="pg-week-head">
                        <h3 className="pg-week-title">Week {w.index}</h3>
                        <span className="pg-week-dates">
                          {formatDay(w.start, { day: 'numeric', month: 'short' })} – {formatDay(w.end, { day: 'numeric', month: 'short', year: 'numeric' })}
                        </span>
                        <span className="badge">{hoursText(w.hours)}</span>
                      </div>
                      <ul className="pg-week-items">
                        {w.items.map((wi) => (
                          <li key={wi.courseId}>
                            <span className="pg-week-course">{getCourseById(wi.courseId)?.title || wi.courseId}</span>
                            <span className="pg-week-hours pg-num">{hoursText(wi.hours)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          </>
        )}
      </Wrap>
    </div>
  )
}
