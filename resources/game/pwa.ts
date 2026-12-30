/** Registers the offline asset service worker safely on HTTPS and localhost origins. */
export function registerPwa(): void {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return
  if (!('serviceWorker' in navigator)) return
  const host = window.location.hostname
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '[::1]'
  if (window.location.protocol !== 'https:' && !isLocal) return
  if (!document.querySelector('link[rel="manifest"]')) {
    const manifest = document.createElement('link')
    manifest.rel = 'manifest'
    manifest.href = '/manifest.webmanifest'
    document.head.appendChild(manifest)
  }
  void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {})
}
