import type { MobileConfig } from '@stacksjs/types'

export default {
  nativeAssets: {
    'images/app-icon-128.png': 'public/images/app-icon-128.png',
    'images/logo-512.png': 'public/images/logo-512.png',
  },
  ios: {
    appName: 'The Settlers III Remake',
    bundleId: 'org.stacksjs.the-settlers-iii-remake',
    version: '1.0.0',
    buildNumber: '1',
    deploymentTarget: '16.0',
    renderer: 'native',
    nativeScreens: {
      '/': 'Game',
    },
    nativeApp: 'resources/native/app.ts',
    darkMode: true,
    backgroundColor: '#0c0a09',
    orientations: ['landscape-left', 'landscape-right', 'portrait'],
    capabilities: {
      haptics: true,
      share: true,
      secureStorage: true,
      clipboard: true,
      localDatabase: true,
      screenCapture: true,
    },
  },
  android: {
    appName: 'The Settlers III Remake',
    packageName: 'org.stacksjs.the_settlers_iii_remake',
    version: '1.0.0',
    versionCode: 1,
    renderer: 'native',
    nativeScreens: {
      '/': 'Game',
    },
    nativeApp: 'resources/native/app.ts',
    darkMode: true,
    backgroundColor: '#0c0a09',
    capabilities: {
      haptics: true,
      share: true,
      secureStorage: true,
      clipboard: true,
      localDatabase: true,
    },
  },
} satisfies MobileConfig
