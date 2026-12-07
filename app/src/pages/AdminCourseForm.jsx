import { useId, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { getAllSkills, getCategories, getPlatforms, LEVELS, PRICES } from '../lib/courses.js'
import { validateCourse } from '../lib/admin.js'
import { useAdmin } from '../hooks/useAdmin.js'
import ChipInput from '../components/ChipInput.jsx'
import PageBand from '../components/PageBand.jsx'
import { showToast } from '../components/toast.js'
import { usePageTitle } from '../components/utils.js'
import NotFound from './NotFound.jsx'
import { Wrap } from './parts.jsx'
import { AdminNotices, ErrorSummary, Field } from './AdminParts.jsx'
import { ICON } from './iconProps.js'

// Course types and sources from the course schema (CONTRACT.md section 2).
const TYPES = ['Professional Certificate', 'Specialization', 'Course', 'Guided Project', 'Video Series', 'Bootcamp']
const DURATIONS = ['Less Than 2 Hours', '1 - 4 Weeks', '1 - 3 Months', '3 - 6 Months']
const LABELS = {
  id: 'ID',
  title: 'Title',
  provider: 'Provider',
  platform: 'Platform',
  url: 'Course link',
  description: 'Description',
  skills: 'Skills',
  categories: 'Categories',
  level: 'Level',
  type: 'Type',
  duration: 'Duration',
  rating: 'Rating',
  reviewCount: 'Review count',
  price: 'Price',
  image: 'Image',
}

const toForm = (c) => ({
  id: c?.id ?? '',
  title: c?.title ?? '',
  provider: c?.provider ?? '',
  platform: c?.platform ?? '',
  url: c?.url ?? 'https://',
  description: c?.description ?? '',
  skills: c?.skills ?? [],
  categories: c?.categories ?? [],
  level: c?.level ?? '',
  type: c?.type ?? '',
  duration: c?.duration ?? '',
  rating: c?.rating ?? '',
  reviewCount: c?.reviewCount ?? '',
  price: c?.price ?? '',
  image: c?.image ?? '',
})

const blankToNull = (s) => (String(s).trim() === '' ? null : String(s).trim())
const numOrNull = (s) => (String(s).trim() === '' ? null : Number(s))

/**
 * Form values -> a Course object (CONTRACT.md section 2 schema). `source` is
 * kept from the original record; the data layer sets it for new courses.
 */
function toCourse(f, source) {
  return {
    id: f.id.trim(),
    title: f.title.trim(),
    provider: f.provider.trim(),
    platform: f.platform.trim(),
    url: f.url.trim(),
    description: blankToNull(f.description),
    skills: f.skills,
    categories: f.categories,
    level: f.level,
    type: f.type,
    duration: blankToNull(f.duration),
    rating: numOrNull(f.rating),
    reviewCount: numOrNull(f.reviewCount),
    price: f.price,
    image: blankToNull(f.image),
    ...(source ? { source } : {}),
  }
}

export default function AdminCourseForm() {
  const { id } = useParams()
  const isNew = !id
  const { courses } = useAdmin()
  const entry = isNew ? null : courses.find((c) => c.course.id === id)
  usePageTitle(isNew ? 'Add course' : entry ? `Edit ${entry.course.title}` : 'Course not found')
  if (!isNew && !entry) {
    return <NotFound title="Course not found" message="There is no course with this id, so there is nothing to edit." />
  }
  return <CourseForm key={id || 'new'} initial={entry?.course} isNew={isNew} />
}

function CourseForm({ initial, isNew }) {
  const uid = useId()
  const navigate = useNavigate()
  const { courses, saveCourse, needsReload } = useAdmin()
  const [f, setF] = useState(() => toForm(initial))
  const [errors, setErrors] = useState({})
  const [submitted, setSubmitted] = useState(false)
  const [formError, setFormError] = useState(null)
  const [saving, setSaving] = useState(false)

  const skills = useMemo(() => getAllSkills().map((s) => s.name), [])
  const categories = getCategories()
  const platforms = getPlatforms().map((p) => p.name)
  const fid = (k) => `${uid}-${k}`

  const validate = (values) => {
    const course = toCourse(values, initial?.source)
    const errs = { ...validateCourse(course) }
    if (isNew && !errs.id && courses.some((c) => c.course.id === course.id)) errs.id = 'A course with this id already exists.'
    return { course, errs }
  }

  // After the first save attempt, errors update as you fix them.
  const update = (key) => (e) => {
    const value = e?.target ? e.target.value : e
    setF((cur) => ({ ...cur, [key]: value }))
    if (submitted) setErrors(validate({ ...f, [key]: value }).errs)
  }

  const onSubmit = async (e) => {
    e.preventDefault()
    if (saving) return
    setSubmitted(true)
    setFormError(null)
    const { course, errs } = validate(f)
    setErrors(errs)
    if (Object.keys(errs).length) {
      const first = Object.keys(errs)[0]
      document.getElementById(fid(first))?.focus()
      return
    }
    setSaving(true)
    try {
      await saveCourse(course, { isNew })
      showToast(isNew ? 'Course added. Reload to see it on the site.' : 'Course saved. Reload to see the changes.', { type: 'success' })
      navigate('/admin')
    } catch (err) {
      setFormError(err?.message || 'Could not save this course.')
      // The server's validation messages, per field (same rules as validation.js).
      if (err?.fields && typeof err.fields === 'object') setErrors((cur) => ({ ...cur, ...err.fields }))
      setSaving(false)
    }
  }

  const toggleCategory = (slug) => {
    const next = f.categories.includes(slug) ? f.categories.filter((c) => c !== slug) : [...f.categories, slug]
    update('categories')(next)
  }

  const input = (key, props = {}) => (a11y) => (
    <input className="input" value={f[key]} onChange={update(key)} {...a11y} {...props} />
  )
  const select = (key, options, placeholder) => (a11y) => (
    <select className="select" value={f[key]} onChange={update(key)} {...a11y}>
      <option value="">{placeholder}</option>
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  )

  const title = isNew ? 'Add a course' : 'Edit course'
  const groups = [
    ['Technical', categories.filter((c) => c.group === 'technical')],
    ['Non-technical', categories.filter((c) => c.group !== 'technical')],
  ]

  return (
    <div className="pg-admin-form">
      <PageBand
        crumbs={[{ label: 'Home', to: '/' }, { label: 'Admin', to: '/admin' }, { label: isNew ? 'Add course' : initial.title }]}
        title={title}
        desc={isNew ? 'Fill in the details as listed by the provider. Required fields are marked.' : `Editing “${initial.title}”.`}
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
          {submitted && <ErrorSummary errors={errors} labels={LABELS} />}

          <fieldset className="ad-fieldset">
            <legend className="ad-legend">Basics</legend>
            <div className="pg-form-row">
              <Field
                id={fid('id')}
                label="ID (required)"
                hint={isNew ? 'Lowercase words joined by dashes, e.g. intro-to-sql. Used in the address.' : 'The id cannot be changed.'}
                error={errors.id}
              >
                {input('id', { readOnly: !isNew, autoComplete: 'off', spellCheck: false })}
              </Field>
              <Field id={fid('title')} label="Title (required)" error={errors.title}>
                {input('title')}
              </Field>
            </div>
            <div className="pg-form-row">
              <Field id={fid('provider')} label="Provider (required)" hint="Who made the course, e.g. Google." error={errors.provider}>
                {input('provider')}
              </Field>
              <Field id={fid('platform')} label="Platform (required)" hint="Where it is hosted, e.g. Coursera." error={errors.platform}>
                {input('platform', { list: `${uid}-platforms` })}
              </Field>
            </div>
            <datalist id={`${uid}-platforms`}>
              {platforms.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
            <Field id={fid('url')} label="Course link (required)" hint="The full https:// address on the provider’s site." error={errors.url}>
              {input('url', { type: 'url', inputMode: 'url', spellCheck: false })}
            </Field>
            <Field id={fid('description')} label="Description" hint="One or two sentences. Leave empty if the provider has none." error={errors.description}>
              {(a11y) => <textarea className="textarea" rows={3} value={f.description} onChange={update('description')} {...a11y} />}
            </Field>
          </fieldset>

          <fieldset className="ad-fieldset">
            <legend className="ad-legend">Topics</legend>
            <ChipInput
              id={fid('skills')}
              label="Skills (required)"
              hint="Type a skill and press Enter. Pick existing names where you can so filters keep working."
              values={f.skills}
              onChange={update('skills')}
              suggestions={skills}
              error={errors.skills}
            />
            <fieldset className="ad-checks" aria-describedby={errors.categories ? `${fid('categories')}-err` : undefined}>
              <legend className="field-label">Categories (required)</legend>
              {groups.map(([label, list]) => (
                <div key={label} className="ad-check-group">
                  <p className="ad-check-group-label">{label}</p>
                  <div className="ad-check-grid">
                    {list.map((c, i) => (
                      <label key={c.slug} className="check-row pg-check">
                        <input
                          id={i === 0 && label === 'Technical' ? fid('categories') : undefined}
                          type="checkbox"
                          className="checkbox"
                          checked={f.categories.includes(c.slug)}
                          onChange={() => toggleCategory(c.slug)}
                        />
                        <span>{c.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
              {errors.categories && (
                <span id={`${fid('categories')}-err`} className="field-error">
                  {errors.categories}
                </span>
              )}
            </fieldset>
          </fieldset>

          <fieldset className="ad-fieldset">
            <legend className="ad-legend">Format and price</legend>
            <div className="pg-form-row">
              <Field id={fid('level')} label="Level (required)" error={errors.level}>
                {select('level', LEVELS, 'Choose a level')}
              </Field>
              <Field id={fid('type')} label="Type (required)" error={errors.type}>
                {select('type', TYPES, 'Choose a type')}
              </Field>
              <Field id={fid('price')} label="Price (required)" error={errors.price}>
                {select('price', PRICES, 'Choose a price')}
              </Field>
            </div>
            <div className="pg-form-row">
              <Field id={fid('duration')} label="Duration" hint="As the provider writes it, e.g. 1 - 3 Months." error={errors.duration}>
                {input('duration', { list: `${uid}-durations` })}
              </Field>
              <Field id={fid('rating')} label="Rating" hint="0 to 5. Leave empty if not rated." error={errors.rating}>
                {input('rating', { type: 'number', min: 0, max: 5, step: 0.1, inputMode: 'decimal' })}
              </Field>
              <Field id={fid('reviewCount')} label="Review count" hint="A whole number, e.g. 140000." error={errors.reviewCount}>
                {input('reviewCount', { type: 'number', min: 0, step: 1, inputMode: 'numeric' })}
              </Field>
            </div>
            <datalist id={`${uid}-durations`}>
              {DURATIONS.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
            <Field id={fid('image')} label="Image" hint="A path such as /images/ml_udemy.jpg. Leave empty to use a tile." error={errors.image}>
              {input('image', { spellCheck: false })}
            </Field>
          </fieldset>

          <div className="pg-form-actions">
            <button type="submit" className="btn btn-primary pg-btn-lg" disabled={saving}>
              {saving ? 'Saving…' : isNew ? 'Add course' : 'Save changes'}
            </button>
            <Link className="btn btn-secondary pg-btn-lg" to="/admin">
              <ArrowLeft {...ICON} /> Back to admin
            </Link>
          </div>
        </form>
      </Wrap>
    </div>
  )
}
