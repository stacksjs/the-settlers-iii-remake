const CACHE_NAME = 'settlers-iii-remake-v8'
const PRECACHE_URLS = [
  '/manifest.webmanifest',
  '/images/app-icon-128.png',
  '/images/logo-512.png',
  '/images/logo-helm.webp',
  '/images/hud-hd/panel-768.webp',
  '/images/hud-hd/minimap-768.webp',
  '/images/hud-hd/slate-bg.jpg',
  '/images/advisors/roman-herald.webp',
  '/images/advisors/egyptian-herald.webp',
  '/images/advisors/asian-herald.webp',
  '/images/advisors/amazon-herald.webp',
  '/images/atlas/atlas-index.packed.json',
  '/images/atlas/sprites.a5ad42b28804359ce81f21dc39bada46f61bd55a26944e3f9fa9aa1e15915a83.webp',
  '/assets/settlers-original/castle.png',
  '/assets/settlers-original/woodcutter.png',
  '/assets/settlers-original/sawmill.png',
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
    || pathname.startsWith('/audio/voices/')
    || pathname.startsWith('/audio/herald/')
    || pathname.startsWith('/audio/sfx/')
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
