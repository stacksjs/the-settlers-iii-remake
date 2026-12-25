import type { DesktopConfig } from '@stacksjs/types'

/**
 * **Desktop Application Configuration**
 *
 * Packages The Settlers III Remake as a self-contained native desktop app
 * (`./buddy build:desktop`) with a local loopback agent and Craft web view
 * window so the game plays offline with full original sprites, audio, saves,
 * campaigns, and map editor installed directly on this machine.
 */
export default {
  macos: {
    appName: 'The Settlers III Remake',
    bundleId: 'org.stacksjs.the-settlers-iii-remake',
    standalone: true,
    audio: true,
    notifications: true,
    permissions: {
      network: false,
    },
    nativeScreens: {
      '/': 'Game',
    },
    nativeApp: 'resources/native/app.ts',
    assets: {
      'app-icon-128.png': 'public/images/app-icon-128.png',
      'logo-512.png': 'public/images/logo-512.png',
    },
    minimumSystemVersion: '13.0',
    category: 'public.app-category.strategy-games',
    icon: 'public/images/app-icon.png',
  },
  webview: {
    appName: 'The Settlers III Remake',
    appId: 'org.stacksjs.the-settlers-iii-remake',
    description: 'The Settlers III Remake — settlement strategy game built with Stacks, stx, and Craft',
    publisher: 'Stacks.js',
    homepage: 'https://settlers.stacksjs.com',
    icon: 'public/images/app-icon.png',
    window: {
      title: 'The Settlers III Remake',
      width: 1280,
      height: 800,
      darkMode: true,
    },
    agent: {
      entry: 'app/Desktop/Agent.ts',
      views: 'resources/desktop',
    },
    macos: {
      category: 'public.app-category.strategy-games',
      minimumSystemVersion: '13.0',
    },
  },
} satisfies DesktopConfig
