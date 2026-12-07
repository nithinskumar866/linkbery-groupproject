/*
 * Linkbery service worker (CONTRACT.md section 21).
 * - navigations: network first, falling back to the cached /index.html
 * - /assets/*: cache first (file names are content-hashed by Vite)
 * - /images/*, /icons/* and Google Fonts: stale-while-revalidate
 * - never caches /api/* or non-GET requests
 * Bump VERSION to drop old caches.
 */
const VERSION = 'v1'
const SHELL = `linkbery-shell-${VERSION}`
const ASSETS = `linkbery-assets-${VERSION}`
const MEDIA = `linkbery-media-${VERSION}`
const KEEP = [SHELL, ASSETS, MEDIA]
const PRECACHE = ['/', '/index.html', '/manifest.webmanifest', '/favicon.svg', '/icons/icon.svg']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((cache) => cache.addAll(PRECACHE))
      .catch(() => {
        // A missing optional file must not block installing the worker.
      }),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('linkbery-') && !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

// The page asks a waiting worker to take over when the user clicks "Reload".
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting()
})

async function networkFirstPage(request) {
  try {
    const response = await fetch(request)
    if (response && response.ok) {
      const cache = await caches.open(SHELL)
      cache.put('/index.html', response.clone())
    }
    return response
  } catch {
    const cached = (await caches.match('/index.html')) || (await caches.match('/'))
    return cached || new Response('You are offline.', { status: 503, headers: { 'Content-Type': 'text/plain' } })
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (response && response.ok) {
    const cache = await caches.open(ASSETS)
    cache.put(request, response.clone())
  }
  return response
}

async function staleWhileRevalidate(event) {
  const { request } = event
  const cache = await caches.open(MEDIA)
  const cached = await cache.match(request)
  const network = fetch(request)
    .then((response) => {
      // Opaque responses (cross-origin fonts without CORS) are cached too.
      if (response && (response.ok || response.type === 'opaque')) cache.put(request, response.clone())
      return response
    })
    .catch(() => cached)
  if (cached) {
    event.waitUntil(network.then(() => undefined))
    return cached
  }
  const response = await network
  return response || new Response('', { status: 504 })
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  const sameOrigin = url.origin === self.location.origin
  if (sameOrigin && url.pathname.startsWith('/api/')) return

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstPage(request))
    return
  }
  if (sameOrigin && url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(request))
    return
  }
  const fonts = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com'
  if ((sameOrigin && (url.pathname.startsWith('/images/') || url.pathname.startsWith('/icons/'))) || fonts) {
    event.respondWith(staleWhileRevalidate(event))
  }
})
