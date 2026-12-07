import { useEffect, useId, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Download, Pencil, Plus, RotateCcw, Search, Trash2, Upload } from 'lucide-react'
import { useAdmin } from '../hooks/useAdmin.js'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import PageBand from '../components/PageBand.jsx'
import Pagination from '../components/Pagination.jsx'
import { downloadText } from '../components/download.js'
import { showToast } from '../components/toast.js'
import { formatNumber, usePageTitle } from '../components/utils.js'
import { Note, Wrap } from './parts.jsx'
import { AdminNotices } from './AdminParts.jsx'
import { ICON } from './iconProps.js'

const TABS = [
  { key: 'courses', label: 'Courses' },
  { key: 'paths', label: 'Paths' },
  { key: 'data', label: 'Data' },
]
const PER_PAGE = 20

const STATUS_BADGE = {
  original: { cls: 'pg-badge-quiet', label: 'Original' },
  edited: { cls: 'badge-blue', label: 'Edited' },
  added: { cls: 'badge-green', label: 'Added' },
  removed: { cls: 'badge-red', label: 'Removed' },
}

function StatusBadge({ status }) {
  const b = STATUS_BADGE[status] || STATUS_BADGE.original
  return <span className={`badge ${b.cls}`}>{b.label}</span>
}

/** Confirm text for remove / restore actions. */
function confirmCopy(action) {
  if (!action) return {}
  const { kind, verb, status, title } = action
  const noun = kind === 'course' ? 'course' : 'learning path'
  if (verb === 'remove') {
    return {
      title: `Remove this ${noun}?`,
      label: `Remove ${noun}`,
      text: `“${title}” will be hidden from the site after a reload. You can restore it from this page.`,
    }
  }
  if (status === 'added') {
    return {
      title: `Delete this ${noun}?`,
      label: `Delete ${noun}`,
      text: `“${title}” was added here, so restoring deletes it completely.`,
    }
  }
  return {
    title: `Restore the original ${noun}?`,
    label: 'Restore original',
    text:
      status === 'removed'
        ? `“${title}” comes back as it was in the original data. Any edits you made are discarded.`
        : `Your edits to “${title}” are discarded and the original data is used again.`,
  }
}

function useConfirmAction(admin) {
  const [action, setAction] = useState(null)
  const run = async () => {
    const { kind, verb, id } = action
    setAction(null)
    try {
      if (kind === 'course') await (verb === 'remove' ? admin.removeCourse : admin.restoreCourse)(id)
      else await (verb === 'remove' ? admin.removePath : admin.restorePath)(id)
      showToast(verb === 'remove' ? 'Removed. Reload to apply the change.' : 'Restored. Reload to apply the change.', { type: 'success' })
    } catch (err) {
      showToast(err?.message || 'That did not work.', { type: 'error' })
    }
  }
  const copy = confirmCopy(action)
  const dialog = (
    <ConfirmDialog
      open={Boolean(action)}
      title={copy.title}
      confirmLabel={copy.label}
      danger={action?.verb === 'remove' || action?.status === 'added'}
      onConfirm={run}
      onCancel={() => setAction(null)}
    >
      <p>{copy.text}</p>
    </ConfirmDialog>
  )
  return [setAction, dialog]
}

function RowActions({ kind, id, title, status, editTo, ask }) {
  return (
    <div className="ad-row-actions">
      {status !== 'removed' && (
        <Link className="btn btn-secondary btn-sm" to={editTo}>
          <Pencil {...ICON} size={16} /> Edit<span className="visually-hidden">: {title}</span>
        </Link>
      )}
      {status !== 'original' && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => ask({ kind, verb: 'restore', id, title, status })}>
          <RotateCcw {...ICON} size={16} /> {status === 'added' ? 'Delete' : 'Restore'}
          <span className="visually-hidden">: {title}</span>
        </button>
      )}
      {status !== 'removed' && status !== 'added' && (
        <button type="button" className="btn btn-danger btn-sm" onClick={() => ask({ kind, verb: 'remove', id, title, status })}>
          <Trash2 {...ICON} size={16} /> Remove<span className="visually-hidden">: {title}</span>
        </button>
      )}
    </div>
  )
}

function CoursesTab({ admin }) {
  const uid = useId()
  const [q, setQ] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(1)
  const [ask, dialog] = useConfirmAction(admin)

  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const rows = admin.courses.filter(({ course, status }) => {
    if (statusFilter && status !== statusFilter) return false
    const hay = `${course.title} ${course.id} ${course.provider} ${course.platform}`.toLowerCase()
    return words.every((w) => hay.includes(w))
  })
  const pageCount = Math.max(1, Math.ceil(rows.length / PER_PAGE))
  const current = Math.min(page, pageCount)
  const shown = rows.slice((current - 1) * PER_PAGE, current * PER_PAGE)

  return (
    <>
      <div className="ad-toolbar">
        <div className="ad-search">
          <label htmlFor={`${uid}-q`} className="visually-hidden">
            Search courses
          </label>
          <Search {...ICON} className="ad-search-icon" />
          <input
            id={`${uid}-q`}
            className="input"
            type="search"
            placeholder="Search by title, id, provider or platform"
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setPage(1)
            }}
          />
        </div>
        <label className="visually-hidden" htmlFor={`${uid}-status`}>
          Status
        </label>
        <select
          id={`${uid}-status`}
          className="select ad-status-select"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All statuses</option>
          {Object.entries(STATUS_BADGE).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
        <Link className="btn btn-primary" to="/admin/courses/new">
          <Plus {...ICON} /> Add course
        </Link>
      </div>
      <p className="pg-result-count" aria-live="polite">
        {rows.length === admin.courses.length
          ? `${formatNumber(rows.length)} courses`
          : `${formatNumber(rows.length)} of ${formatNumber(admin.courses.length)} courses`}
      </p>
      {rows.length === 0 ? (
        <p className="pg-dim">No courses match. Try other words or another status.</p>
      ) : (
        <div className="pg-table-scroll ad-table-scroll">
          <table className="pg-table ad-table">
            <caption className="visually-hidden">Courses</caption>
            <thead>
              <tr>
                <th scope="col">Course</th>
                <th scope="col">Platform</th>
                <th scope="col">Price</th>
                <th scope="col">Status</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map(({ course, status }) => (
                <tr key={course.id} className={status === 'removed' ? 'is-removed' : undefined}>
                  <th scope="row">
                    {status === 'removed' ? (
                      <span className="ad-title">{course.title}</span>
                    ) : (
                      <Link className="ad-title" to={`/courses/${encodeURIComponent(course.id)}`}>
                        {course.title}
                      </Link>
                    )}
                    <span className="ad-id">{course.id}</span>
                  </th>
                  <td>{course.platform}</td>
                  <td>{course.price || '-'}</td>
                  <td>
                    <StatusBadge status={status} />
                  </td>
                  <td>
                    <RowActions
                      kind="course"
                      id={course.id}
                      title={course.title}
                      status={status}
                      editTo={`/admin/courses/${encodeURIComponent(course.id)}`}
                      ask={ask}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pageCount > 1 && <Pagination page={current} pageCount={pageCount} onChange={setPage} />}
      {dialog}
    </>
  )
}

function PathsTab({ admin }) {
  const [ask, dialog] = useConfirmAction(admin)
  return (
    <>
      <div className="ad-toolbar">
        <p className="pg-result-count">{formatNumber(admin.paths.length)} learning paths</p>
        <Link className="btn btn-primary" to="/admin/paths/new">
          <Plus {...ICON} /> Add path
        </Link>
      </div>
      <div className="pg-table-scroll ad-table-scroll">
        <table className="pg-table ad-table">
          <caption className="visually-hidden">Learning paths</caption>
          <thead>
            <tr>
              <th scope="col">Path</th>
              <th scope="col">Level</th>
              <th scope="col">Steps</th>
              <th scope="col">Status</th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {admin.paths.map(({ path, status }) => (
              <tr key={path.id} className={status === 'removed' ? 'is-removed' : undefined}>
                <th scope="row">
                  {status === 'removed' ? (
                    <span className="ad-title">{path.title}</span>
                  ) : (
                    <Link className="ad-title" to={`/paths/${encodeURIComponent(path.id)}`}>
                      {path.title}
                    </Link>
                  )}
                  <span className="ad-id">{path.id}</span>
                </th>
                <td>{path.level}</td>
                <td className="pg-num">{path.steps?.length ?? 0}</td>
                <td>
                  <StatusBadge status={status} />
                </td>
                <td>
                  <RowActions
                    kind="path"
                    id={path.id}
                    title={path.title}
                    status={status}
                    editTo={`/admin/paths/${encodeURIComponent(path.id)}`}
                    ask={ask}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {dialog}
    </>
  )
}

function DataTab({ admin }) {
  const uid = useId()
  const fileRef = useRef(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const [importError, setImportError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [stats, setStats] = useState(null)

  const getStats = admin.getAdminStats
  useEffect(() => {
    let live = true
    getStats().then(
      (s) => live && setStats(s),
      () => live && setStats(null),
    )
    return () => {
      live = false
    }
  }, [getStats])

  const onFile = async (e) => {
    const file = e.target.files?.[0]
    if (fileRef.current) fileRef.current.value = ''
    if (!file) return
    setImportError(null)
    setBusy(true)
    try {
      await admin.importOverrides(await file.text())
      showToast('Overrides imported. Reload to apply them.', { type: 'success' })
    } catch (err) {
      setImportError(err?.message || 'Could not import that file.')
    } finally {
      setBusy(false)
    }
  }

  const onReset = async () => {
    setConfirmReset(false)
    setBusy(true)
    try {
      await admin.resetOverrides()
      showToast('All changes were reset. Reload to apply.', { type: 'success' })
    } catch (err) {
      showToast(err?.message || 'Could not reset.', { type: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ad-data">
      {stats && (
        <section className="card pg-form-card" aria-labelledby={`${uid}-stats`}>
          <h2 id={`${uid}-stats`} className="pg-h3">
            Site activity
          </h2>
          <dl className="ad-stats">
            {[
              ['Accounts', stats.users],
              ['Reviews', stats.reviews],
              ['Price watchers', stats.watchers],
              ['Alerts sent', stats.notifications],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd className="pg-num">{formatNumber(Number(value) || 0)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <section className="card pg-form-card" aria-labelledby={`${uid}-exp`}>
        <h2 id={`${uid}-exp`} className="pg-h3">
          Export
        </h2>
        <p className="pg-dim">
          Download the full lists with your changes applied. Each file can replace the matching file in{' '}
          <code>src/data/</code> to make the changes permanent for everyone.
        </p>
        <div className="pg-form-actions">
          <button type="button" className="btn btn-secondary" onClick={() => downloadText('courses.json', admin.exportCoursesJson(), 'application/json')}>
            <Download {...ICON} /> courses.json
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => downloadText('paths.json', admin.exportPathsJson(), 'application/json')}>
            <Download {...ICON} /> paths.json
          </button>
        </div>
      </section>

      <section className="card pg-form-card" aria-labelledby={`${uid}-imp`}>
        <h2 id={`${uid}-imp`} className="pg-h3">
          Import changes
        </h2>
        <p className="pg-dim">Load a JSON file of overrides (for example from another Linkbery server). It replaces the current changes for everyone.</p>
        {importError && (
          <Note type="error" role="alert">
            {importError}
          </Note>
        )}
        <div className="pg-avatar-buttons">
          <input
            ref={fileRef}
            id={`${uid}-file`}
            type="file"
            accept="application/json,.json"
            className="pg-file-input"
            disabled={busy}
            onChange={onFile}
          />
          <label htmlFor={`${uid}-file`} className="btn btn-secondary">
            <Upload {...ICON} /> Choose JSON file
          </label>
        </div>
      </section>

      <section className="card pg-form-card" aria-labelledby={`${uid}-reset`}>
        <h2 id={`${uid}-reset`} className="pg-h3">
          Reset
        </h2>
        <p className="pg-dim">
          {admin.overrideCount === 0
            ? 'There are no changes on the server.'
            : `${formatNumber(admin.overrideCount)} ${admin.overrideCount === 1 ? 'change is' : 'changes are'} stored on the server.`}
        </p>
        <div className="pg-form-actions">
          <button type="button" className="btn btn-danger" onClick={() => setConfirmReset(true)} disabled={busy || admin.overrideCount === 0}>
            <Trash2 {...ICON} /> Reset all changes
          </button>
        </div>
      </section>

      <ConfirmDialog
        open={confirmReset}
        title="Reset all changes?"
        confirmLabel="Reset everything"
        danger
        onConfirm={onReset}
        onCancel={() => setConfirmReset(false)}
      >
        <p>
          Every edited, added and removed course and path goes back to the original data. This cannot be undone, so export
          first if you want to keep a copy.
        </p>
      </ConfirmDialog>
    </div>
  )
}

export default function Admin() {
  usePageTitle('Admin')
  const uid = useId()
  const admin = useAdmin()
  const [sp, setSp] = useSearchParams()
  const tabRefs = useRef({})
  const keys = TABS.map((t) => t.key)
  const tab = keys.includes(sp.get('tab')) ? sp.get('tab') : 'courses'
  const setTab = (t) => setSp(t === 'courses' ? {} : { tab: t }, { replace: true })

  const counts = {
    courses: admin.courses.length,
    paths: admin.paths.length,
    data: admin.overrideCount,
  }

  const onKeyDown = (e) => {
    const i = keys.indexOf(tab)
    let next = null
    if (e.key === 'ArrowRight') next = keys[(i + 1) % keys.length]
    if (e.key === 'ArrowLeft') next = keys[(i - 1 + keys.length) % keys.length]
    if (e.key === 'Home') next = keys[0]
    if (e.key === 'End') next = keys[keys.length - 1]
    if (next) {
      e.preventDefault()
      setTab(next)
      tabRefs.current[next]?.focus()
    }
  }

  return (
    <div className="pg-admin">
      <PageBand
        crumbs={[{ label: 'Home', to: '/' }, { label: 'Admin' }]}
        title="Admin"
        desc="Edit, add or remove courses and learning paths. Changes are saved for everyone and apply after a reload."
      />
      <Wrap className="pg-page-body">
        <AdminNotices needsReload={admin.needsReload} />

        <div className="pg-tabs-scroll">
          <div className="pg-tabs" role="tablist" aria-label="Admin sections" onKeyDown={onKeyDown}>
            {TABS.map((t) => {
              const selected = tab === t.key
              return (
                <button
                  key={t.key}
                  ref={(el) => {
                    tabRefs.current[t.key] = el
                  }}
                  type="button"
                  role="tab"
                  id={`${uid}-tab-${t.key}`}
                  aria-selected={selected}
                  aria-controls={`${uid}-panel`}
                  tabIndex={selected ? 0 : -1}
                  className={`pg-tab ${selected ? 'is-active' : ''}`}
                  onClick={() => setTab(t.key)}
                >
                  {t.label}
                  <span className="pg-tab-count">{counts[t.key]}</span>
                </button>
              )
            })}
          </div>
        </div>
        <div role="tabpanel" id={`${uid}-panel`} aria-labelledby={`${uid}-tab-${tab}`} className="pg-tab-panel ad-panel">
          {tab === 'courses' && <CoursesTab admin={admin} />}
          {tab === 'paths' && <PathsTab admin={admin} />}
          {tab === 'data' && <DataTab admin={admin} />}
        </div>
      </Wrap>
    </div>
  )
}
