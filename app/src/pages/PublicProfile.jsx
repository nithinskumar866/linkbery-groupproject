import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Link2Off } from 'lucide-react'
import { decodeProfile } from '../lib/publicProfile.js'
import PublicProfileView from '../components/PublicProfileView.jsx'
import { usePageTitle } from '../components/utils.js'
import { Empty, Wrap } from './parts.jsx'

export default function PublicProfile() {
  const [sp] = useSearchParams()
  const raw = sp.get('p')
  const profile = useMemo(() => (raw ? decodeProfile(raw) : null), [raw])
  usePageTitle(profile ? `${profile.name}’s learning profile` : 'Profile link incomplete')

  if (!profile) {
    return (
      <Wrap className="pg-page-body pg-pp-invalid">
        <h1 className="visually-hidden">Learning profile</h1>
        <Empty
          icon={Link2Off}
          title="This profile link is incomplete"
          hint="Part of the link may be missing. Ask the person who shared it to copy their profile link again."
        >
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
            Shared from Linkbery. The details come from the link and are not checked by Linkbery.
          </p>
        </aside>
      </Wrap>
    </div>
  )
}
