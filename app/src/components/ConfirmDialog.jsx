import { useId, useRef } from 'react'
import { useDialog } from './useDialog.js'

/**
 * Small modal confirmation (role="alertdialog"). Focus starts on Cancel so a
 * stray Enter never confirms a destructive action.
 */
export default function ConfirmDialog({ open, title, children, confirmLabel = 'Confirm', danger = false, onConfirm, onCancel }) {
  const ref = useRef(null)
  const cancelRef = useRef(null)
  const uid = useId()
  useDialog(ref, open, onCancel, { initialFocus: cancelRef })
  if (!open) return null

  return (
    <div className="dialog-root">
      <div className="dialog-overlay" onClick={onCancel} aria-hidden="true" />
      <div
        ref={ref}
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${uid}-title`}
        aria-describedby={`${uid}-desc`}
      >
        <h2 id={`${uid}-title`} className="dialog-title">
          {title}
        </h2>
        <div id={`${uid}-desc`} className="dialog-body">
          {children}
        </div>
        <div className="dialog-actions">
          <button ref={cancelRef} type="button" className="btn btn-secondary" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className={`btn ${danger ? 'btn-danger-solid' : 'btn-primary'}`} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
