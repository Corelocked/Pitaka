// scripts/build-seo.mjs replaces the two placeholders below after `vite build`:
// BUILD_ID becomes a hash of the emitted /assets file list and PRECACHE becomes that list.
// When they are left untouched (dev, or a plain `vite build` such as the Android sync),
// the worker falls back to the legacy fixed cache names and lazy runtime caching.
const BUILD_ID = '__BUILD_ID__'
const PRECACHE = '__PRECACHE__'
const IS_VERSIONED = Array.isArray(PRECACHE) && !BUILD_ID.startsWith('__')
const CACHE_PREFIX = 'pitaka-'
const APP_SHELL_CACHE = IS_VERSIONED ? `pitaka-shell-${BUILD_ID}` : 'pitaka-app-shell-v3'
const RUNTIME_CACHE = IS_VERSIONED ? `pitaka-runtime-${BUILD_ID}` : 'pitaka-runtime-v3'
const IS_LOCAL_DEVELOPMENT = ['localhost', '127.0.0.1'].includes(self.location.hostname)
const APP_SHELL_ASSETS = [
  '/',
  '/manifest.webmanifest',
  '/pitaka-logo.png'
]
const PRECACHE_ASSETS = IS_VERSIONED ? PRECACHE : []

function isHashedAsset(url) {
  return url.pathname.startsWith('/assets/')
}

// Callers check `response.ok` before cloning; storage errors only cost offline coverage.
function putInCache(cacheName, request, response) {
  return caches.open(cacheName)
    .then((cache) => cache.put(request, response))
    .catch(() => {})
}

async function precacheVersioned() {
  const cache = await caches.open(APP_SHELL_CACHE)
  // The shell must be complete or this version is not installed (the previous worker stays).
  await cache.addAll(APP_SHELL_ASSETS.map((path) => new Request(path, { cache: 'reload' })))

  // Hashed assets are content-addressed: reuse copies from older caches, download only new ones.
  await Promise.allSettled(PRECACHE_ASSETS.map(async (path) => {
    if (await cache.match(path)) return
    const previous = await caches.match(path)
    if (previous) {
      await cache.put(path, previous)
      return
    }
    await cache.add(path)
  }))
}

self.addEventListener('install', (event) => {
  if (IS_LOCAL_DEVELOPMENT) {
    self.skipWaiting()
    return
  }

  event.waitUntil(
    IS_VERSIONED
      ? precacheVersioned()
      : caches.open(APP_SHELL_CACHE).then((cache) => cache.addAll(APP_SHELL_ASSETS))
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys
        .filter((key) => IS_LOCAL_DEVELOPMENT || (key.startsWith(CACHE_PREFIX) && ![APP_SHELL_CACHE, RUNTIME_CACHE].includes(key)))
        .map((key) => caches.delete(key))
    ))
  )
  self.clients.claim()
})

function handleNavigation(request) {
  return fetch(request)
    .then((response) => {
      if (response.ok) putInCache(APP_SHELL_CACHE, request, response.clone())
      return response
    })
    .catch(async () => {
      // Fall back to the root page itself, never a redirecting HTML alias.
      const cached = await caches.match(request) || await caches.match('/')
      return cached || Response.error()
    })
}

async function cacheFirst(request) {
  const cached = await caches.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (response.ok) putInCache(RUNTIME_CACHE, request, response.clone())
  return response
}

async function staleWhileRevalidate(event) {
  const { request } = event
  const cached = await caches.match(request)
  const refresh = fetch(request)
    .then((response) => {
      if (response.ok) return putInCache(RUNTIME_CACHE, request, response.clone()).then(() => response)
      return response
    })
  if (cached) {
    event.waitUntil(refresh.catch(() => {}))
    return cached
  }
  return refresh
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)

  if (request.method !== 'GET') {
    return
  }

  if (IS_LOCAL_DEVELOPMENT || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) {
    return
  }

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request))
    return
  }

  if (!IS_VERSIONED || isHashedAsset(url)) {
    // Hashed /assets never change under the same URL, so the cached copy is always right.
    event.respondWith(cacheFirst(request))
    return
  }

  // Manifest, favicons, llms.txt and other unhashed files: answer fast, refresh in the background.
  event.respondWith(staleWhileRevalidate(event))
})
