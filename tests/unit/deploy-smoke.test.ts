import { expect, test } from 'bun:test'
import { verifyDeployment } from '../../scripts/deploy-smoke'

const home = '<title>The Settlers III Remake</title><canvas id="demo-map"></canvas><footer>Blue Byte and Ubisoft <a href="/credits">Credits</a></footer>'
// A one-pixel red VP8L image, independently decoded by macOS ImageIO as 1x1.
const image = Buffer.from('UklGRhwAAABXRUJQVlA4TA8AAAAvAAAAAAcQ/Y/+hysi+h8A', 'base64')

const jpeg = new Uint8Array(2048)
const samplePng = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, ...new Uint8Array(24)])
const mp3 = new Uint8Array(64_000)
const sampleCues = Object.fromEntries(Array.from({ length: 36 }, (_, i) => [`cue.${i}`, { files: { mp3: `cue.${i}.mp3` } }]))

function response(path: string, search = ''): Response {
  if (path === '/play') return new Response(null, { status: 302, headers: { location: '/login?next=%2Fplay' } })
  if (path === '/multiplayer') return new Response(null, { status: 302, headers: { location: `/login?next=${encodeURIComponent(path + search)}` } })
  if (path === '/api/hello' || path === '/api/products') return new Response('Not found', { status: 404 })
  if (path === '/nonexistent-smoke-check-404') return new Response('<title>404</title>', { status: 404, headers: { 'content-type': 'text/html' } })
  if (path === '/api/health') return Response.json({ status: 'ok', services: [{ name: 'database', status: 'healthy' }, { name: 'cache', status: 'healthy' }] })
  if (path === '/api/readiness') return Response.json({ ok: true, status: 'healthy', database: 'ok', voices: { ready: true, cueCount: 36 } })
  if (path === '/api/pulse') return Response.json({ openRooms: 0, activeMatches: 0, spectatable: 0, totalRooms: 0 })
  if (path === '/api/voices/manifest') return Response.json({ baseUrl: '/audio/herald/', cues: sampleCues })
  if (path.endsWith('.mp3')) return new Response(mp3, { headers: { 'content-type': 'audio/mpeg' } })
  if (path === '/manifest.webmanifest') return Response.json({ name: 'The Settlers III Remake', icons: [{ src: '/images/logo-512.png' }] })
  if (path === '/sw.js') return new Response('const CACHE_NAME = "settlers-iii-remake-v4"', { headers: { 'content-type': 'application/javascript' } })
  if (path === '/api/highscores') return Response.json({ entries: [], summary: { totalEntries: 0 } })
  if (path === '/api/guilds') return Response.json({ guilds: [] })
  if (path === '/api/players') return Response.json({ players: [], total: 0 })
  if (path === '/api/workshop/maps') return Response.json({ maps: [], total: 0 })
  if (path === '/robots.txt') return new Response('User-agent: *\nSitemap: https://example.test/sitemap.xml\n', { headers: { 'content-type': 'text/plain' } })
  if (path === '/sitemap.xml') return new Response('<?xml version="1.0"?><urlset><url><loc>https://example.test/menu</loc></url></urlset>', { headers: { 'content-type': 'application/xml' } })
  if (path === '/.well-known/security.txt') return new Response('Contact: mailto:security@example.test\n', { headers: { 'content-type': 'text/plain' } })
  if (path === '/.well-known/apple-app-site-association') return Response.json({ applinks: { apps: [], details: [{ appIDs: ['TEAM.app'], components: [{ '/': '/daily' }] }] } })
  if (path === '/.well-known/assetlinks.json') return Response.json([])
  if (path.startsWith('/api/og/')) return new Response('<svg xmlns="http://www.w3.org/2000/svg"></svg>', { headers: { 'content-type': 'image/svg+xml', 'content-security-policy': "default-src 'none'; sandbox" } })
  if (path.startsWith('/api/feeds/')) return new Response('<rss version="2.0"><channel></channel></rss>', { headers: { 'content-type': 'application/rss+xml' } })
  if (path === '/api/spectate/live') return Response.json({ matches: [], total: 0 })
  if (path === '/api/workshop/collections') return Response.json({ collections: [{ id: 'featured', title: 'Featured' }] })
  if (path === '/api/engagement/daily-puzzle') return Response.json({ dateKey: '2026-01-01', puzzle: { title: 'Sample Puzzle' } })
  if (path.startsWith('/showcase/') || path.endsWith('.webp')) return new Response(image, { headers: { 'content-type': 'image/webp' } })
  if (path.endsWith('.jpg')) return new Response(jpeg, { headers: { 'content-type': 'image/jpeg' } })
  if (path.endsWith('.png')) return new Response(samplePng, { headers: { 'content-type': 'image/png' } })
  return new Response(path === '/' ? home : '<title>The Settlers III Remake</title>', { headers: { 'content-type': 'text/html' } })
}

async function check(overrides: Record<string, () => Response> = {}): Promise<Awaited<ReturnType<typeof verifyDeployment>>> {
  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch(request) {
    const url = new URL(request.url)
    return overrides[url.pathname]?.() ?? response(url.pathname, url.search)
  } })
  try { return await verifyDeployment(server.url.href) }
  finally { server.stop(true) }
}

test('deployment smoke checks public pages, health/voices/PWA, showcase images, and disabled legacy routes over real HTTP', async () => {
  const checked = (await check()).map(result => result.path)
  expect(checked).toContain('/')
  expect(checked).toContain('/api/health')
  expect(checked).toContain('/api/readiness')
  expect(checked).toContain('/api/voices/manifest')
  expect(checked).toContain('/audio/herald/herald.roman.timber.mp3')
  expect(checked).toContain('/manifest.webmanifest')
  expect(checked).toContain('/images/logo-heads.webp')
  expect(checked).toContain('/images/logo-helm.webp')
  expect(checked).toContain('/images/apple-touch-icon.png')
  expect(checked).toContain('/images/app-icon-192.png')
  expect(checked).toContain('/images/icon-maskable-512.png')
  expect(checked).toContain('/images/favicon-64x64.png')
  expect(checked).toContain('/images/hud-hd/slate-bg.webp')
  expect(checked).toContain('/showcase/settlement@2x.webp')
  expect(checked).toContain('/sw.js')
  expect(checked).toContain('/play')
  expect(checked).toContain('/multiplayer?join=ABCDE')
  expect(checked).toContain('/api/hello')
  expect(checked).toContain('/api/products')
})

test('unhealthy /api/health, degraded /api/readiness, or leaked /api/products fails deployment smoke', async () => {
  await expect(check({ '/api/health': () => Response.json({ status: 'degraded' }, { status: 503 }) })).rejects.toThrow('/api/health returned 503')
  await expect(check({ '/api/readiness': () => Response.json({ ok: false, status: 'degraded', database: 'error' }, { status: 503 }) })).rejects.toThrow('/api/readiness returned 503')
  await expect(check({ '/api/products': () => new Response('error', { status: 500 }) })).rejects.toThrow('Disabled/unused endpoint /api/products must return 404')
})

test('an unrelated page returning 200 does not qualify the deployment', async () => {
  await expect(check({ '/': () => new Response('<title>Welcome</title>', { headers: { 'content-type': 'text/html' } }) })).rejects.toThrow('Home page identity')
})

test('missing public routes and malformed showcase images fail deployment smoke', async () => {
  await expect(check({ '/credits': () => new Response('Not found', { status: 404 }) })).rejects.toThrow('/credits returned 404')
  await expect(check({ '/showcase/tutorial.webp': () => new Response('Not an image', { headers: { 'content-type': 'image/webp' } }) })).rejects.toThrow('/showcase/tutorial.webp is not a decodable WebP image')
  await expect(check({ '/showcase/tutorial.webp': () => new Response(image.subarray(0, 12), { headers: { 'content-type': 'image/webp' } }) })).rejects.toThrow('/showcase/tutorial.webp is not a decodable WebP image')
})

test('a public game or a redirect outside the expected sign-in gate fails deployment smoke', async () => {
  await expect(check({ '/play': () => new Response('Game') })).rejects.toThrow('Signed-out /play')
  await expect(check({ '/play': () => new Response(null, { status: 302, headers: { location: 'https://example.test/login?next=/play' } }) })).rejects.toThrow('Signed-out /play')
  await expect(check({ '/play': () => new Response(null, { status: 302, headers: { location: '/login' } }) })).rejects.toThrow('Signed-out /play')
})

test('public deployment smoke requires a clean HTTPS origin', async () => {
  for (const base of ['http://example.test', 'https://user:secret@example.test', 'https://example.test/play']) {
    await expect(verifyDeployment(base)).rejects.toThrow('Deployment URL')
  }
})

test('stale CDN HTML referencing missing or mistyped /_stx/ bundles fails deployment smoke', async () => {
  const staleHtml = `${home}<link rel="stylesheet" href="/_stx/css.deadbeef.css"><script src="/_stx/modules.deadbeef.js"></script>`
  await expect(check({
    '/': () => new Response(staleHtml, { headers: { 'content-type': 'text/html' } }),
    '/_stx/css.deadbeef.css': () => new Response('Not Found', { status: 404, headers: { 'content-type': 'application/octet-stream' } }),
  })).rejects.toThrow('Referenced STX asset /_stx/css.deadbeef.css returned HTTP 404')

  await expect(check({
    '/': () => new Response(staleHtml, { headers: { 'content-type': 'text/html' } }),
    '/_stx/css.deadbeef.css': () => new Response('body{}', { status: 200, headers: { 'content-type': 'application/octet-stream' } }),
  })).rejects.toThrow('unexpected Content-Type')
})
