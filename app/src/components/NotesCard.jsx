import { useEffect, useId, useRef, useState } from 'react'
import { useNotes } from '../hooks/useNotes.js'
import { Check, NotebookPen, Pencil } from './icons.js'
import Linkify from './Linkify.jsx'
import { formatDate } from './utils.js'

const MAX = 5000
const DELAY = 800

/**
 * "My notes" card on the course page (logged-in users only). Typing saves
 * automatically once you pause; view mode shows links as links.
 */
export default function NotesCard({ courseId, courseTitle }) {
  const uid = useId()
  const { getNote, setNote } = useNotes()
  const note = getNote(courseId)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [status, setStatus] = useState('idle') // idle | pending | saved | error
  const [error, setError] = useState(null)
  const timer = useRef(null)
  const pending = useRef(null)
  const areaRef = useRef(null)

  const flush = () => {
    clearTimeout(timer.current)
    timer.current = null
    if (pending.current === null) return
    const text = pending.current
    pending.current = null
    try {
      setNote(courseId, text)
      setStatus('saved')
      setError(null)
    } catch (err) {
      setStatus('error')
      setError(err?.message || 'Could not save your note.')
    }
  }

  // Save whatever is pending when the card unmounts or the course changes.
  const flushRef = useRef(flush)
  useEffect(() => {
    flushRef.current = flush
  })
  useEffect(() => () => flushRef.current(), [courseId])

  const startEditing = () => {
    setDraft(note?.text ?? '')
    setStatus('idle')
    setEditing(true)
    requestAnimationFrame(() => areaRef.current?.focus())
  }

  const onChange = (e) => {
    const value = e.target.value
    setDraft(value)
    setStatus('pending')
    pending.current = value
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, DELAY)
  }

  const onDone = () => {
    flush()
    setEditing(false)
  }

  const statusText =
    status === 'pending' ? 'Saving…' : status === 'saved' ? 'Saved' : status === 'error' ? 'Not saved' : note ? 'Saved' : ''

  return (
    <section className="card notes-card" aria-labelledby={`${uid}-h`}>
      <div className="notes-head">
        <h2 id={`${uid}-h`} className="pg-h3 notes-title">
          <NotebookPen aria-hidden="true" /> My notes
        </h2>
        <span className="notes-private">Private · stored in this browser</span>
      </div>

      {editing ? (
        <>
          <label className="visually-hidden" htmlFor={`${uid}-text`}>
            Notes for {courseTitle}
          </label>
          <textarea
            ref={areaRef}
            id={`${uid}-text`}
            className="textarea notes-textarea"
            value={draft}
            maxLength={MAX}
            onChange={onChange}
            onBlur={flush}
            placeholder="What do you want to remember? Links you paste become clickable when you finish."
            aria-describedby={`${uid}-status ${uid}-count`}
          />
          <div className="notes-foot">
            <span id={`${uid}-status`} className={`notes-status ${status === 'error' ? 'is-error' : ''}`} role="status">
              {status === 'saved' && <Check size={16} aria-hidden="true" />}
              {error || statusText}
            </span>
            <span id={`${uid}-count`} className="field-hint pg-num">
              {draft.length} / {MAX}
            </span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onDone}>
              Done
            </button>
          </div>
        </>
      ) : note ? (
        <>
          <div className="notes-view">
            <Linkify text={note.text} />
          </div>
          <div className="notes-foot">
            <span className="field-hint">Last saved {formatDate(note.updatedAt)}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={startEditing}>
              <Pencil size={16} /> Edit note
            </button>
          </div>
        </>
      ) : (
        <div className="notes-empty">
          <p>Keep notes on this course: what to cover first, questions, useful links.</p>
          <button type="button" className="btn btn-secondary" onClick={startEditing}>
            <Pencil size={16} /> Add a note
          </button>
        </div>
      )}
    </section>
  )
}
