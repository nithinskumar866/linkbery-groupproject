import { useId, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowDown, ArrowLeft, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { getCategories } from '../lib/courses.js'
import { validatePath } from '../lib/admin.js'
import { useAdmin } from '../hooks/useAdmin.js'
import PageBand from '../components/PageBand.jsx'
import { showToast } from '../components/toast.js'
import { usePageTitle } from '../components/utils.js'
import NotFound from './NotFound.jsx'
import { Wrap } from './parts.jsx'
import { AdminNotices, ErrorSummary, Field } from './AdminParts.jsx'
import { ICON } from './iconProps.js'

const LEVELS = ['Beginner', 'Intermediate', 'Advanced']
const MIN_STEPS = 4
const MAX_STEPS = 6
const LABELS = {
  id: 'ID',
  title: 'Title',
  description: 'Description',
  goal: 'Goal',
  level: 'Level',
  categories: 'Categories',
  icon: 'Icon',
  steps: 'Steps',
}

const emptyStep = () => ({ courseId: '', title: '', note: '', optional: false })

const toForm = (p) => ({
  id: p?.id ?? '',
  title: p?.title ?? '',
  description: p?.description ?? '',
  goal: p?.goal ?? '',
  level: p?.level ?? '',
  categories: p?.categories ?? [],
  icon: p?.icon ?? 'fa-route',
  steps: p?.steps?.length ? p.steps.map((s) => ({ ...emptyStep(), ...s })) : Array.from({ length: MIN_STEPS }, emptyStep),
})

const toPath = (f) => ({
  id: f.id.trim(),
  title: f.title.trim(),
  description: f.description.trim(),
  goal: f.goal.trim(),
  level: f.level,
  categories: f.categories,
  icon: f.icon.trim(),
  steps: f.steps.map((s) => ({ courseId: s.courseId, title: s.title.trim(), note: s.note.trim(), optional: Boolean(s.optional) })),
})

export default function AdminPathForm() {
  const { id } = useParams()
  const isNew = !id
  const { paths } = useAdmin()
  const entry = isNew ? null : paths.find((p) => p.path.id === id)
  usePageTitle(isNew ? 'Add learning path' : entry ? `Edit ${entry.path.title}` : 'Path not found')
  if (!isNew && !entry) {
    return <NotFound title="Learning path not found" message="There is no learning path with this id, so there is nothing to edit." />
  }
  return <PathForm key={id || 'new'} initial={entry?.path} isNew={isNew} />
}

function PathForm({ initial, isNew }) {
  const uid = useId()
  const navigate = useNavigate()
  const { courses, paths, savePath, needsReload } = useAdmin()
  const [f, setF] = useState(() => toForm(initial))
  const [errors, setErrors] = useState({})
  const [submitted, setSubmitted] = useState(false)
  const [formError, setFormError] = useState(null)
  const [saving, setSaving] = useState(false)
  const fid = (k) => `${uid}-${k}`

  const courseOptions = courses
    .filter((c) => c.status !== 'removed')
    .map((c) => c.course)
    .sort((a, b) => a.title.localeCompare(b.title))
  const categories = getCategories()

  const validate = (values) => {
    const path = toPath(values)
    const errs = { ...validatePath(path) }
    if (isNew && !errs.id && paths.some((p) => p.path.id === path.id)) errs.id = 'A learning path with this id already exists.'
    return { path, errs }
  }

  const change = (next) => {
    setF(next)
    if (submitted) setErrors(validate(next).errs)
  }
  const update = (key) => (e) => change({ ...f, [key]: e?.target ? e.target.value : e })
  const updateStep = (i, patch) => change({ ...f, steps: f.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) })
  const moveStep = (i, dir) => {
    const steps = [...f.steps]
    const j = i + dir
    if (j < 0 || j >= steps.length) return
    ;[steps[i], steps[j]] = [steps[j], steps[i]]
    change({ ...f, steps })
    // Keep focus on the same control after the row moves.
    requestAnimationFrame(() => document.getElementById(`${uid}-move-${dir < 0 ? 'up' : 'down'}-${j}`)?.focus())
  }
  const removeStep = (i) => change({ ...f, steps: f.steps.filter((_, j) => j !== i) })
  const addStep = () => change({ ...f, steps: [...f.steps, emptyStep()] })

  const toggleCategory = (slug) =>
    update('categories')(f.categories.includes(slug) ? f.categories.filter((c) => c !== slug) : [...f.categories, slug])

  const onSubmit = async (e) => {
    e.preventDefault()
    if (saving) return
    setSubmitted(true)
    setFormError(null)
    const { path, errs } = validate(f)
    setErrors(errs)
    if (Object.keys(errs).length) {
      const first = Object.keys(errs)[0]
      ;(document.getElementById(fid(first)) || document.getElementById(`${uid}-errors`))?.focus()
      return
    }
    setSaving(true)
    try {
      await savePath(path, { isNew })
      showToast(isNew ? 'Path added. Reload to see it on the site.' : 'Path saved. Reload to see the changes.', { type: 'success' })
      navigate('/admin?tab=paths')
    } catch (err) {
      setFormError(err?.message || 'Could not save this learning path.')
      // The server's validation messages, per field (same rules as validation.js).
      if (err?.fields && typeof err.fields === 'object') setErrors((cur) => ({ ...cur, ...err.fields }))
      setSaving(false)
    }
  }

  // Errors for a single step may come back keyed as "steps.0.title" or "steps[0]".
  const stepError = (i) =>
    Object.entries(errors)
      .filter(([k]) => k.startsWith(`steps.${i}`) || k.startsWith(`steps[${i}]`))
      .map(([, v]) => v)
      .join(' ')

  const input = (key, props = {}) => (a11y) => <input className="input" value={f[key]} onChange={update(key)} {...a11y} {...props} />
  const title = isNew ? 'Add a learning path' : 'Edit learning path'

  return (
    <div className="pg-admin-form">
      <PageBand
        crumbs={[
          { label: 'Home', to: '/' },
          { label: 'Admin', to: '/admin?tab=paths' },
          { label: isNew ? 'Add path' : initial.title },
        ]}
        title={title}
        desc={`A path is ${MIN_STEPS} to ${MAX_STEPS} courses in a sensible order, each with a short reason.`}
      />
      <Wrap className="pg-page-body">
        <AdminNotices needsReload={needsReload} />
        <form className="card pg-form-card ad-form" onSubmit={onSubmit} noValidate aria-labelledby={`${uid}-h`}>
          <h2 id={`${uid}-h`} className="visually-hidden">
            {title}
          </h2>
          {formError && (
            <p className="alert alert-error" role="alert">
              {formError}
            </p>
          )}
          <div id={`${uid}-errors`} tabIndex={-1}>
            {submitted && <ErrorSummary errors={errors} labels={LABELS} />}
          </div>

          <fieldset className="ad-fieldset">
            <legend className="ad-legend">About the path</legend>
            <div className="pg-form-row">
              <Field id={fid('id')} label="ID (required)" hint={isNew ? 'e.g. data-analyst. Used in the address.' : 'The id cannot be changed.'} error={errors.id}>
                {input('id', { readOnly: !isNew, spellCheck: false, autoComplete: 'off' })}
              </Field>
              <Field id={fid('title')} label="Title (required)" hint="e.g. Become a Data Analyst" error={errors.title}>
                {input('title')}
              </Field>
            </div>
            <Field id={fid('description')} label="Description (required)" hint="One or two sentences." error={errors.description}>
              {(a11y) => <textarea className="textarea" rows={3} value={f.description} onChange={update('description')} {...a11y} />}
            </Field>
            <Field id={fid('goal')} label="Goal (required)" hint="What the learner can do at the end." error={errors.goal}>
              {input('goal')}
            </Field>
            <div className="pg-form-row">
              <Field id={fid('level')} label="Level (required)" error={errors.level}>
                {(a11y) => (
                  <select className="select" value={f.level} onChange={update('level')} {...a11y}>
                    <option value="">Choose a level</option>
                    {LEVELS.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field id={fid('icon')} label="Icon" hint="A Font Awesome class such as fa-code. The site shows the first category’s icon." error={errors.icon}>
                {input('icon', { spellCheck: false })}
              </Field>
            </div>
            <fieldset className="ad-checks" aria-describedby={errors.categories ? `${fid('categories')}-err` : undefined}>
              <legend className="field-label">Categories (required)</legend>
              <div className="ad-check-grid">
                {categories.map((c, i) => (
                  <label key={c.slug} className="check-row pg-check">
                    <input
                      id={i === 0 ? fid('categories') : undefined}
                      type="checkbox"
                      className="checkbox"
                      checked={f.categories.includes(c.slug)}
                      onChange={() => toggleCategory(c.slug)}
                    />
                    <span>{c.name}</span>
                  </label>
                ))}
              </div>
              {errors.categories && (
                <span id={`${fid('categories')}-err`} className="field-error">
                  {errors.categories}
                </span>
              )}
            </fieldset>
          </fieldset>

          <fieldset className="ad-fieldset" aria-describedby={errors.steps ? `${fid('steps')}-err` : undefined}>
            <legend className="ad-legend">
              Steps <span className="pg-tab-count">{f.steps.length}</span>
            </legend>
            <p className="field-hint">
              In learning order. {MIN_STEPS} to {MAX_STEPS} steps, at least one required. Use the arrows to reorder.
            </p>
            {errors.steps && (
              <span id={`${fid('steps')}-err`} className="field-error" tabIndex={-1}>
                {errors.steps}
              </span>
            )}
            <ol className="ad-steps">
              {f.steps.map((s, i) => {
                const sid = `${uid}-s${i}`
                const err = stepError(i)
                return (
                  <li key={i} className="ad-step">
                    <div className="ad-step-head">
                      <span className="pg-step-ring" aria-hidden="true">
                        {i + 1}
                      </span>
                      <span className="ad-step-label">Step {i + 1}</span>
                      <div className="ad-step-tools">
                        <button
                          id={`${uid}-move-up-${i}`}
                          type="button"
                          className="btn btn-ghost btn-icon btn-sm"
                          onClick={() => moveStep(i, -1)}
                          disabled={i === 0}
                          aria-label={`Move step ${i + 1} up`}
                        >
                          <ArrowUp {...ICON} size={16} />
                        </button>
                        <button
                          id={`${uid}-move-down-${i}`}
                          type="button"
                          className="btn btn-ghost btn-icon btn-sm"
                          onClick={() => moveStep(i, 1)}
                          disabled={i === f.steps.length - 1}
                          aria-label={`Move step ${i + 1} down`}
                        >
                          <ArrowDown {...ICON} size={16} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon btn-sm ad-step-remove"
                          onClick={() => removeStep(i)}
                          disabled={f.steps.length <= 1}
                          aria-label={`Remove step ${i + 1}`}
                        >
                          <Trash2 {...ICON} size={16} />
                        </button>
                      </div>
                    </div>
                    <div className="field">
                      <label className="field-label" htmlFor={`${sid}-course`}>
                        Course
                      </label>
                      <select
                        id={`${sid}-course`}
                        className="select"
                        value={s.courseId}
                        onChange={(e) => {
                          const courseId = e.target.value
                          const picked = courseOptions.find((c) => c.id === courseId)
                          updateStep(i, { courseId, title: s.title || picked?.title || '' })
                        }}
                      >
                        <option value="">Choose a course</option>
                        {courseOptions.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.title} ({c.platform})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="pg-form-row">
                      <div className="field">
                        <label className="field-label" htmlFor={`${sid}-title`}>
                          Step title
                        </label>
                        <input
                          id={`${sid}-title`}
                          className="input"
                          value={s.title}
                          placeholder="e.g. Learn SQL basics"
                          onChange={(e) => updateStep(i, { title: e.target.value })}
                        />
                      </div>
                      <label className="check-row pg-check ad-step-optional">
                        <input
                          type="checkbox"
                          className="checkbox"
                          checked={s.optional}
                          onChange={(e) => updateStep(i, { optional: e.target.checked })}
                        />
                        <span>Optional step</span>
                      </label>
                    </div>
                    <div className="field">
                      <label className="field-label" htmlFor={`${sid}-note`}>
                        Why this step
                      </label>
                      <input
                        id={`${sid}-note`}
                        className="input"
                        value={s.note}
                        placeholder="One sentence."
                        onChange={(e) => updateStep(i, { note: e.target.value })}
                      />
                    </div>
                    {err && <span className="field-error">{err}</span>}
                  </li>
                )
              })}
            </ol>
            <button type="button" className="btn btn-secondary ad-add-step" onClick={addStep} disabled={f.steps.length >= MAX_STEPS}>
              <Plus {...ICON} /> Add step
            </button>
          </fieldset>

          <div className="pg-form-actions">
            <button type="submit" className="btn btn-primary pg-btn-lg" disabled={saving}>
              {saving ? 'Saving…' : isNew ? 'Add path' : 'Save changes'}
            </button>
            <Link className="btn btn-secondary pg-btn-lg" to="/admin?tab=paths">
              <ArrowLeft {...ICON} /> Back to admin
            </Link>
          </div>
        </form>
      </Wrap>
    </div>
  )
}
