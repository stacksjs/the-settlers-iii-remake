import type { GraphicsQuality } from '@stacksjs/ts-game-engine/rendering/renderer'
import type { AudioChannel } from '@stacksjs/ts-game-engine/audio/audio-scheduler'
import { createI18n, fetchMessages, matchLocale } from '@stacksjs/i18n/client'
import en from '../../locales/en/game.yml'

export const GAME_LOCALES = ['en', 'de', 'fr', 'pl'] as const
export type SupportedLocale = typeof GAME_LOCALES[number]
export type { GraphicsQuality } from '@stacksjs/ts-game-engine/rendering/renderer'

export interface AccessibilityPreferences {
  locale: SupportedLocale
  /** Readable UI scale multiplier bounded to [0.85, 1.5]. */
  textScale: number
  reduceMotion: boolean
  highContrast: boolean
  /** Minimum interactive touch target size in logical pixels (>= 44 per WCAG/Apple HIG). */
  touchTargetPx: number
  keyboardNavigation: boolean
  volumes: Record<AudioChannel, number>
  spokenAlerts: boolean
  /** Rendering quality preset controlling DPR ceiling and ambient detail. */
  graphicsQuality: GraphicsQuality
}

export const DEFAULT_ACCESSIBILITY: AccessibilityPreferences = {
  locale: 'en',
  textScale: 1,
  reduceMotion: false,
  highContrast: false,
  touchTargetPx: 44,
  keyboardNavigation: true,
  volumes: { music: 60, sfx: 90, ambience: 45, voice: 100 },
  spokenAlerts: false,
  graphicsQuality: 'high',
}

export function normalizeAccessibility(input: Partial<AccessibilityPreferences> = {}): AccessibilityPreferences {
  const locale = (matchLocale(String(input.locale ?? ''), [...GAME_LOCALES]) ?? 'en') as SupportedLocale
  const graphicsQuality: GraphicsQuality = input.graphicsQuality === 'balanced' || input.graphicsQuality === 'battery' ? input.graphicsQuality : 'high'
  const level = (channel: AudioChannel) => {
    const n = input.volumes?.[channel]
    return typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : DEFAULT_ACCESSIBILITY.volumes[channel]
  }
  const rawScale = typeof input.textScale === 'number' && Number.isFinite(input.textScale) ? input.textScale : 1
  const textScale = Math.max(0.85, Math.min(1.5, Math.round(rawScale * 100) / 100))
  const rawTouch = typeof input.touchTargetPx === 'number' && Number.isFinite(input.touchTargetPx) ? input.touchTargetPx : 44
  const touchTargetPx = Math.max(44, Math.min(72, Math.round(rawTouch)))
  return {
    locale,
    textScale,
    reduceMotion: input.reduceMotion === true,
    highContrast: input.highContrast === true,
    touchTargetPx,
    keyboardNavigation: input.keyboardNavigation !== false,
    volumes: { music: level('music'), sfx: level('sfx'), ambience: level('ambience'), voice: level('voice') },
    spokenAlerts: input.spokenAlerts === true,
    graphicsQuality,
  }
}

// Device preferences are independent of both settlement checkpoints and online matches.
// Resolve localStorage inside try because even reading the property can be denied.
const ACCESSIBILITY_KEY = 'settlers-gold-accessibility'

export function readAccessibility(storage?: Pick<Storage, 'getItem'>): AccessibilityPreferences {
  try {
    const raw = (storage ?? localStorage).getItem(ACCESSIBILITY_KEY)
    return normalizeAccessibility(raw ? JSON.parse(raw) ?? {} : {})
  }
  catch { return normalizeAccessibility() }
}

export function saveAccessibility(preferences: AccessibilityPreferences, storage?: Pick<Storage, 'setItem'>): boolean {
  try {
    const shelf = storage ?? localStorage
    shelf.setItem(ACCESSIBILITY_KEY, JSON.stringify(preferences))
    return true
  }
  catch { return false }
}

/**
 * The game's translator. English ships with the page; the other languages are
 * fetched the first time a player picks one, from the files
 * `bun run lang:publish` writes out of `locales/<locale>/game.yml`.
 */
export const words = createI18n({
  locale: 'en',
  fallbackLocale: 'en',
  messages: { en },
  loadMessages: fetchMessages('/locales/{locale}.json'),
  // Building and goods labels ask for optional keys and use the rules' own name without one.
  warnMissing: false,
})

/** Fetches a language's strings when they are not here yet. False when they could not be had. */
export function loadGameLocale(locale: SupportedLocale): Promise<boolean> {
  return words.loadLocale(locale)
}

/** Whether a language's strings are here, so text built from them can be kept. */
export function hasGameLocale(locale: SupportedLocale): boolean {
  return words.availableLocales.includes(locale)
}

/** Translates a game string, falling back to English and then to the key. */
export function t(key: string, locale: SupportedLocale = 'en', values?: Record<string, string | number>): string {
  return words.t(key, values, locale)
}

/** Translates a counted string, choosing the language's plural form. The text can use `{count}`. */
export function tc(key: string, count: number, locale: SupportedLocale = 'en', values?: Record<string, string | number>): string {
  return words.tc(key, count, values, locale)
}
