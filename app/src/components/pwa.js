// Installable app support (CONTRACT.md section 21): service worker registration,
// the install prompt, online/offline state and "update available".
import { useSyncExternalStore } from 'react'
import { showToast } from './toast.js'

let state = {
  canInstall: false,
  installed: false,
  offline: typeof navigator !== 'undefined' && navigator.onLine === false,
  updateReady: false,
}
let deferredPrompt = null
let waitingWorker = null
let reloadOnChange = false
const listeners = new Set()

function set(next) {
  state = { ...state, ...next }
  listeners.forEach((l) => l())
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    // Keep the event so the "Install app" action can show the browser prompt later.
    e.preventDefault()
    deferredPrompt = e
    set({ canInstall: true })
  })
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    set({ canInstall: false, installed: true })
  })
  window.addEventListener('online', () => set({ offline: false }))
  window.addEventListener('offline', () => set({ offline: true }))
}

/** Shows the browser's install prompt. Resolves to "accepted", "dismissed" or "unavailable". */
export async function promptInstall() {
  if (!deferredPrompt) return 'unavailable'
  const e = deferredPrompt
  deferredPrompt = null
  set({ canInstall: false })
  e.prompt()
  try {
    const choice = await e.userChoice
    return choice?.outcome || 'dismissed'
  } catch {
    return 'dismissed'
  }
}

/** "Install app" action: runs the prompt and reports the outcome as a toast. */
export async function installApp() {
  const outcome = await promptInstall()
  if (outcome === 'accepted') showToast('Linkbery is being installed.', { type: 'success' })
  else if (outcome === 'unavailable') {
    showToast('Use your browser’s menu to install Linkbery or add it to your home screen.', { type: 'info' })
  }
}

/** Activates the waiting service worker; the page reloads when it takes over. */
export function applyUpdate() {
  if (!waitingWorker) {
    window.location.reload()
    return
  }
  reloadOnChange = true
  waitingWorker.postMessage({ type: 'SKIP_WAITING' })
}

function watchWorker(reg) {
  const markReady = (worker) => {
    waitingWorker = worker
    set({ updateReady: true })
  }
  // A new version finished installing while this page was closed.
  if (reg.waiting && navigator.serviceWorker.controller) markReady(reg.waiting)
  reg.addEventListener('updatefound', () => {
    const worker = reg.installing
    if (!worker) return
    worker.addEventListener('statechange', () => {
      // Only an update if a previous worker controls the page (not the first install).
      if (worker.state === 'installed' && navigator.serviceWorker.controller) markReady(worker)
    })
  })
}

/** Registers /sw.js. Called from main.jsx in production builds only. */
export function registerServiceWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!reloadOnChange) return
    reloadOnChange = false
    window.location.reload()
  })
  const register = () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        watchWorker(reg)
        // Look for a new version every hour while the tab stays open.
        setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000)
      })
      .catch(() => {
        // No offline support in this browser session; the site still works.
      })
  }
  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register, { once: true })
}

const subscribe = (l) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
const getSnapshot = () => state

/** { canInstall, installed, offline, updateReady } */
export function usePwa() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}
