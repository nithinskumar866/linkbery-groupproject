import { useId } from 'react'
import { Star } from './icons.js'

const WORDS = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent']

/**
 * Star rating as a real radio group (arrow keys move between stars).
 * The radios are visually hidden; the stars are their labels.
 */
export default function StarRatingInput({ value, onChange, label = 'Your rating', error, required = true }) {
  const uid = useId()
  const errId = error ? `${uid}-err` : undefined
  return (
    <fieldset className="star-input" aria-describedby={errId} aria-required={required}>
      <legend className="field-label">{label}</legend>
      <div className="star-input-row">
        {[1, 2, 3, 4, 5].map((n) => {
          const on = value >= n
          return (
            <span key={n} className="star-input-item">
              <input
                id={`${uid}-${n}`}
                className="visually-hidden star-input-radio"
                type="radio"
                name={`${uid}-rating`}
                value={n}
                checked={value === n}
                onChange={() => onChange(n)}
              />
              <label htmlFor={`${uid}-${n}`} className={`star-input-star ${on ? 'is-on' : ''}`}>
                <Star size={26} fill={on ? 'currentColor' : 'none'} aria-hidden="true" />
                <span className="visually-hidden">
                  {n} {n === 1 ? 'star' : 'stars'}, {WORDS[n]}
                </span>
              </label>
            </span>
          )
        })}
        <span className="star-input-word" aria-hidden="true">
          {value ? WORDS[value] : 'Choose a rating'}
        </span>
      </div>
      {error && (
        <span id={errId} className="field-error">
          {error}
        </span>
      )}
    </fieldset>
  )
}
