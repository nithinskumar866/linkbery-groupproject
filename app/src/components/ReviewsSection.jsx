import { useId, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth.js'
import { useReviews } from '../hooks/useReviews.js'
import ConfirmDialog from './ConfirmDialog.jsx'
import StarRatingInput from './StarRatingInput.jsx'
import { Pencil, Star, ThumbsUp, Trash2 } from './icons.js'
import { showToast, toastOnError } from './toast.js'
import { formatDate, formatNumber } from './utils.js'

const TITLE_MAX = 100
const BODY_MIN = 10
const BODY_MAX = 2000
const SORTS = [
  { value: 'newest', label: 'Newest' },
  { value: 'helpful', label: 'Most helpful' },
  { value: 'highest', label: 'Highest rating' },
  { value: 'lowest', label: 'Lowest rating' },
]

function Stars({ rating, size = 16 }) {
  return (
    <span className="rv-stars" role="img" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={size} fill={n <= Math.round(rating) ? 'currentColor' : 'none'} aria-hidden="true" />
      ))}
    </span>
  )
}

function ReviewForm({ initial, onSave, onCancel }) {
  const uid = useId()
  const [rating, setRating] = useState(initial?.rating ?? 0)
  const [title, setTitle] = useState(initial?.title ?? '')
  const [body, setBody] = useState(initial?.body ?? '')
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState(null)
  const [busy, setBusy] = useState(false)

  const onSubmit = async (e) => {
    e.preventDefault()
    const errs = {}
    if (!rating) errs.rating = 'Choose a rating from 1 to 5 stars.'
    if (body.trim().length < BODY_MIN) errs.body = `Write at least ${BODY_MIN} characters.`
    setErrors(errs)
    setFormError(null)
    if (Object.keys(errs).length || busy) return
    setBusy(true)
    try {
      await onSave({ rating, title: title.trim(), body: body.trim() })
    } catch (err) {
      setFormError(err?.message || 'Could not save your review.')
      setBusy(false)
    }
  }

  return (
    <form className="rv-form" onSubmit={onSubmit} noValidate aria-labelledby={`${uid}-h`}>
      <h3 id={`${uid}-h`} className="rv-form-title">
        {initial ? 'Edit your review' : 'Write a review'}
      </h3>
      {formError && (
        <p className="alert alert-error" role="alert">
          {formError}
        </p>
      )}
      <StarRatingInput value={rating} onChange={setRating} error={errors.rating} />
      <div className="field">
        <label className="field-label" htmlFor={`${uid}-title`}>
          Title <span className="rv-optional">(optional)</span>
        </label>
        <input
          id={`${uid}-title`}
          className="input"
          type="text"
          maxLength={TITLE_MAX}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Sum it up in a few words"
        />
      </div>
      <div className="field">
        <label className="field-label" htmlFor={`${uid}-body`}>
          Your review
        </label>
        <textarea
          id={`${uid}-body`}
          className="textarea"
          rows={5}
          maxLength={BODY_MAX}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="What did you like? Who is this course for? Was it worth the time?"
          aria-invalid={errors.body ? true : undefined}
          aria-describedby={`${uid}-count${errors.body ? ` ${uid}-body-err` : ''}`}
        />
        <span id={`${uid}-count`} className="field-hint pg-num">
          {body.length} / {formatNumber(BODY_MAX)} characters (at least {BODY_MIN})
        </span>
        {errors.body && (
          <span id={`${uid}-body-err`} className="field-error">
            {errors.body}
          </span>
        )}
      </div>
      <div className="pg-form-actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Saving…' : initial ? 'Update review' : 'Post review'}
        </button>
        {onCancel && (
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}

/** "Student reviews on Linkbery" on the course page (CONTRACT.md section 17). */
export default function ReviewsSection({ course }) {
  const uid = useId()
  const { user } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [sort, setSort] = useState('newest')
  const [editing, setEditing] = useState(false)
  const [confirmId, setConfirmId] = useState(null)
  const { reviews, summary, myReview, loading, error, reload, saveReview, deleteReview, toggleHelpful } = useReviews(course.id, { sort })

  // Rejects with a friendly message; the form shows it.
  const onSave = async (fields) => {
    const updating = Boolean(myReview)
    await saveReview(fields)
    setEditing(false)
    showToast(updating ? 'Your review was updated.' : 'Thanks! Your review is posted.', { type: 'success' })
  }

  const onDelete = async () => {
    const id = confirmId
    setConfirmId(null)
    try {
      await deleteReview(id)
      setEditing(false)
      showToast('Your review was deleted.', { type: 'info' })
    } catch (err) {
      showToast(err?.message || 'Could not delete your review.', { type: 'error' })
    }
  }

  const onHelpful = (review) => {
    if (!user) {
      navigate('/login', { state: { from: location, message: 'Log in to mark reviews as helpful.' } })
      return
    }
    toastOnError(toggleHelpful(review.id), 'Could not update this review.')
  }

  const max = Math.max(1, ...Object.values(summary.distribution || {}))
  const showForm = user && !loading && (!myReview || editing)

  return (
    <section id="reviews" className="rv" aria-labelledby={`${uid}-h`}>
      <div className="pg-section-head rv-head">
        <div className="pg-section-head-text">
          <h2 id={`${uid}-h`} className="pg-h3">
            Student reviews on Linkbery
          </h2>
          <p className="pg-section-desc">
            Written by learners on Linkbery, separate from the {course.platform ? `${course.platform} ` : 'provider '}
            rating above.
          </p>
        </div>
      </div>

      {error && !loading && (
        <div className="alert alert-error rv-error" role="alert">
          <span>{error}</span>{' '}
          <button type="button" className="btn btn-link btn-sm" onClick={reload}>
            Try again
          </button>
        </div>
      )}

      <div className="card rv-panel" aria-busy={loading || undefined}>
        <div className="rv-summary">
          {loading ? (
            <div className="rv-average" role="status">
              <span className="rv-average-count">Loading reviews…</span>
            </div>
          ) : summary.count > 0 ? (
            <div className="rv-average">
              <span className="rv-average-value">{summary.average?.toFixed(1)}</span>
              <Stars rating={summary.average || 0} size={18} />
              <span className="rv-average-count">
                {formatNumber(summary.count)} {summary.count === 1 ? 'review' : 'reviews'}
              </span>
            </div>
          ) : (
            <div className="rv-average">
              <span className="rv-average-none">No reviews yet</span>
              <span className="rv-average-count">Be the first to review this course.</span>
            </div>
          )}
          <ul className="rv-dist" aria-label="Rating distribution">
            {[5, 4, 3, 2, 1].map((n) => {
              const c = summary.distribution?.[n] || 0
              return (
                <li key={n} className="rv-dist-row">
                  <span className="rv-dist-label">
                    {n} <Star size={12} fill="currentColor" aria-hidden="true" />
                    <span className="visually-hidden"> stars</span>
                  </span>
                  <span className="rv-dist-track" aria-hidden="true">
                    <span className="rv-dist-fill" style={{ width: `${(c / max) * 100}%` }} />
                  </span>
                  <span className="rv-dist-count pg-num">{c}</span>
                </li>
              )
            })}
          </ul>
        </div>

        <div className="rv-write">
          {showForm ? (
            <ReviewForm
              key={myReview?.id || 'new'}
              initial={editing ? myReview : null}
              onSave={onSave}
              onCancel={editing ? () => setEditing(false) : null}
            />
          ) : !user ? (
            <div className="rv-login">
              <p>Taken this course? Share what it was like.</p>
              <Link className="btn btn-secondary" to="/login" state={{ from: location, message: 'Log in to write a review.' }}>
                Log in to write a review
              </Link>
            </div>
          ) : loading ? null : (
            <div className="rv-login">
              <p>You reviewed this course. You can change or delete your review below.</p>
            </div>
          )}
        </div>
      </div>

      {reviews.length > 0 && (
        <>
          <div className="rv-toolbar">
            <span className="rv-toolbar-count">
              {formatNumber(reviews.length)} {reviews.length === 1 ? 'review' : 'reviews'}
            </span>
            <label className="list-sort-label" htmlFor={`${uid}-sort`}>
              Sort by
            </label>
            <select id={`${uid}-sort`} className="select select-sm rv-sort" value={sort} onChange={(e) => setSort(e.target.value)}>
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <ul className="rv-list">
            {reviews.map((r) => {
              const mine = Boolean(user) && r.mine
              const helped = Boolean(user) && r.helpfulByMe
              const edited = r.updatedAt && r.updatedAt !== r.createdAt
              return (
                <li key={r.id} className={`card rv-item ${mine ? 'is-mine' : ''}`}>
                  <div className="rv-item-head">
                    <Stars rating={r.rating} />
                    {r.title && <h3 className="rv-item-title">{r.title}</h3>}
                  </div>
                  <p className="rv-item-body">{r.body}</p>
                  <p className="rv-item-meta">
                    <span className="rv-item-author">{r.userName}</span>
                    {mine && <span className="badge badge-brand">Your review</span>}
                    <span>
                      {formatDate(r.createdAt)}
                      {edited ? ' (edited)' : ''}
                    </span>
                  </p>
                  <div className="rv-item-actions">
                    {mine ? (
                      <>
                        <span className="rv-helpful-count">
                          {r.helpfulCount > 0 &&
                            `${formatNumber(r.helpfulCount)} ${r.helpfulCount === 1 ? 'person' : 'people'} found this helpful`}
                        </span>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(true)}>
                          <Pencil size={16} /> Edit
                        </button>
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => setConfirmId(r.id)}>
                          <Trash2 size={16} /> Delete
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className={`btn btn-secondary btn-sm rv-helpful ${helped ? 'is-active' : ''}`}
                        aria-pressed={helped}
                        onClick={() => onHelpful(r)}
                      >
                        <ThumbsUp size={16} fill={helped ? 'currentColor' : 'none'} /> Helpful
                        {r.helpfulCount > 0 && <span className="pg-num">({formatNumber(r.helpfulCount)})</span>}
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </>
      )}

      <ConfirmDialog
        open={Boolean(confirmId)}
        title="Delete your review?"
        confirmLabel="Delete review"
        danger
        onConfirm={onDelete}
        onCancel={() => setConfirmId(null)}
      >
        <p>This removes your rating and review of {course.title}. You can write a new one later.</p>
      </ConfirmDialog>
    </section>
  )
}
