import { useId, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { CircleCheck, CircleHelp, CircleAlert, FileSearch, Info, LoaderCircle, ShieldCheck } from 'lucide-react'
import { getAllSkills } from '../lib/courses.js'
import { getUserSkills } from '../lib/skillGap.js'
import { useAuth } from '../hooks/useAuth.js'
import { useCompare } from '../hooks/useCompare.js'
import { useProgress } from '../hooks/useProgress.js'
import { useSaved } from '../hooks/useSaved.js'
import { useSkillGap } from '../hooks/useSkillGap.js'
import ChipInput from '../components/ChipInput.jsx'
import CourseList from '../components/CourseList.jsx'
import PageBand from '../components/PageBand.jsx'
import SkillChip from '../components/SkillChip.jsx'
import { showToast } from '../components/toast.js'
import { formatNumber, usePageTitle } from '../components/utils.js'
import { Empty, Note, Wrap } from './parts.jsx'
import { ICON } from './iconProps.js'

const MIN = 30
const MAX = 6000

const EXAMPLE = `Junior Data Analyst

We are looking for a junior data analyst to join our growing analytics team. You will clean and analyse sales data, build dashboards for managers and present your findings clearly.

Requirements:
- Strong SQL skills and experience with relational databases
- Python (pandas) or R for data analysis
- Advanced Microsoft Excel, including pivot tables
- Experience with Tableau or Power BI for data visualization
- Good communication with non-technical stakeholders

Nice to have:
- Basic statistics and A/B testing
- Familiarity with cloud data warehouses such as BigQuery`

function SkillGroup({ id, icon: IconCmp, tone, title, desc, children, count }) {
  return (
    <section className={`card pg-gap-group pg-gap-${tone}`} aria-labelledby={id}>
      <div className="pg-gap-group-head">
        <span className="pg-gap-group-icon" aria-hidden="true">
          <IconCmp {...ICON} />
        </span>
        <h3 id={id} className="pg-gap-group-title">
          {title}
        </h3>
        <span className="pg-tab-count">{count}</span>
      </div>
      {desc && <p className="pg-gap-group-desc">{desc}</p>}
      {children}
    </section>
  )
}

function Results({ result, uid }) {
  const { user } = useAuth()
  const { compareIds, addToCompare, max } = useCompare()
  const { isSaved, toggleSaved } = useSaved()
  const navigate = useNavigate()
  const location = useLocation()
  const [savingAll, setSavingAll] = useState(false)

  const importance = useMemo(() => {
    const map = new Map()
    for (const s of result.skills || []) {
      if (s.matched && !map.has(s.matched)) map.set(s.matched, s.importance)
    }
    return map
  }, [result])
  const required = result.missing.filter((s) => importance.get(s) !== 'nice')
  const nice = result.missing.filter((s) => importance.get(s) === 'nice')
  const coverMap = new Map(result.courses.map((c) => [c.course.id, c.covers]))
  const courses = result.courses.map((c) => c.course)
  const total = (result.skills || []).length

  const addTopToCompare = () => {
    const room = max - compareIds.length
    const toAdd = courses.filter((c) => !compareIds.includes(c.id)).slice(0, Math.max(0, room))
    if (!toAdd.length) {
      showToast(room <= 0 ? `Compare already has ${max} courses. Remove one first.` : 'These courses are already in compare.', {
        type: 'info',
      })
      return
    }
    try {
      toAdd.forEach((c) => addToCompare(c.id))
      showToast(`Added ${toAdd.length} ${toAdd.length === 1 ? 'course' : 'courses'} to compare.`, { type: 'success' })
    } catch (err) {
      showToast(err?.message || 'Could not add to compare.', { type: 'error' })
    }
  }

  const saveAll = async () => {
    if (!user) {
      navigate('/login', { state: { from: location, message: 'Log in to save these courses to your profile.' } })
      return
    }
    if (savingAll) return
    const unsaved = courses.filter((c) => !isSaved(c.id))
    if (!unsaved.length) {
      showToast('All of these are already saved.', { type: 'success' })
      return
    }
    setSavingAll(true)
    const results = await Promise.allSettled(unsaved.map((c) => toggleSaved(c.id)))
    setSavingAll(false)
    const ok = results.filter((r) => r.status === 'fulfilled').length
    const failed = results.find((r) => r.status === 'rejected')
    if (ok) showToast(`Saved ${ok} ${ok === 1 ? 'course' : 'courses'} to your profile.`, { type: 'success' })
    if (failed) showToast(failed.reason?.message || 'Could not save some of these courses.', { type: 'error' })
  }

  return (
    <section className="pg-gap-results" aria-labelledby={`${uid}-res-h`}>
      <div className="card pg-gap-summary">
        <div className="pg-gap-summary-head">
          <div className="pg-gap-summary-text">
            <p className="pg-eyebrow">Results</p>
            <h2 id={`${uid}-res-h`} className="pg-h3">
              {result.role ? result.role.charAt(0).toUpperCase() + result.role.slice(1) : 'Job description'}
            </h2>
          </div>
          {result.source === 'ai' ? (
            <span className="badge badge-blue">AI skill matching</span>
          ) : (
            <span className="badge badge-amber">Basic skill matching</span>
          )}
        </div>
        {result.notice && (
          <Note type="warn" role="status">
            {result.notice}
          </Note>
        )}
        <dl className="pg-gap-stats">
          <div>
            <dt>Skills found</dt>
            <dd>{formatNumber(total)}</dd>
          </div>
          <div>
            <dt>You have</dt>
            <dd>{formatNumber(result.have.length)}</dd>
          </div>
          <div>
            <dt>To learn</dt>
            <dd>{formatNumber(result.missing.length)}</dd>
          </div>
          <div>
            <dt>Not covered</dt>
            <dd>{formatNumber(result.unmatched.length)}</dd>
          </div>
        </dl>
      </div>

      <div className="pg-gap-groups">
        <SkillGroup
          id={`${uid}-have`}
          icon={CircleCheck}
          tone="have"
          title="Skills you have"
          count={result.have.length}
          desc={result.have.length ? null : 'None of the skills you listed came up in this job description.'}
        >
          {result.have.length > 0 && (
            <ul className="tag-list">
              {result.have.map((s) => (
                <li key={s}>
                  <SkillChip variant="match">{s}</SkillChip>
                </li>
              ))}
            </ul>
          )}
        </SkillGroup>

        <SkillGroup
          id={`${uid}-missing`}
          icon={CircleAlert}
          tone="missing"
          title="Skills to learn"
          count={result.missing.length}
          desc={result.missing.length ? 'Linkbery has courses for these. Select one to see them.' : 'Nothing to learn here: you already have every skill we could match.'}
        >
          {required.length > 0 && (
            <>
              <p className="pg-gap-sub">Required</p>
              <ul className="tag-list">
                {required.map((s) => (
                  <li key={s}>
                    <SkillChip to={`/courses?skill=${encodeURIComponent(s)}`} title={`Courses teaching ${s}`}>
                      {s}
                    </SkillChip>
                  </li>
                ))}
              </ul>
            </>
          )}
          {nice.length > 0 && (
            <>
              <p className="pg-gap-sub">Nice to have</p>
              <ul className="tag-list">
                {nice.map((s) => (
                  <li key={s}>
                    <SkillChip to={`/courses?skill=${encodeURIComponent(s)}`} title={`Courses teaching ${s}`}>
                      {s}
                    </SkillChip>
                  </li>
                ))}
              </ul>
            </>
          )}
        </SkillGroup>

        <SkillGroup
          id={`${uid}-unmatched`}
          icon={CircleHelp}
          tone="none"
          title="Not covered"
          count={result.unmatched.length}
          desc={
            result.unmatched.length
              ? 'The job asks for these, but no course on Linkbery teaches them yet.'
              : 'Every skill in the job description matches a course topic on Linkbery.'
          }
        >
          {result.unmatched.length > 0 && (
            <ul className="tag-list">
              {result.unmatched.map((s) => (
                <li key={s}>
                  <SkillChip>{s}</SkillChip>
                </li>
              ))}
            </ul>
          )}
        </SkillGroup>
      </div>

      <section aria-labelledby={`${uid}-courses-h`} className="pg-gap-courses">
        <div className="pg-section-head">
          <div className="pg-section-head-text">
            <h2 id={`${uid}-courses-h`} className="pg-h3">
              Courses that close the gap
            </h2>
            <p className="pg-section-desc">
              {courses.length
                ? 'Picked so that together they cover as many missing skills as possible, required skills first.'
                : 'There is nothing to recommend for this job description.'}
            </p>
          </div>
          {courses.length > 0 && (
            <div className="pg-gap-actions">
              <button type="button" className="btn btn-secondary" onClick={addTopToCompare}>
                Add top {Math.min(max, courses.length)} to compare
              </button>
              <button type="button" className="btn btn-secondary" onClick={saveAll} disabled={savingAll}>
                {savingAll ? 'Saving…' : `Save all ${courses.length}`}
              </button>
            </div>
          )}
        </div>
        {courses.length > 0 && (
          <CourseList
            courses={courses}
            variant="list"
            label="Recommended courses"
            extra={(course) => {
              const covers = coverMap.get(course.id) || []
              if (!covers.length) return null
              return (
                <p className="pg-gap-covers">
                  <strong>Covers:</strong> {covers.join(', ')}
                </p>
              )
            }}
          />
        )}
      </section>
    </section>
  )
}

export default function SkillGap() {
  usePageTitle('Skill gap finder')
  const uid = useId()
  const { user } = useAuth()
  const { progress } = useProgress()
  const { analyze, result, loading, error, reset } = useSkillGap()
  const [text, setText] = useState('')
  const [have, setHave] = useState([])
  const [formError, setFormError] = useState(null)
  const textRef = useRef(null)
  const resultsRef = useRef(null)

  const allSkills = useMemo(() => getAllSkills().map((s) => s.name), [])
  const mine = useMemo(() => (user ? getUserSkills(progress) : []), [user, progress])
  const suggested = mine.filter((s) => !have.some((h) => h.toLowerCase() === s.toLowerCase()))
  const length = text.trim().length

  const onSubmit = async (e) => {
    e.preventDefault()
    setFormError(null)
    if (length < MIN) {
      setFormError('Paste at least a few sentences of the job description.')
      textRef.current?.focus()
      return
    }
    const r = await analyze(text, { haveSkills: have })
    if (r) requestAnimationFrame(() => resultsRef.current?.focus())
  }

  const onClear = () => {
    setText('')
    setFormError(null)
    reset()
    textRef.current?.focus()
  }

  const shownError = formError || error?.message
  const errId = shownError ? `${uid}-err` : undefined

  return (
    <div className="pg-gap">
      <PageBand
        crumbs={[{ label: 'Home', to: '/' }, { label: 'Skill gap finder' }]}
        title="Skill gap finder"
        desc="Paste a job description. We pick out the skills it asks for, compare them with what you already know and suggest courses for the rest."
      />

      <Wrap className="pg-page-body">
        <div className="pg-gap-top">
          <form className="card pg-form-card pg-gap-form" onSubmit={onSubmit} noValidate aria-labelledby={`${uid}-form-h`}>
            <h2 id={`${uid}-form-h`} className="pg-h3">
              The job you want
            </h2>
            <div className="field">
              <div className="pg-gap-label-row">
                <label className="field-label" htmlFor={`${uid}-text`}>
                  Job description
                </label>
                <button type="button" className="btn btn-link btn-sm" onClick={() => setText(EXAMPLE)}>
                  Use an example
                </button>
              </div>
              <textarea
                ref={textRef}
                id={`${uid}-text`}
                className="textarea pg-gap-textarea"
                value={text}
                maxLength={MAX}
                onChange={(e) => setText(e.target.value)}
                placeholder="Paste the full job ad: responsibilities, requirements and nice-to-haves."
                aria-invalid={shownError ? true : undefined}
                aria-describedby={[`${uid}-count`, errId].filter(Boolean).join(' ')}
              />
              <div className="pg-gap-count-row">
                <span className="field-hint" id={`${uid}-count`}>
                  {length < MIN ? `At least ${MIN} characters. ` : ''}
                  <span className="pg-num">
                    {formatNumber(text.length)} / {formatNumber(MAX)}
                  </span>{' '}
                  characters
                </span>
              </div>
              {shownError && (
                <span id={errId} className="field-error" role="alert">
                  {shownError}
                </span>
              )}
            </div>

            <ChipInput
              label="Skills I already have (optional)"
              hint="Type a skill and press Enter. These are marked as covered."
              values={have}
              onChange={setHave}
              suggestions={allSkills}
              placeholder="e.g. SQL"
            />
            {suggested.length > 0 && (
              <div className="pg-gap-suggest">
                <span className="pg-gap-suggest-label" id={`${uid}-sugg`}>
                  From your completed courses:
                </span>
                <ul className="tag-list" aria-labelledby={`${uid}-sugg`}>
                  {suggested.slice(0, 12).map((s) => (
                    <li key={s}>
                      <SkillChip onClick={() => setHave((h) => [...h, s])} title={`Add ${s}`}>
                        + {s}
                      </SkillChip>
                    </li>
                  ))}
                </ul>
                <button type="button" className="btn btn-link btn-sm" onClick={() => setHave((h) => [...h, ...suggested])}>
                  Add all {suggested.length}
                </button>
              </div>
            )}

            <div className="pg-form-actions">
              <button type="submit" className="btn btn-primary pg-btn-lg" disabled={loading} aria-describedby={`${uid}-privacy`}>
                {loading ? (
                  <>
                    <LoaderCircle {...ICON} className="pg-spin" /> Reading the job description…
                  </>
                ) : (
                  'Find my skill gap'
                )}
              </button>
              {(text || result) && !loading && (
                <button type="button" className="btn btn-secondary pg-btn-lg" onClick={onClear}>
                  Start over
                </button>
              )}
            </div>
            <p className="pg-gap-privacy" id={`${uid}-privacy`}>
              <ShieldCheck {...ICON} size={16} />
              <span>
                The job description is sent to Linkbery’s AI service to pick out the skills. Don’t paste personal
                details.
              </span>
            </p>
          </form>

          <aside className="card pg-gap-how" aria-labelledby={`${uid}-how-h`}>
            <h2 id={`${uid}-how-h`} className="pg-h3">
              How it works
            </h2>
            <ol className="pg-gap-steps">
              <li>
                <strong>Read the job.</strong> AI skill matching lists the skills the ad asks for and which are required.
              </li>
              <li>
                <strong>Match to courses.</strong> Each skill is matched to the skills taught by courses on Linkbery.
              </li>
              <li>
                <strong>Close the gap.</strong> You get a short list of courses that together cover what you are missing.
              </li>
            </ol>
            <p className="pg-dim pg-gap-how-note">
              <Info {...ICON} size={16} /> If the AI service is busy or you are offline, a basic keyword match is used
              instead and the results say so.
            </p>
            {!user && (
              <p className="pg-gap-how-note">
                <Link to="/login" state={{ from: '/skill-gap' }}>
                  Log in
                </Link>{' '}
                to fill in skills from courses you have completed.
              </p>
            )}
          </aside>
        </div>

        <div ref={resultsRef} tabIndex={-1} className="pg-gap-results-wrap" aria-live="polite" aria-busy={loading}>
          {loading && (
            <div className="pg-gap-loading" role="status">
              <p className="pg-gap-loading-text">
                <LoaderCircle {...ICON} className="pg-spin" /> Reading the job description…
              </p>
              <p className="pg-gap-loading-hint">This can take up to half a minute when the AI service is busy.</p>
              <button type="button" className="btn btn-secondary btn-sm" onClick={reset}>
                Cancel
              </button>
            </div>
          )}
          {!loading && result && <Results result={result} uid={uid} />}
          {!loading && !result && (
            <Empty
              icon={FileSearch}
              title="Your results will show here"
              hint="Paste a job description above, add any skills you already have, then select Find my skill gap."
            />
          )}
        </div>
      </Wrap>
    </div>
  )
}
