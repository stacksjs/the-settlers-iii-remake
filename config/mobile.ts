import type { MobileConfig } from '@stacksjs/types'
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

const tabs = [
  { id: '/', title: 'Settlement', symbol: 'map.fill' },
  { id: '/multiplayer', title: 'Multiplayer', symbol: 'person.2.fill' },
  { id: '/campaigns', title: 'Scenarios', symbol: 'flag.2.crossed.fill' },
  { id: '/highscores', title: 'Hall of Fame', symbol: 'trophy.fill' },
  { id: '/settings', title: 'Settings', symbol: 'gearshape.fill' },
]

export default {
  url: envVars.MOBILE_URL || 'https://settlers-remake.app',
  nativeAssets: {
    'images/app-icon-128.png': 'public/images/app-icon-128.png',
    'images/app-icon-192.png': 'public/images/app-icon-192.png',
    'images/apple-touch-icon.png': 'public/images/apple-touch-icon.png',
    'images/logo-512.png': 'public/images/logo-512.png',
    'images/logo-helm.webp': 'public/images/logo-helm.webp',
    'images/logo-heads.webp': 'public/images/logo-heads.webp',
  },
  ios: {
    appName: 'The Settlers III Remake',
    bundleId: envVars.IOS_BUNDLE_ID || 'org.stacksjs.the-settlers-iii-remake',
    version: envVars.IOS_APP_VERSION || pkg.version,
    buildNumber: envVars.IOS_BUILD_NUMBER || '1',
    deploymentTarget: '16.0',
    teamId: envVars.APPLE_TEAM_ID || '3JJRNQW6B7',
    testFlightGroups: ['Team'],
    renderer: 'native',
    nativeScreens,
    tabs,
    nativeApp: 'resources/native/app.ts',
    appearance: 'dark',
    darkMode: true,
    backgroundColor: '#0c0a09',
    backgroundColorDark: '#0c0a09',
    tintColor: '#d97706',
    appIcon: 'public/images/app-icon.png',
    orientations: ['portrait', 'portrait-upside-down', 'landscape-left', 'landscape-right'],
    urlSchemes: ['settlers3'],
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
        {
          type: 'NSPrivacyCollectedDataTypeDeviceID',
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
    capabilities: {
      haptics: true,
      share: true,
      secureStorage: true,
      clipboard: true,
      localDatabase: true,
      screenCapture: true,
      deepLinks: true,
      // Opt-in via IOS_PUSH_ENABLED=true once Push Notifications is enabled on the App ID & provisioning profile
      pushNotifications: envVars.IOS_PUSH_ENABLED === 'true',
    },
    appShortcuts: [
      { id: 'daily-trial', title: 'Daily Trial', subtitle: 'Play today\'s global seed', symbol: 'calendar.badge.clock', url: 'settlers3://daily', phrases: ['Play daily trial in {app}'] },
      { id: 'eternal-empire', title: 'Eternal Empire', subtitle: 'Harvest & check raids', symbol: 'crown.fill', url: 'settlers3://kingdom', phrases: ['Open Eternal Empire in {app}'] },
      { id: 'highscores', title: 'Hall of Fame', subtitle: 'Daily standings & deeds', symbol: 'trophy.fill', url: 'settlers3://highscores', phrases: ['Show Hall of Fame in {app}'] },
    ],
  },
  android: {
    appName: 'The Settlers III Remake',
    packageName: envVars.ANDROID_PACKAGE_NAME || 'org.stacksjs.the_settlers_iii_remake',
    version: envVars.ANDROID_APP_VERSION || pkg.version,
    versionCode: Number(envVars.ANDROID_VERSION_CODE || '1') || 1,
    minSdk: 26,
    targetSdk: 35,
    renderer: 'native',
    nativeScreens,
    tabs,
    nativeApp: 'resources/native/app.ts',
    appearance: 'dark',
    darkMode: true,
    backgroundColor: '#0c0a09',
    backgroundColorDark: '#0c0a09',
    tintColor: '#d97706',
    appIcon: 'public/images/app-icon.png',
    urlSchemes: ['settlers3'],
    capabilities: {
      haptics: true,
      share: true,
      secureStorage: true,
      clipboard: true,
      localDatabase: true,
      deepLinks: true,
      // Opt-in via ANDROID_PUSH_ENABLED=true once google-services.json is configured
      pushNotifications: envVars.ANDROID_PUSH_ENABLED === 'true',
    },
  },
} satisfies MobileConfig
