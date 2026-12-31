interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null

/** Registers the offline asset service worker and captures PWA install prompts safely. */
export function registerPwa(): void {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    deferredInstallPrompt = event as BeforeInstallPromptEvent
  })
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

export function canInstallPwa(): boolean {
  return deferredInstallPrompt !== null
}

export async function promptPwaInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredInstallPrompt) return 'unavailable'
  try {
    await deferredInstallPrompt.prompt()
    const choice = await deferredInstallPrompt.userChoice
    deferredInstallPrompt = null
    return choice.outcome
  }
  catch {
    return 'unavailable'
  }
}

export function isIosSafariNonStandalone(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false
  const ua = navigator.userAgent || ''
  const isIos = /iPad|iPhone|iPod/i.test(ua)
  const standalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true
    || window.matchMedia?.('(display-mode: standalone)').matches
  return isIos && !standalone
}
