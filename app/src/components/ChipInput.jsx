import { useId, useState } from 'react'
import { Plus } from './icons.js'
import SkillChip from './SkillChip.jsx'

/**
 * Text field that turns entries into removable chips (skills).
 * Enter or comma adds; Backspace on an empty field removes the last chip.
 * `suggestions` feed a native <datalist>. Duplicates are ignored (case-insensitive).
 */
export default function ChipInput({
  id,
  label,
  hint,
  error,
  values,
  onChange,
  suggestions = [],
  placeholder = 'Type and press Enter',
  max = 40,
  maxLength = 60,
}) {
  const uid = useId()
  const inputId = id || `${uid}-input`
  const [text, setText] = useState('')
  const listId = suggestions.length ? `${uid}-list` : undefined
  const hintId = hint ? `${uid}-hint` : undefined
  const errId = error ? `${uid}-err` : undefined

  const add = (raw) => {
    const parts = String(raw)
      .split(',')
      .map((s) => s.trim().slice(0, maxLength))
      .filter(Boolean)
    if (!parts.length) return
    const next = [...values]
    for (const p of parts) {
      if (next.length >= max) break
      if (!next.some((v) => v.toLowerCase() === p.toLowerCase())) next.push(p)
    }
    onChange(next)
    setText('')
  }

  const onKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      add(text)
    } else if (e.key === 'Backspace' && !text && values.length) {
      onChange(values.slice(0, -1))
    }
  }

  return (
    <div className="field chip-input">
      <label className="field-label" htmlFor={inputId}>
        {label}
      </label>
      {hint && (
        <span id={hintId} className="field-hint">
          {hint}
        </span>
      )}
      {values.length > 0 && (
        <ul className="tag-list chip-input-list" aria-label={`${label}: ${values.length} added`}>
          {values.map((v) => (
            <li key={v}>
              <SkillChip onRemove={() => onChange(values.filter((x) => x !== v))} title={`Remove ${v}`}>
                {v}
              </SkillChip>
            </li>
          ))}
        </ul>
      )}
      <div className="chip-input-row">
        <input
          id={inputId}
          className="input"
          type="text"
          value={text}
          list={listId}
          placeholder={placeholder}
          maxLength={maxLength}
          autoComplete="off"
          onChange={(e) => {
            const v = e.target.value
            // Picking a datalist option or pasting "a, b" adds right away.
            if (v.includes(',')) add(v)
            else setText(v)
          }}
          onKeyDown={onKeyDown}
          aria-invalid={error ? true : undefined}
          aria-describedby={[hintId, errId].filter(Boolean).join(' ') || undefined}
        />
        <button type="button" className="btn btn-secondary" onClick={() => add(text)} disabled={!text.trim() || values.length >= max}>
          <Plus /> Add
        </button>
      </div>
      {listId && (
        <datalist id={listId}>
          {suggestions
            .filter((s) => !values.some((v) => v.toLowerCase() === s.toLowerCase()))
            .slice(0, 200)
            .map((s) => (
              <option key={s} value={s} />
            ))}
        </datalist>
      )}
      {error && (
        <span id={errId} className="field-error">
          {error}
        </span>
      )}
    </div>
  )
}
