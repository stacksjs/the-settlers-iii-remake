import { hydrateNativeAuthToken, setEngagementApiBaseUrl } from '../game/engagement-client'

const ALLOWED_NATIVE_ROUTES = new Set([
  '/',
  '/daily',
  '/kingdom',
  '/highscores',
  '/multiplayer',
  '/workshop',
  '/replays',
  '/economy',
  '/campaigns',
  '/settings',
])

/**
 * Maps `settlers3://` custom scheme links and `https://settlers-remake.app/...`
 * Apple Universal Links to an internal STX native route, returning `null` for
 * unrecognized or unsafe URLs.
 */
export function resolveNativeDeepLink(rawUrl: string): string | null {
  const trimmed = String(rawUrl || '').trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    let routePath = ''
    if (parsed.protocol === 'settlers3:') {
      const hostSeg = parsed.hostname ? `/${parsed.hostname}` : ''
      const pathSeg = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : ''
      routePath = `${hostSeg}${pathSeg}`.replace(/\/+/g, '/').replace(/\/$/, '') || '/'
    }
    else if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && (parsed.hostname === 'settlers-remake.app' || parsed.hostname === 'www.settlers-remake.app')) {
      routePath = parsed.pathname.replace(/\/+/g, '/').replace(/\/$/, '') || '/'
    }
    else {
      return null
    }
    if (routePath === '/play') return '/'
    if (routePath.startsWith('/players')) return '/highscores'
    if (routePath === '/watch') return '/multiplayer'
    if (!ALLOWED_NATIVE_ROUTES.has(routePath)) return null
    const qs = parsed.search || ''
    return `${routePath}${qs}`
  }
  catch {
    return null
  }
}

interface CraftLinkingBridge {
  getInitialURL?: () => Promise<string | null> | string | null
  addEventListener?: (event: string, listener: (payload: string | { url?: string }) => void) => (() => void) | void
}

function dispatchDeepLink(raw: string | { url?: string } | null | undefined): void {
  const url = typeof raw === 'string' ? raw : raw?.url
  if (!url) return
  const target = resolveNativeDeepLink(url)
  if (!target) return
  const nav = (globalThis as { navigate?: (path: string) => void }).navigate
  if (typeof nav === 'function') {
    try { nav(target) } catch { /* ignore */ }
  }
}

/**
 * Standalone native application entry for macOS, iOS, and Android hosts
 * compiled through `buddy build:native`. Runs completely offline using the
 * shared TypeScript Settlers simulation and STX native HUD without a WebView.
 */
export default function bootNativeSettlers() {
  setEngagementApiBaseUrl('https://settlers-remake.app')
  void hydrateNativeAuthToken()

  const linking = (globalThis as { craft?: { linking?: CraftLinkingBridge } }).craft?.linking
  if (linking) {
    try {
      void Promise.resolve(linking.getInitialURL?.()).then(dispatchDeepLink).catch(() => {})
      linking.addEventListener?.('url', dispatchDeepLink)
    }
    catch { /* ignore linking setup errors in headless tests */ }
  }

  return {
    app: 'The Settlers III Remake',
    renderer: 'native',
    offline: true,
    webView: false,
  }
}
