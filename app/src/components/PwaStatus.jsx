import { useEffect } from 'react'
import { WifiOff } from './icons.js'
import { applyUpdate, usePwa } from './pwa.js'
import { showToast } from './toast.js'

/** Offline banner under the header, plus the "Update available" toast. Mounted once in Layout. */
export default function PwaStatus() {
  const { offline, updateReady } = usePwa()

  useEffect(() => {
    if (!updateReady) return
    showToast('Update available. Reload to get the latest version of Linkbery.', {
      type: 'info',
      timeout: 0,
      action: { label: 'Reload', onClick: applyUpdate },
    })
  }, [updateReady])

  if (!offline) return null
  return (
    <div className="offline-banner" role="status">
      <div className="container offline-banner-inner">
        <WifiOff aria-hidden="true" />
        <p>You’re offline. Saved pages still work; AI skill matching falls back to basic.</p>
      </div>
    </div>
  )
}

