import { setEngagementApiBaseUrl } from '../game/engagement-client'

/**
 * Standalone native application entry for macOS, iOS, and Android hosts
 * compiled through `buddy build:native`. Runs completely offline using the
 * shared TypeScript Settlers simulation and STX native HUD without a WebView.
 */
export default function bootNativeSettlers() {
  setEngagementApiBaseUrl('https://settlers-remake.app')
  return {
    app: 'The Settlers III Remake',
    renderer: 'native',
    offline: true,
    webView: false,
  }
}
