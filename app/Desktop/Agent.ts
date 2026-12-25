import type { WebviewAgentModule } from '@stacksjs/desktop-build'

/**
 * Local loopback agent for the installed desktop application.
 * Serves desktop health metadata; all game views, scripts, sprites, and sounds
 * are embedded directly in the compiled executable and answered by the runtime.
 */
export default {
  fetch(request, context) {
    const { pathname } = new URL(request.url)
    if (pathname === '/api/desktop/health') {
      return Response.json({
        ok: true,
        app: context.appName,
        version: context.version,
        mode: 'desktop',
      })
    }
  },
} satisfies WebviewAgentModule
