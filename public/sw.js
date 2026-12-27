const CACHE_NAME = 'settlers-iii-remake-v1'
const PRECACHE_URLS = [
  '/manifest.webmanifest',
  '/images/app-icon-128.png',
  '/images/logo-512.png',
  '/images/logo-helm.webp',
]

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(PRECACHE_URLS).catch(() => {}))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

function isStaticAsset(pathname) {
  return pathname.startsWith('/assets/settlers-original/')
    || pathname.startsWith('/images/')
    || pathname === '/manifest.webmanifest'
}

self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  // Never intercept API, realtime broadcast, or STX runtime requests.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/broadcast') || url.pathname.startsWith('/_stx')) return

  if (isStaticAsset(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async cache => {
        const hit = await cache.match(req)
        if (hit) return hit
        const response = await fetch(req)
        if (response.ok) void cache.put(req, response.clone())
        return response
      }),
    )
    return
  }

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(response => {
          if (response.ok) {
            const copy = response.clone()
            void caches.open(CACHE_NAME).then(cache => cache.put(req, copy))
          }
          return response
        })
        .catch(() => caches.match(req)),
    )
  }
})
