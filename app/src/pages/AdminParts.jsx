// Shared pieces of the admin pages.
import { ShieldAlert, RefreshCw } from 'lucide-react'
import { ICON } from './iconProps.js'

/** Admin notice plus the "Reload to apply changes" banner while needsReload is true. */
export function AdminNotices({ needsReload }) {
  return (
    <>
      {needsReload && (
        <div className="alert alert-warn ad-reload" role="status">
          <RefreshCw {...ICON} />
          <p className="ad-reload-text">
            <strong>Reload to apply changes.</strong> Course and path data is read once when the page loads.
          </p>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => window.location.reload()}>
            Reload now
          </button>
        </div>
      )}
      <div className="demo-notice" role="note">
        <ShieldAlert {...ICON} />
        <p>
          <strong>Admin.</strong> Changes are saved on the Linkbery server and apply to everyone after a reload. Watchers
          of a course get an alert when its price changes or it is removed.
        </p>
      </div>
    </>
  )
}

/** Field wrapper with label, optional hint and error, wired for screen readers. */
export function Field({ id, label, hint, error, children, className = '' }) {
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-err` : null].filter(Boolean).join(' ') || undefined
  return (
    <div className={`field ${className}`.trim()}>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })}
      {hint && (
        <span id={`${id}-hint`} className="field-hint">
          {hint}
        </span>
      )}
      {error && (
        <span id={`${id}-err`} className="field-error">
          {error}
        </span>
      )}
    </div>
  )
}

/** List of every validation message, shown at the top of a form after a failed save. */
export function ErrorSummary({ errors, labels = {} }) {
  const entries = Object.entries(errors || {})
  if (!entries.length) return null
  return (
    <div className="alert alert-error ad-errors" role="alert">
      <div>
        <p>
          <strong>Please fix {entries.length === 1 ? 'this' : `these ${entries.length}`} before saving:</strong>
        </p>
        <ul>
          {entries.map(([k, msg]) => (
            <li key={k}>
              {labels[k] ? `${labels[k]}: ` : ''}
              {msg}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
