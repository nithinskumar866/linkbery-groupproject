import { useEffect, useId, useRef, useState } from 'react'
import { Copy, ExternalLink, Link2 } from 'lucide-react'
import { USERNAME_MAX, suggestUsername, usernameIssue } from '../lib/publicProfile.js'
import { usePublicProfile } from '../hooks/usePublicProfile.js'
import PageBand from '../components/PageBand.jsx'
import PublicProfileView from '../components/PublicProfileView.jsx'
import { absoluteUrl, copyText } from '../components/download.js'
import { showToast } from '../components/toast.js'
import { usePageTitle } from '../components/utils.js'
import { Note, Wrap } from './parts.jsx'
import { ICON } from './iconProps.js'

const HEADLINE_MAX = 80
const BIO_MAX = 300
const SHOW = [
  ['completed', 'Completed courses'],
  ['inProgress', 'Courses in progress'],
  ['paths', 'Learning path progress'],
  ['skills', 'Skills from completed courses'],
  ['reviews', 'My reviews'],
]

export default function ShareProfile() {
  usePageTitle('Share your profile')
  const uid = useId()
  const { settings, saveSettings, profileUrl, preview } = usePublicProfile()
  // Text fields are edited locally and saved shortly after you stop typing.
  const [headline, setHeadline] = useState(settings.headline)
  const [bio, setBio] = useState(settings.bio)
  const [username, setUsername] = useState(settings.username ?? suggestUsername())
  const [usernameError, setUsernameError] = useState(null)
  const [busy, setBusy] = useState(false)

  const fullUrl = profileUrl ? absoluteUrl(profileUrl) : ''
  const cleanUsername = username.trim().toLowerCase()
  const usernameChanged = cleanUsername !== (settings.username ?? '')

  const save = (partial) =>
    saveSettings(partial).catch((err) => {
      showToast(err?.message || 'Could not save your settings.', { type: 'error' })
    })

  // Debounced text saves, flushed when leaving the page.
  const textTimer = useRef(null)
  const pendingText = useRef(null)
  const flushText = () => {
    clearTimeout(textTimer.current)
    textTimer.current = null
    const partial = pendingText.current
    pendingText.current = null
    if (partial) save(partial)
  }
  const flushRef = useRef(flushText)
  useEffect(() => {
    flushRef.current = flushText
  })
  useEffect(() => () => flushRef.current(), [])
  const saveText = (partial) => {
    pendingText.current = { ...pendingText.current, ...partial }
    clearTimeout(textTimer.current)
    textTimer.current = setTimeout(flushText, 600)
  }

  // Username and the public switch go to the server together; a taken username is reported inline.
  const savePublic = async (partial) => {
    if (busy) return
    const issue = partial.username !== undefined ? usernameIssue(partial.username) : null
    if (issue) {
      setUsernameError(issue)
      return
    }
    setBusy(true)
    setUsernameError(null)
    try {
      await saveSettings(partial)
      if (partial.enabled === true) showToast('Your profile is public. Copy the link to share it.', { type: 'success' })
      else if (partial.enabled === false) showToast('Your profile is private again.', { type: 'info' })
      else showToast('Username saved.', { type: 'success' })
    } catch (err) {
      if (err?.status === 409 || err?.fields?.username) setUsernameError(err.fields?.username || err.message)
      else showToast(err?.message || 'Could not save your settings.', { type: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const onTogglePublic = (enabled) =>
    savePublic(enabled && (usernameChanged || !settings.username) ? { username: cleanUsername, enabled } : { enabled })

  const onCopy = async () => {
    const ok = await copyText(fullUrl)
    showToast(ok ? 'Profile link copied.' : 'Could not copy. Select the link and copy it yourself.', { type: ok ? 'success' : 'error' })
  }

  return (
    <div className="pg-share">
      <PageBand
        crumbs={[{ label: 'Home', to: '/' }, { label: 'Profile', to: '/profile' }, { label: 'Share profile' }]}
        title="Share your learning profile"
        desc="Choose what to show, then share the link with a recruiter, a teacher or a friend."
      />

      <Wrap className="pg-page-body">
        <div className="pg-share-grid">
          <div className="pg-share-settings">
            <section className="card pg-form-card" aria-labelledby={`${uid}-link-h`}>
              <h2 id={`${uid}-link-h`} className="pg-h3">
                Your link
              </h2>
              <form
                className="field"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (usernameChanged) savePublic({ username: cleanUsername })
                }}
              >
                <label className="field-label" htmlFor={`${uid}-user`}>
                  Username
                </label>
                <div className="pg-share-user">
                  <input
                    id={`${uid}-user`}
                    className="input"
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={USERNAME_MAX}
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value)
                      setUsernameError(null)
                    }}
                    aria-invalid={usernameError ? true : undefined}
                    aria-describedby={`${uid}-user-hint${usernameError ? ` ${uid}-user-err` : ''}`}
                  />
                  <button type="submit" className="btn btn-secondary" disabled={busy || !usernameChanged}>
                    Save
                  </button>
                </div>
                <span className="field-hint" id={`${uid}-user-hint`}>
                  Your link is /u/{cleanUsername || 'username'}. 3 to 30 lowercase letters, numbers or hyphens.
                </span>
                {usernameError && (
                  <span className="field-error" id={`${uid}-user-err`}>
                    {usernameError}
                  </span>
                )}
              </form>
              <label className="check-row pg-check">
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={settings.enabled}
                  disabled={busy}
                  onChange={(e) => onTogglePublic(e.target.checked)}
                />
                <span>Make my profile public</span>
              </label>
              <div className="field">
                <label className="field-label" htmlFor={`${uid}-url`}>
                  Public profile link
                </label>
                <input
                  id={`${uid}-url`}
                  className="input pg-share-url"
                  type="text"
                  readOnly
                  value={fullUrl}
                  placeholder="Turn on “Make my profile public” to get your link"
                  onFocus={(e) => e.target.select()}
                />
              </div>
              <div className="pg-form-actions">
                <button type="button" className="btn btn-primary" onClick={onCopy} disabled={!fullUrl}>
                  <Copy {...ICON} /> Copy link
                </button>
                <a
                  className="btn btn-secondary"
                  href={fullUrl || undefined}
                  aria-disabled={fullUrl ? undefined : true}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink {...ICON} /> Open link<span className="visually-hidden"> (opens in a new tab)</span>
                </a>
              </div>
              <Note type="info">
                While your profile is public, anyone with the link can see what you choose below. It stays up to date as
                you learn, and you can make it private again at any time.
              </Note>
            </section>

            <form className="card pg-form-card" onSubmit={(e) => e.preventDefault()} aria-labelledby={`${uid}-set-h`}>
              <h2 id={`${uid}-set-h`} className="pg-h3">
                What to show
              </h2>
              <p className="field-hint pg-share-autosave">Changes save automatically.</p>
              <div className="field">
                <label className="field-label" htmlFor={`${uid}-headline`}>
                  Headline
                </label>
                <input
                  id={`${uid}-headline`}
                  className="input"
                  type="text"
                  maxLength={HEADLINE_MAX}
                  value={headline}
                  placeholder="e.g. Aspiring data analyst"
                  onChange={(e) => {
                    setHeadline(e.target.value)
                    saveText({ headline: e.target.value })
                  }}
                  onBlur={flushText}
                  aria-describedby={`${uid}-headline-count`}
                />
                <span className="field-hint pg-num" id={`${uid}-headline-count`}>
                  {headline.length} / {HEADLINE_MAX} characters
                </span>
              </div>
              <div className="field">
                <label className="field-label" htmlFor={`${uid}-bio`}>
                  About you
                </label>
                <textarea
                  id={`${uid}-bio`}
                  className="textarea"
                  rows={4}
                  maxLength={BIO_MAX}
                  value={bio}
                  placeholder="A sentence or two about what you are learning and why."
                  onChange={(e) => {
                    setBio(e.target.value)
                    saveText({ bio: e.target.value })
                  }}
                  onBlur={flushText}
                  aria-describedby={`${uid}-bio-count`}
                />
                <span className="field-hint pg-num" id={`${uid}-bio-count`}>
                  {bio.length} / {BIO_MAX} characters
                </span>
              </div>
              <fieldset className="pg-share-show">
                <legend className="field-label">Show on my profile</legend>
                {SHOW.map(([key, label]) => (
                  <label key={key} className="check-row pg-check">
                    <input
                      type="checkbox"
                      className="checkbox"
                      checked={settings.show[key] !== false}
                      onChange={(e) => save({ show: { ...settings.show, [key]: e.target.checked } })}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </fieldset>
              <p className="field-hint">Your email and photo are never included; the profile shows your initials.</p>
            </form>
          </div>

          <section className="pg-share-preview" aria-labelledby={`${uid}-prev-h`}>
            <div className="pg-share-preview-head">
              <h2 id={`${uid}-prev-h`} className="pg-h3">
                Preview
              </h2>
              <span className="pg-dim pg-share-preview-note">
                <Link2 {...ICON} size={16} /> {settings.enabled ? 'What people see at your link' : 'What people will see once it is public'}
              </span>
            </div>
            <div className="pg-share-frame">
              {preview ? (
                <PublicProfileView profile={preview} headingLevel={3} />
              ) : (
                <p className="pg-dim">The preview is not available right now.</p>
              )}
            </div>
          </section>
        </div>
      </Wrap>
    </div>
  )
}
