import process from 'node:process'
import { decode } from '@stacksjs/ts-webp'

/** Read-only acceptance for this application's public front door after cutover. */
export async function verifyDeployment(base: string): Promise<{ path: string, status: number }[]> {
  const origin = new URL(base)
  const local = origin.hostname === '127.0.0.1' || origin.hostname === '[::1]'
  if ((origin.protocol !== 'https:' && !(local && origin.protocol === 'http:')) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash)
    throw new Error('Deployment URL must be a clean HTTPS origin (HTTP loopback is allowed for local acceptance)')

  const results: { path: string, status: number }[] = []
  for (const path of ['/', '/login', '/register', '/highscores', '/api/highscores', '/replays', '/api/guilds?limit=1', '/workshop', '/api/workshop/maps', '/players', '/api/players', '/credits', '/terms', '/privacy', '/blog', '/robots.txt', '/sitemap.xml', '/showcase/tutorial.webp', '/showcase/rival.webp', '/images/advisors/roman-herald.webp', '/images/og/settlers-home.jpg', '/play']) {
    const result = await fetch(new URL(path, origin), { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(10000) })
    results.push({ path, status: result.status })
    if (path === '/play') {
      const location = result.headers.get('location')
      const login = location ? new URL(location, origin) : null
      await result.body?.cancel()
      if (result.status !== 302 || login?.origin !== origin.origin || login.pathname !== '/login' || login.searchParams.get('next') !== '/play')
        throw new Error('Signed-out /play must redirect to this deployment\'s sign-in page and retain /play as the next destination')
      continue
    }
    if (result.status !== 200) {
      await result.body?.cancel()
      throw new Error(`${path} returned ${result.status}`)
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
    if (path === '/robots.txt' || path === '/sitemap.xml') {
      const text = await result.text()
      if (path === '/robots.txt' && !text.includes('Sitemap:'))
        throw new Error('/robots.txt is missing Sitemap declaration')
      if (path === '/sitemap.xml' && !text.includes('<urlset'))
        throw new Error('/sitemap.xml is missing <urlset>')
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
    const html = await result.text()
    if (!result.headers.get('content-type')?.startsWith('text/html')) throw new Error(`${path} is not an HTML page`)
    if (path === '/') {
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
