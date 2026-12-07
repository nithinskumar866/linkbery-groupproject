import { Info } from './icons.js'

/** Note on the auth and profile pages: where the account is kept. (Name kept from earlier rounds.) */
export default function DemoNotice({ className = '' }) {
  return (
    <div className={`demo-notice ${className}`.trim()} role="note">
      <Info aria-hidden="true" />
      <p>
        <strong>Your account is stored on Linkbery’s server.</strong> Saved courses, progress, notes and plans follow you
        to any device you log in on. Passwords are stored hashed, never as plain text.
      </p>
    </div>
  )
}
