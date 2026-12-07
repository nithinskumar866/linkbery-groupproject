import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { LucideProvider } from 'lucide-react'
import './styles/tokens.css'
import './index.css'
import './styles/layout.css'
import './styles/components.css'
import './styles/pages.css'
import './styles/features.css'
import { ICON_SIZE, ICON_STROKE } from './components/icons.js'
import { registerServiceWorker } from './components/pwa.js'
import { showToast } from './components/toast.js'
import { initAuth, onSessionExpired } from './lib/auth.js'
import { loadCatalogOverrides } from './lib/overrides.js'

// Before the app renders: who is logged in (and their data), and the admin's
// catalogue changes. index.html shows a small loading state meanwhile. Both
// give up after a few seconds, so a dead server never blocks the site: it
// then opens as a guest with the bundled course data.
// The app is imported only afterwards, because courses.js and paths.js apply
// the catalogue overrides once, when they are first loaded.
// A request that finds the session gone (expired, or the password was changed
// elsewhere) logs out here too; say why.
onSessionExpired((message) => showToast(message, { type: 'info', timeout: 8000 }))

async function start() {
  const [session] = await Promise.all([initAuth(), loadCatalogOverrides()])
  const { default: App } = await import('./App.jsx')

  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <BrowserRouter>
        <LucideProvider size={ICON_SIZE} strokeWidth={ICON_STROKE}>
          <App />
        </LucideProvider>
      </BrowserRouter>
    </StrictMode>,
  )

  if (session.offline) {
    showToast('Can’t reach the Linkbery server. You can still browse and search courses; logging in and saving will work again once it’s back.', {
      type: 'info',
      timeout: 8000,
    })
  }
}

start()

// Offline support only in production builds; the dev server is never cached.
if (import.meta.env.PROD) registerServiceWorker()
