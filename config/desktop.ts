import type { DesktopConfig } from '@stacksjs/types'
import process from 'node:process'
import pkg from '../package.json'

const envVars = typeof Bun !== 'undefined' ? Bun.env : process.env

const nativeScreens = {
  '/': 'Game',
  '/economy': 'Economy',
  '/campaigns': 'Campaigns',
  '/daily': 'Daily',
  '/kingdom': 'Kingdom',
  '/multiplayer': 'Multiplayer',
  '/replays': 'Replays',
  '/workshop': 'Workshop',
  '/highscores': 'Highscores',
  '/settings': 'Settings',
} as const

/**
 * **Desktop Application Configuration**
 *
 * Packages The Settlers III Remake as a standalone native macOS app
 * (`./buddy build:desktop --native` / `./buddy build:native --target macos`)
 * driven by shared STX screens and the deterministic TypeScript simulation
 * with zero WebViews, alongside the optional Craft loopback webview desktop
 * target for original sprite/audio playthroughs.
 */
export default {
  macos: {
    appName: 'The Settlers III Remake',
    bundleId: envVars.APPLE_BUNDLE_ID || 'org.stacksjs.the-settlers-iii-remake',
    teamId: envVars.APPLE_TEAM_ID || '3JJRNQW6B7',
    version: envVars.MACOS_APP_VERSION || pkg.version,
    buildNumber: envVars.APPLE_BUILD_NUMBER || '1',
    standalone: true,
    sandbox: true,
    audio: true,
    notifications: true,
    permissions: {
      network: true,
    },
    nativeScreens,
    nativeApp: 'resources/native/app.ts',
    urlSchemes: ['settlers3'],
    window: {
      width: 1180,
      height: 760,
      minWidth: 860,
      minHeight: 560,
    },
    assets: {
      'app-icon-128.png': 'public/images/app-icon-128.png',
      'app-icon-192.png': 'public/images/app-icon-192.png',
      'apple-touch-icon.png': 'public/images/apple-touch-icon.png',
      'logo-512.png': 'public/images/logo-512.png',
      'logo-helm.webp': 'public/images/logo-helm.webp',
      'logo-heads.webp': 'public/images/logo-heads.webp',
    },
    minimumSystemVersion: '13.0',
    category: 'public.app-category.strategy-games',
    icon: 'public/images/macos-app-icon.png',
    privacy: {
      tracking: false,
      collectedDataTypes: [
        {
          type: 'NSPrivacyCollectedDataTypeEmailAddress',
          linked: true,
          tracking: false,
          purposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'],
        },
        {
          type: 'NSPrivacyCollectedDataTypeName',
          linked: true,
          tracking: false,
          purposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'],
        },
        {
          type: 'NSPrivacyCollectedDataTypeUserID',
          linked: true,
          tracking: false,
          purposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'],
        },
        {
          type: 'NSPrivacyCollectedDataTypeGameplayContent',
          linked: true,
          tracking: false,
          purposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'],
        },
        {
          type: 'NSPrivacyCollectedDataTypeOtherUserContent',
          linked: true,
          tracking: false,
          purposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'],
        },
      ],
      accessedApiTypes: [
        {
          type: 'NSPrivacyAccessedAPICategoryUserDefaults',
          reasons: ['CA92.1'],
        },
      ],
    },
  },
  webview: {
    appName: 'The Settlers III Remake',
    appId: 'org.stacksjs.the-settlers-iii-remake',
    version: pkg.version,
    description: 'The Settlers III Remake: settlement strategy game built with Stacks, stx, and Craft',
    publisher: 'Stacks.js',
    homepage: 'https://settlers-remake.app',
    icon: 'public/images/macos-app-icon.png',
    urlSchemes: ['settlers3'],
    window: {
      title: 'The Settlers III Remake',
      width: 1280,
      height: 800,
      darkMode: true,
    },
    agent: {
      entry: 'app/Desktop/Agent.ts',
      views: 'resources/desktop',
      runtime: 'native',
      native: {
        health: true,
        probe: true,
        jsonRoutes: {
          '/api/highscores': {
            entries: [],
            summary: { totalEntries: 0, topScore: 0 },
            offline: true,
          },
        },
        fileAliases: {
          '/api/voices/manifest': {
            path: '/audio/herald/manifest.json',
            fallbackJson: {
              schema: 'settlers.voice-pack/v1',
              baseUrl: '/audio/herald/',
              cues: {},
            },
          },
        },
        redirects: {
          '/login': '/multiplayer',
          '/register': '/multiplayer',
          '/blog/feed.xml': '/credits',
        },
      },
    },
    macos: {
      category: 'public.app-category.strategy-games',
      minimumSystemVersion: '13.0',
    },
    windows: {
      msi: true,
      zip: true,
    },
    linux: {
      packageName: 'the-settlers-iii-remake',
      appImage: true,
      deb: true,
      rpm: true,
      categories: ['Game', 'StrategyGame'],
    },
  },
} satisfies DesktopConfig
