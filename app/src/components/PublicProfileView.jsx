import { Link } from 'react-router-dom'
import { getCourseById } from '../lib/courses.js'
import { getPathById } from '../lib/paths.js'
import Avatar from './Avatar.jsx'
import CourseMini from './CourseMini.jsx'
import SkillChip from './SkillChip.jsx'
import { CircleCheck, CirclePlay, GraduationCap, Route, Star } from './icons.js'
import { formatMonth, formatNumber } from './utils.js'

function Stars({ rating }) {
  return (
    <span className="pp-stars" role="img" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={16} fill={n <= rating ? 'currentColor' : 'none'} className={n <= rating ? 'is-on' : ''} aria-hidden="true" />
      ))}
    </span>
  )
}

/**
 * A public learning profile built from a decoded ProfilePayload (CONTRACT.md section 16).
 * Used on /u/:slug and as the live preview on /profile/share. `headingLevel` is the
 * level of the name heading (1 on the public page, 2 inside the preview).
 */
export default function PublicProfileView({ profile, headingLevel = 1, linkCourses = true }) {
  const H = `h${headingLevel}`
  const S = `h${Math.min(6, headingLevel + 1)}`
  const completed = profile.completed.map(getCourseById).filter(Boolean)
  const inProgress = profile.inProgress.map(getCourseById).filter(Boolean)
  const paths = profile.paths.map((p) => ({ ...p, path: getPathById(p.id) })).filter((p) => p.path)
  const reviews = profile.reviews.map((r) => ({ ...r, course: getCourseById(r.courseId) })).filter((r) => r.course)
  const since = formatMonth(profile.memberSince)
  const nothing = !completed.length && !inProgress.length && !paths.length && !profile.skills.length && !reviews.length

  const stats = [
    { label: 'Completed', value: completed.length, icon: CircleCheck },
    { label: 'In progress', value: inProgress.length, icon: CirclePlay },
    { label: 'Learning paths', value: paths.length, icon: Route },
    { label: 'Reviews', value: reviews.length, icon: Star },
  ]

  return (
    <div className="pp">
      <header className="card pp-head">
        <Avatar user={{ name: profile.name }} size={88} className="pp-avatar" />
        <div className="pp-id">
          <H className="pp-name">{profile.name}</H>
          {profile.headline && <p className="pp-headline">{profile.headline}</p>}
          {since && <p className="pp-since">Learning on Linkbery since {since}</p>}
        </div>
        {profile.bio && <p className="pp-bio">{profile.bio}</p>}
        <dl className="pp-stats">
          {stats.map((st) => (
            <div key={st.label}>
              <dt>
                <st.icon size={16} aria-hidden="true" /> {st.label}
              </dt>
              <dd>{formatNumber(st.value)}</dd>
            </div>
          ))}
        </dl>
      </header>

      {nothing && (
        <p className="pp-empty">{profile.name} has not shared any courses or skills yet.</p>
      )}

      {profile.skills.length > 0 && (
        <section className="pp-section" aria-label="Skills">
          <S className="pp-h">Skills</S>
          <p className="pp-desc">From courses {profile.name.split(/\s+/)[0]} has completed.</p>
          <ul className="tag-list">
            {profile.skills.map((s) => (
              <li key={s}>
                <SkillChip variant="match">{s}</SkillChip>
              </li>
            ))}
          </ul>
        </section>
      )}

      {paths.length > 0 && (
        <section className="pp-section" aria-label="Learning paths">
          <S className="pp-h">Learning paths</S>
          <ul className="pp-paths">
            {paths.map(({ id, percent, path }) => {
              const pct = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)))
              return (
                <li key={id} className="card pp-path">
                  <div className="pp-path-row">
                    {linkCourses ? (
                      <Link className="pp-path-title" to={`/paths/${encodeURIComponent(id)}`}>
                        {path.title}
                      </Link>
                    ) : (
                      <span className="pp-path-title">{path.title}</span>
                    )}
                    <span className="pp-path-pct pg-num">{pct}%</span>
                  </div>
                  <span
                    className="pg-meter"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={pct}
                    aria-label={`${path.title} progress`}
                  >
                    <span className="pg-meter-fill" style={{ width: `${pct}%` }} />
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {completed.length > 0 && (
        <section className="pp-section" aria-label="Completed courses">
          <S className="pp-h">
            Completed courses <span className="pg-tab-count">{completed.length}</span>
          </S>
          <ul className="pp-courses">
            {completed.map((c) => (
              <li key={c.id}>
                <CourseMini course={c} className="card pp-course">
                  <span className="badge badge-green">
                    <CircleCheck aria-hidden="true" /> Completed
                  </span>
                </CourseMini>
              </li>
            ))}
          </ul>
        </section>
      )}

      {inProgress.length > 0 && (
        <section className="pp-section" aria-label="In progress">
          <S className="pp-h">
            In progress <span className="pg-tab-count">{inProgress.length}</span>
          </S>
          <ul className="pp-courses">
            {inProgress.map((c) => (
              <li key={c.id}>
                <CourseMini course={c} className="card pp-course">
                  <span className="badge badge-blue">
                    <GraduationCap aria-hidden="true" /> Learning
                  </span>
                </CourseMini>
              </li>
            ))}
          </ul>
        </section>
      )}

      {reviews.length > 0 && (
        <section className="pp-section" aria-label="Reviews">
          <S className="pp-h">Reviews</S>
          <ul className="pp-reviews">
            {reviews.map((r) => (
              <li key={r.courseId} className="card pp-review">
                <Stars rating={r.rating} />
                {r.title && <p className="pp-review-title">{r.title}</p>}
                <p className="pp-review-course">
                  on{' '}
                  {linkCourses ? <Link to={`/courses/${encodeURIComponent(r.course.id)}`}>{r.course.title}</Link> : r.course.title}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
