const CACHE_NAME = 'settlers-iii-remake-v22'
const PRECACHE_URLS = [
  '/offline.html',
  '/manifest.webmanifest',
  '/images/app-icon-128.png',
  '/images/logo-512.png',
  '/images/logo-helm.webp',
  '/images/cosmetics/streak-shield.webp',
  '/images/cosmetics/imperial-crate.webp',
  '/images/hud-hd/panel-768.webp',
  '/images/hud-hd/minimap-768.webp',
  '/images/hud-hd/slate-bg.jpg',
  '/images/cursors/s3-pointer.png',
  '/images/cursors/s3-build.png',
  '/images/cursors/s3-move.png',
  '/images/cursors/s3-attack.png',
  '/images/cursors/s3-invalid.png',
  '/images/advisors/roman-herald.webp',
  '/images/advisors/egyptian-herald.webp',
  '/images/advisors/asian-herald.webp',
  '/images/advisors/amazon-herald.webp',
  '/images/atlas/atlas-index.packed.json',
  '/images/atlas/sprites.a5ad42b28804359ce81f21dc39bada46f61bd55a26944e3f9fa9aa1e15915a83.webp',
  '/images/atlas/specialists-index.packed.json',
  '/images/atlas/specialists.webp',
  '/images/atlas/world-vfx-index.packed.json',
  '/images/atlas/world-vfx.webp',
  '/images/atlas/amazon-extras-index.packed.json',
  '/images/atlas/amazon-extras.webp',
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

function isPersonalizedPage(pathname) {
  return pathname === '/kingdom' || pathname.startsWith('/kingdom/')
    || pathname === '/daily' || pathname.startsWith('/daily/')
    || pathname === '/profile' || pathname.startsWith('/profile/')
    || pathname === '/players' || pathname.startsWith('/players/')
    || pathname === '/login' || pathname === '/register' || pathname === '/logout'
    || pathname === '/unsubscribe' || pathname === '/multiplayer'
    || pathname === '/watch' || pathname.startsWith('/watch/')
}

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'CLEAR_AUTH_CACHE') {
    event.waitUntil(
      caches.open(CACHE_NAME).then(async cache => {
        const keys = await cache.keys()
        await Promise.all(
          keys
            .filter(req => isPersonalizedPage(new URL(req.url).pathname))
            .map(req => cache.delete(req)),
        )
      }),
    )
  }
})

function isContentHashedAsset(pathname) {
  return /\.[a-f0-9]{16,}\.[a-z0-9]+$/i.test(pathname)
}

self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  // Never intercept API, realtime broadcast, or STX runtime requests.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/broadcast') || url.pathname.startsWith('/_stx')) return

  if (isStaticAsset(url.pathname)) {
    if (isContentHashedAsset(url.pathname)) {
      // Immutable content-hashed bundles use cache-first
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
    // Unhashed images & manifest use stale-while-revalidate so artwork updates reach players
    event.respondWith(
      caches.open(CACHE_NAME).then(async cache => {
        const hit = await cache.match(req)
        const networkPromise = fetch(req)
          .then(response => {
            if (response.ok) void cache.put(req, response.clone())
            return response
          })
          .catch(() => hit)
        return hit || networkPromise
      }),
    )
    return
  }

  if (req.mode === 'navigate') {
    if (isPersonalizedPage(url.pathname)) {
      event.respondWith(
        fetch(req).catch(() => caches.match('/offline.html')),
      )
      return
    }
    event.respondWith(
      fetch(req)
        .then(response => {
          if (response.ok) {
            const copy = response.clone()
            void caches.open(CACHE_NAME).then(cache => cache.put(req, copy))
          }
          return response
        })
        .catch(async () => (await caches.match(req)) || (await caches.match('/offline.html'))),
    )
  }
})

self.addEventListener('push', event => {
  const payload = (() => {
    try {
      return event.data ? event.data.json() : {}
    }
    catch {
      return { title: 'The Settlers III · Royal Herald', body: event.data?.text?.() || 'Your settlement awaits.' }
    }
  })()
  const title = payload.title || 'The Settlers III · Royal Herald'
  const url = payload.url || payload.data?.url || '/daily'
  const isRaid = String(payload.tag || payload.data?.type || '').includes('raid')
  const options = {
    body: payload.body || 'New news from the Daily Frontier or your Eternal Empire.',
    icon: isRaid ? '/images/cosmetics/streak-shield.webp' : '/images/app-icon-128.png',
    badge: '/images/app-icon-128.png',
    data: { url },
    tag: payload.tag || payload.data?.type || 'settlers-herald',
    renotify: true,
    vibrate: isRaid ? [120, 60, 120] : [60],
    actions: [
      { action: 'open', title: isRaid ? 'Defend Empire' : 'Open Frontier' },
      { action: 'dismiss', title: 'Dismiss' },
    ],
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  if (event.action === 'dismiss') return
  const targetUrl = (event.notification.data && event.notification.data.url) || '/daily'
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async clientList => {
      const sameOrigin = clientList.filter(c => {
        try { return 'focus' in c && new URL(c.url).origin === self.location.origin }
        catch { return false }
      })
      // Never hijack an active `/play` RTS match tab! Prefer non-`/play` tabs first.
      const safeTabs = sameOrigin.filter(c => !new URL(c.url).pathname.startsWith('/play'))
      const targetParsed = new URL(targetUrl, self.location.origin)
      const exactTab = safeTabs.find(c => {
        const u = new URL(c.url)
        return u.pathname === targetParsed.pathname && u.search === targetParsed.search
      })
      const chosen = exactTab || safeTabs[0]
      if (chosen) {
        try { chosen.postMessage({ type: 'HERALD_NAVIGATE', url: targetUrl }) } catch {}
        if (!exactTab && 'navigate' in chosen) {
          try { await chosen.navigate(targetUrl) } catch {}
        }
        return chosen.focus()
      }
      return self.clients.openWindow(targetUrl)
    }),
  )
})
