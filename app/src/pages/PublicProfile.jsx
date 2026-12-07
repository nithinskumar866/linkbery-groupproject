import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { CloudOff, Link2Off } from 'lucide-react'
import { decodeProfile, fetchPublicProfile } from '../lib/publicProfile.js'
import PublicProfileView from '../components/PublicProfileView.jsx'
import { usePageTitle } from '../components/utils.js'
import { Empty, Wrap } from './parts.jsx'

/**
 * /u/:username: the public profile from the server. Old links that carry the
 * profile in "?p=" (round 3) are still decoded locally.
 */
export default function PublicProfile() {
  const { slug } = useParams()
  const [sp] = useSearchParams()
  const raw = sp.get('p')
  const legacy = useMemo(() => (raw ? decodeProfile(raw) : null), [raw])
  // { key, status: "loading" | "ready" | "missing" | "error", profile, error }
  const [remote, setRemote] = useState(null)

  useEffect(() => {
    if (raw || !slug) return undefined
    const controller = new AbortController()
    fetchPublicProfile(slug, { signal: controller.signal }).then(
      (profile) => setRemote({ key: slug, status: profile ? 'ready' : 'missing', profile, error: null }),
      (err) => {
        if (err?.name === 'AbortError') return
        setRemote({ key: slug, status: 'error', profile: null, error: err?.message || 'Could not load this profile.' })
      },
    )
    return () => controller.abort()
  }, [raw, slug])

  const current = remote?.key === slug ? remote : { status: 'loading' }
  const profile = raw ? legacy : current.profile
  const status = raw ? (legacy ? 'ready' : 'invalid') : current.status

  usePageTitle(
    profile ? `${profile.name}’s learning profile` : status === 'loading' ? 'Learning profile' : status === 'invalid' ? 'Profile link incomplete' : 'Profile not found',
  )

  if (status === 'loading') {
    return (
      <Wrap className="pg-page-body pg-pp-invalid">
        <h1 className="visually-hidden">Learning profile</h1>
        <p className="pg-result-count" role="status">
          Loading profile…
        </p>
      </Wrap>
    )
  }

  if (!profile) {
    const copy = {
      invalid: {
        icon: Link2Off,
        title: 'This profile link is incomplete',
        hint: 'Part of the link may be missing. Ask the person who shared it to copy their profile link again.',
      },
      missing: {
        icon: Link2Off,
        title: 'This profile isn’t available',
        hint: 'The link may be mistyped, or the learner has made their profile private.',
      },
      error: { icon: CloudOff, title: 'We couldn’t load this profile', hint: current.error },
    }[status] ?? { icon: Link2Off, title: 'This profile isn’t available', hint: '' }
    return (
      <Wrap className="pg-page-body pg-pp-invalid">
        <h1 className="visually-hidden">Learning profile</h1>
        <Empty icon={copy.icon} title={copy.title} hint={copy.hint}>
          <Link className="btn btn-primary" to="/courses">
            Find courses on Linkbery
          </Link>
        </Empty>
      </Wrap>
    )
  }

  return (
    <div className="pg-pp">
      <section className="pg-band pg-pp-band">
        <Wrap>
          <p className="pg-eyebrow pg-pp-eyebrow">Learning profile</p>
        </Wrap>
      </section>
      <Wrap className="pg-pp-body">
        <div className="pg-pp-main">
          <PublicProfileView profile={profile} />
        </div>
        <aside className="pg-pp-side" aria-label="About Linkbery">
          <div className="card pg-pp-cta">
            <h2 className="pg-pp-cta-title">Learn what {profile.name.split(/\s+/)[0]} is learning</h2>
            <p>
              Linkbery lists courses from Coursera, Udemy, edX, YouTube and more, so you can compare them and pick the
              right one.
            </p>
            <Link className="btn btn-primary pg-btn-block" to="/courses">
              Find courses on Linkbery
            </Link>
            <Link className="btn btn-secondary pg-btn-block" to="/paths">
              Browse learning paths
            </Link>
          </div>
          <p className="pg-pp-note">
            {raw
              ? 'Shared from Linkbery. The details come from the link and are not checked by Linkbery.'
              : 'Shared from Linkbery. Progress is reported by the learner.'}
          </p>
        </aside>
      </Wrap>
    </div>
  )
}
