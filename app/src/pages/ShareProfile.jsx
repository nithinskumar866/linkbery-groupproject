import { useId, useMemo, useState } from 'react'
import { Copy, ExternalLink, Link2 } from 'lucide-react'
import { decodeProfile } from '../lib/publicProfile.js'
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
  const { settings, saveSettings, profileUrl } = usePublicProfile()
  // Text fields are edited locally and saved as you type (the lib caps the lengths).
  const [headline, setHeadline] = useState(settings.headline)
  const [bio, setBio] = useState(settings.bio)

  const fullUrl = profileUrl ? absoluteUrl(profileUrl) : ''
  const preview = useMemo(() => {
    if (!profileUrl) return null
    const p = new URL(profileUrl, 'https://linkbery.local').searchParams.get('p')
    return p ? decodeProfile(p) : null
  }, [profileUrl])

  const save = (partial) => {
    try {
      saveSettings(partial)
    } catch (err) {
      showToast(err?.message || 'Could not save your settings.', { type: 'error' })
    }
  }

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
                  onFocus={(e) => e.target.select()}
                />
              </div>
              <div className="pg-form-actions">
                <button type="button" className="btn btn-primary" onClick={onCopy} disabled={!fullUrl}>
                  <Copy {...ICON} /> Copy link
                </button>
                <a className="btn btn-secondary" href={fullUrl || undefined} target="_blank" rel="noopener noreferrer">
                  <ExternalLink {...ICON} /> Open link<span className="visually-hidden"> (opens in a new tab)</span>
                </a>
              </div>
              <Note type="info">
                The link itself carries your profile, because Linkbery has no server. Anyone with it can see what you show
                here. After you finish more courses, copy the link again to share the update.
              </Note>
            </section>

            <form className="card pg-form-card" onSubmit={(e) => e.preventDefault()} aria-labelledby={`${uid}-set-h`}>
              <h2 id={`${uid}-set-h`} className="pg-h3">
                What to show
              </h2>
              <p className="field-hint pg-share-autosave">Changes save automatically and update the link.</p>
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
                    save({ headline: e.target.value })
                  }}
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
                    save({ bio: e.target.value })
                  }}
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
                <Link2 {...ICON} size={16} /> What people see at your link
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
