/** Registers the offline asset service worker safely on HTTPS production origins. */
export function registerPwa(): void {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return
  if (!('serviceWorker' in navigator)) return
  if (window.location.protocol !== 'https:') return
  if (!document.querySelector('link[rel="manifest"]')) {
    const manifest = document.createElement('link')
    manifest.rel = 'manifest'
    manifest.href = '/manifest.webmanifest'
    document.head.appendChild(manifest)
  }
  void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {})
}
