import type { WebviewAgentModule } from '@stacksjs/desktop-build'

function parseProbeUrl(raw: string | null): URL | null {
  if (!raw) return null
  const trimmed = raw.trim().replace(/\/+$/u, '')
  if (!trimmed || trimmed.length > 256) return null
  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    if (parsed.username || parsed.password) return null
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/gu, '')
    if (!host || host.startsWith('169.254.') || host.startsWith('fe80:') || host.startsWith('::ffff:169.254.') || host === 'metadata.google.internal') return null
    return parsed
  }
  catch {
    return null
  }
}

async function probeServer(raw: string | null): Promise<Response> {
  const headers = { 'Cache-Control': 'no-store' }
  const target = parseProbeUrl(raw)
  if (!target) {
    return Response.json({ ok: false, error: 'Enter a valid http:// or https:// server address.' }, { status: 400, headers })
  }
  const base = `${target.origin}${target.pathname.replace(/\/+$/u, '')}`
  const started = performance.now()
  try {
    const res = await fetch(`${base}/multiplayer`, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(4000),
      headers: { Accept: 'text/html,application/json' },
    })
    const latencyMs = Math.max(1, Math.round(performance.now() - started))
    if (res.status >= 500) {
      return Response.json({ ok: false, status: res.status, latencyMs, error: `Server returned HTTP ${res.status}.` }, { headers })
    }
    return Response.json({ ok: true, origin: base, status: res.status, latencyMs }, { headers })
  }
  catch (error) {
    const latencyMs = Math.max(1, Math.round(performance.now() - started))
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    return Response.json({
      ok: false,
      latencyMs,
      error: timedOut
        ? `Timed out reaching ${base}. Check your connection or server address.`
        : `Could not reach ${base}. Make sure the server is running or play offline.`,
    }, { headers })
  }
}

/**
 * Local loopback agent for the installed desktop application.
 * Serves desktop health metadata and pre-flight multiplayer server probes; all
 * game views, scripts, sprites, and sounds are embedded directly in the
 * compiled executable and answered by the runtime.
 */
export default {
  async fetch(request, context) {
    const url = new URL(request.url)
    if (url.pathname === '/api/desktop/health') {
      return Response.json({
        ok: true,
        app: context.appName,
        version: context.version,
        mode: 'desktop',
      }, { headers: { 'Cache-Control': 'no-store' } })
    }
    if (url.pathname === '/api/desktop/probe' && request.method === 'GET') {
      return probeServer(url.searchParams.get('url'))
    }
    if (url.pathname === '/api/voices/manifest' && request.method === 'GET') {
      try {
        const res = await fetch(new URL('/audio/herald/manifest.json', url.origin))
        if (res.ok) {
          return new Response(await res.text(), {
            status: 200,
            headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
          })
        }
      }
      catch { /* fallback to empty manifest below */ }
      return Response.json({ schema: 'settlers.voice-pack/v1', baseUrl: '/audio/herald/', cues: {} }, { headers: { 'Cache-Control': 'no-store' } })
    }
    if (url.pathname === '/api/highscores' && request.method === 'GET') {
      return Response.json({
        entries: [],
        summary: { totalEntries: 0, topScore: 0 },
        offline: true,
      }, { headers: { 'Cache-Control': 'no-store' } })
    }
    if (url.pathname === '/login' || url.pathname === '/register') {
      return Response.redirect(new URL('/multiplayer', url.origin), 302)
    }
    if (url.pathname === '/blog' || url.pathname === '/blog/feed.xml') {
      return Response.redirect(new URL('/credits', url.origin), 302)
    }
    if (url.pathname === '/daily' || url.pathname === '/kingdom' || url.pathname === '/workshop' || url.pathname === '/players') {
      const feature = url.pathname.slice(1)
      return Response.redirect(new URL(`/multiplayer?feature=${encodeURIComponent(feature)}`, url.origin), 302)
    }
  },
} satisfies WebviewAgentModule
