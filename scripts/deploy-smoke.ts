import process from 'node:process'
import { decode } from '@stacksjs/ts-webp'

/** Read-only acceptance for this application's public front door after cutover. */
export async function verifyDeployment(base: string): Promise<{ path: string, status: number }[]> {
  const origin = new URL(base)
  const local = origin.hostname === '127.0.0.1' || origin.hostname === '[::1]'
  if ((origin.protocol !== 'https:' && !(local && origin.protocol === 'http:')) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash)
    throw new Error('Deployment URL must be a clean HTTPS origin (HTTP loopback is allowed for local acceptance)')

  const results: { path: string, status: number }[] = []
  for (const path of [
    '/',
    '/menu',
    '/api/health',
    '/api/readiness',
    '/api/pulse',
    '/api/voices/manifest',
    '/audio/herald/herald.roman.timber.mp3',
    '/manifest.webmanifest',
    '/sw.js',
    '/.well-known/security.txt',
    '/.well-known/apple-app-site-association',
    '/.well-known/assetlinks.json',
    '/login',
    '/register',
    '/highscores',
    '/api/highscores',
    '/api/og/daily/2026-01-01',
    '/api/feeds/daily.xml',
    '/api/spectate/live',
    '/api/workshop/collections',
    '/api/engagement/daily-puzzle',
    '/replays',
    '/api/guilds?limit=1',
    '/workshop',
    '/api/workshop/maps',
    '/players',
    '/api/players',
    '/credits',
    '/terms',
    '/privacy',
    '/blog',
    '/robots.txt',
    '/sitemap.xml',
    '/showcase/tutorial.webp',
    '/showcase/tutorial@2x.webp',
    '/showcase/rival.webp',
    '/showcase/rival@2x.webp',
    '/showcase/settlement@2x.webp',
    '/images/logo-heads.webp',
    '/images/logo-helm.webp',
    '/images/apple-touch-icon.png',
    '/images/app-icon-192.png',
    '/images/icon-maskable-512.png',
    '/images/favicon-32x32.png',
    '/images/favicon-64x64.png',
    '/images/hud-hd/slate-bg.webp',
    '/images/advisors/roman-herald.webp',
    '/images/og/settlers-home.jpg',
    '/play',
    '/multiplayer?join=ABCDE',
    '/api/hello',
    '/api/products',
    '/nonexistent-smoke-check-404',
  ]) {
    const result = await fetch(new URL(path, origin), { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(10000) })
    results.push({ path, status: result.status })
    if (path === '/play' || path === '/multiplayer?join=ABCDE') {
      const location = result.headers.get('location')
      const login = location ? new URL(location, origin) : null
      await result.body?.cancel()
      if (result.status !== 302 || login?.origin !== origin.origin || login.pathname !== '/login' || login.searchParams.get('next') !== path)
        throw new Error(`Signed-out ${path} must redirect to this deployment's sign-in page and retain ${path} as the next destination`)
      continue
    }
    if (path === '/api/hello' || path === '/api/products') {
      await result.body?.cancel()
      if (result.status !== 404)
        throw new Error(`Disabled/unused endpoint ${path} must return 404 in production (got ${result.status})`)
      continue
    }
    if (path === '/nonexistent-smoke-check-404') {
      const contentType = result.headers.get('content-type') ?? ''
      await result.body?.cancel()
      if (result.status !== 404 || !contentType.includes('text/html'))
        throw new Error(`Unknown route must serve custom HTML 404 (got ${result.status}, ${contentType})`)
      continue
    }
    if (result.status !== 200) {
      await result.body?.cancel()
      throw new Error(`${path} returned ${result.status}`)
    }
    if (path === '/api/health') {
      const body = await result.json() as { ok?: boolean, status?: string, services?: Array<{ name?: string, status?: string }> }
      const dbService = body.services?.find(s => s.name === 'database')
      const healthy = body.ok === true || (body.status === 'ok' && (!dbService || dbService.status === 'healthy'))
      if (!healthy)
        throw new Error(`/api/health did not report healthy status: ${JSON.stringify(body)}`)
      continue
    }
    if (path === '/api/readiness') {
      const body = await result.json() as { ok?: boolean, status?: string, database?: string, voices?: { cueCount?: number } }
      if (!body.ok || body.status !== 'healthy' || body.database !== 'ok' || (body.voices?.cueCount ?? 0) < 36)
        throw new Error(`/api/readiness did not report healthy game readiness: ${JSON.stringify(body)}`)
      continue
    }
    if (path === '/api/pulse') {
      const body = await result.json() as { openRooms?: number, activeMatches?: number }
      if (typeof body.openRooms !== 'number' || typeof body.activeMatches !== 'number')
        throw new Error('/api/pulse did not return valid live room counts')
      continue
    }
    if (path === '/api/voices/manifest') {
      const body = await result.json() as { baseUrl?: string, cues?: Record<string, unknown> }
      if (body.baseUrl !== '/audio/herald/' || Object.keys(body.cues ?? {}).length < 36)
        throw new Error('/api/voices/manifest did not serve all 36 studio voice cues')
      continue
    }
    if (path.endsWith('.mp3')) {
      const bytes = new Uint8Array(await result.arrayBuffer())
      if (!result.headers.get('content-type')?.includes('audio/mpeg') || bytes.length < 50_000)
        throw new Error(`${path} is not a valid studio MP3 (${bytes.length} bytes)`)
      continue
    }
    if (path === '/manifest.webmanifest') {
      const body = await result.json() as { name?: string, icons?: unknown[] }
      if (!body.name || !Array.isArray(body.icons) || body.icons.length === 0)
        throw new Error('/manifest.webmanifest is missing PWA name or icons')
      continue
    }
    if (path === '/sw.js') {
      const text = await result.text()
      if (!result.headers.get('content-type')?.includes('javascript') || !text.includes('CACHE_NAME'))
        throw new Error('/sw.js is missing service worker cache config')
      continue
    }
    if (path === '/api/highscores') {
      const body = await result.json() as { entries?: unknown[], summary?: { totalEntries?: number } }
      if (!Array.isArray(body.entries) || typeof body.summary?.totalEntries !== 'number')
        throw new Error('/api/highscores did not return a valid leaderboard payload')
      continue
    }
    if (path === '/api/guilds?limit=1') {
      const body = await result.json() as { guilds?: unknown[] }
      if (!Array.isArray(body.guilds))
        throw new Error('/api/guilds?limit=1 did not return a valid guild standings payload')
      continue
    }
    if (path === '/api/players') {
      const body = await result.json() as { players?: unknown[], total?: number }
      if (!Array.isArray(body.players) || typeof body.total !== 'number')
        throw new Error('/api/players did not return a valid commander directory payload')
      continue
    }
    if (path === '/api/workshop/maps') {
      const body = await result.json() as { maps?: unknown[], total?: number }
      if (!Array.isArray(body.maps) || typeof body.total !== 'number')
        throw new Error('/api/workshop/maps did not return a valid workshop payload')
      continue
    }
    if (path.startsWith('/api/og/')) {
      const svg = await result.text()
      const csp = result.headers.get('content-security-policy') ?? ''
      if (!svg.includes('<svg') || !csp.includes('sandbox'))
        throw new Error(`${path} must serve sandboxed SVG`)
      continue
    }
    if (path.startsWith('/api/feeds/')) {
      const xml = await result.text()
      if (!xml.includes('<rss version="2.0">'))
        throw new Error(`${path} must serve valid RSS 2.0 XML`)
      continue
    }
    if (path === '/api/spectate/live') {
      const body = await result.json() as { matches?: unknown[], total?: number }
      if (!Array.isArray(body.matches) || typeof body.total !== 'number')
        throw new Error('/api/spectate/live did not return a valid live matches payload')
      continue
    }
    if (path === '/api/workshop/collections') {
      const body = await result.json() as { collections?: unknown[] }
      if (!Array.isArray(body.collections) || body.collections.length === 0)
        throw new Error('/api/workshop/collections did not return curated collections')
      continue
    }
    if (path === '/api/engagement/daily-puzzle') {
      const body = await result.json() as { dateKey?: string, puzzle?: { title?: string } }
      if (!body.dateKey || !body.puzzle?.title)
        throw new Error('/api/engagement/daily-puzzle did not return a valid daily puzzle')
      continue
    }
    if (path === '/robots.txt' || path === '/sitemap.xml') {
      const text = await result.text()
      if (path === '/robots.txt' && !text.includes('Sitemap:'))
        throw new Error('/robots.txt is missing Sitemap declaration')
      if (path === '/sitemap.xml' && (!text.includes('<urlset') || !text.includes('/menu')))
        throw new Error('/sitemap.xml is missing <urlset> or /menu entry')
      continue
    }
    if (path === '/.well-known/security.txt') {
      const text = await result.text()
      if (!text.includes('Contact:'))
        throw new Error('/.well-known/security.txt is missing Contact directive')
      continue
    }
    if (path === '/.well-known/apple-app-site-association') {
      const body = await result.json() as { applinks?: { details?: unknown[] } }
      if (!Array.isArray(body?.applinks?.details) || body.applinks.details.length === 0)
        throw new Error('/.well-known/apple-app-site-association is missing applinks details')
      continue
    }
    if (path === '/.well-known/assetlinks.json') {
      const body = await result.json() as unknown
      if (!Array.isArray(body))
        throw new Error('/.well-known/assetlinks.json must return a JSON array')
      continue
    }
    if (path.startsWith('/showcase/') || path.endsWith('.webp')) {
      const bytes = new Uint8Array(await result.arrayBuffer())
      if (!result.headers.get('content-type')?.startsWith('image/webp'))
        throw new Error(`${path} is not a WebP image`)
      try { decode(bytes) }
      catch { throw new Error(`${path} is not a decodable WebP image`) }
      continue
    }
    if (path.endsWith('.jpg')) {
      const bytes = new Uint8Array(await result.arrayBuffer())
      if (!result.headers.get('content-type')?.startsWith('image/jpeg') || bytes.length < 1024)
        throw new Error(`${path} is not a valid JPEG image`)
      continue
    }
    if (path.endsWith('.png')) {
      const bytes = new Uint8Array(await result.arrayBuffer())
      const isPng = bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47
      if (!result.headers.get('content-type')?.startsWith('image/png') || !isPng)
        throw new Error(`${path} is not a valid PNG image`)
      continue
    }
    const html = await result.text()
    if (!result.headers.get('content-type')?.startsWith('text/html')) throw new Error(`${path} is not an HTML page`)
    if (path === '/') {
      if (origin.protocol === 'https:') {
        if (!result.headers.get('strict-transport-security')?.includes('max-age='))
          throw new Error('Home page is missing Strict-Transport-Security header')
        if (result.headers.get('x-content-type-options') !== 'nosniff')
          throw new Error('Home page is missing X-Content-Type-Options: nosniff')
        if (result.headers.get('x-frame-options') !== 'SAMEORIGIN')
          throw new Error('Home page is missing X-Frame-Options: SAMEORIGIN')
        if (!result.headers.get('referrer-policy'))
          throw new Error('Home page is missing Referrer-Policy header')
        if (!result.headers.get('content-security-policy'))
          throw new Error('Home page is missing Content-Security-Policy header')
      }
      if (!html.includes('<title>The Settlers III Remake</title>') || !html.includes('id="demo-map"') || !html.includes('Blue Byte') || !html.includes('Ubisoft') || !html.includes('/credits'))
        throw new Error('Home page identity, guest demo or original-game credit is missing')

      // Verify every /_stx/ stylesheet and script bundle referenced by the live HTML
      // resolves with HTTP 200 and the expected MIME type (catches stale CDN HTML caches).
      const assets = Array.from(new Set(html.match(/\/_stx\/[A-Za-z0-9._-]+\.(?:css|js)/g) ?? []))
      for (const asset of assets) {
        const assetRes = await fetch(new URL(asset, origin), { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(10000) })
        await assetRes.body?.cancel()
        results.push({ path: asset, status: assetRes.status })
        const contentType = assetRes.headers.get('content-type') ?? ''
        if (assetRes.status !== 200)
          throw new Error(`Referenced STX asset ${asset} returned HTTP ${assetRes.status} (stale CDN HTML cache?)`)
        if (asset.endsWith('.css') && !contentType.includes('text/css'))
          throw new Error(`Referenced stylesheet ${asset} served unexpected Content-Type: ${contentType}`)
        if (asset.endsWith('.js') && !contentType.includes('javascript'))
          throw new Error(`Referenced script ${asset} served unexpected Content-Type: ${contentType}`)
      }
    }
  }
  return results
}

if (import.meta.main) {
  if (!process.argv[2]) throw new Error('Provide the public deployment origin: bun scripts/deploy-smoke.ts https://example.test')
  console.log(JSON.stringify({ checks: await verifyDeployment(process.argv[2]) }, null, 2))
}
