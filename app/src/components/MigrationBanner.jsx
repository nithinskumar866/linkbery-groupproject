import { useMemo, useState } from 'react'
import { useAuth } from '../hooks/useAuth.js'
import { dismissLegacyData, findLegacyData, importLegacyData } from '../lib/migration.js'
import { Upload } from './icons.js'
import { showToast } from './toast.js'

const LABELS = { saved: ['saved course', 'saved courses'], progress: ['course with progress', 'courses with progress'], notes: ['note', 'notes'], plans: ['study plan', 'study plans'], watch: ['watched course', 'watched courses'] }

function describe(counts) {
  const parts = Object.entries(counts)
    .filter(([, n]) => Number(n) > 0)
    .map(([k, n]) => `${n} ${LABELS[k]?.[n === 1 ? 0 : 1] ?? k}`)
  if (parts.length <= 1) return parts.join('')
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
}

/**
 * Shown once after login when this browser still has data from before accounts
 * moved to the server. Import sends it to the account; "Not now" hides it for good.
 */
export default function MigrationBanner() {
  const { user } = useAuth()
  const [answered, setAnswered] = useState(null) // user id that answered in this session
  const [busy, setBusy] = useState(false)
  const found = useMemo(() => (user && answered !== user.id ? findLegacyData(user) : null), [user, answered])

  if (!user || !found) return null

  const onImport = async () => {
    setBusy(true)
    try {
      const imported = await importLegacyData(found)
      const total = Object.values(imported).reduce((sum, n) => sum + (Number(n) || 0), 0)
      setAnswered(user.id)
      showToast(total ? `Imported ${describe(imported)} into your account.` : 'Done. Your account already had everything from this browser.', {
        type: 'success',
      })
    } catch (err) {
      showToast(err?.message || 'Could not import your data. Please try again.', { type: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const onDismiss = () => {
    dismissLegacyData(user)
    setAnswered(user.id)
  }

  return (
    <div className="migrate-banner" role="region" aria-label="Import data from this browser">
      <div className="container migrate-banner-inner">
        <Upload aria-hidden="true" />
        <p className="migrate-banner-text">
          <strong>Import your saved courses and progress from this browser?</strong> We found {describe(found.counts)} from
          before accounts moved to Linkbery’s server.
        </p>
        <div className="migrate-banner-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={onImport} disabled={busy}>
            {busy ? 'Importing…' : 'Import'}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onDismiss} disabled={busy}>
            Not now
          </button>
        </div>
      </div>
    </div>
  )
}
