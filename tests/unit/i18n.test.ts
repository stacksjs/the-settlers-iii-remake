import { BUILDING_MENU, LABELS } from '../../resources/game/menus'
import { describe, expect, test } from 'bun:test'
import { resolve } from 'node:path'
import { auditTranslations, publishCatalogs } from '@stacksjs/i18n'
import { DEFAULT_ACCESSIBILITY, GAME_LOCALES, hasGameLocale, normalizeAccessibility, readAccessibility, saveAccessibility, t } from '../../resources/game/i18n'

const ROOT = resolve(import.meta.dir, '../..')

describe('localization, terminology parity, accessibility, and touch controls (S3-088)', () => {
  test('every language has every string, with the same placeholders', () => {
    const report = auditTranslations(resolve(ROOT, 'locales'))
    expect(report.locales).toEqual([...GAME_LOCALES].sort())
    expect(report.hasIssues ? report.entries : {}).toEqual({})
  })

  test('the files browsers fetch match locales/', async () => {
    const files = await publishCatalogs({ directory: resolve(ROOT, 'locales'), outDir: resolve(ROOT, 'public/locales'), namespace: 'game', check: true })
    expect(files.map(file => file.locale).sort()).toEqual([...GAME_LOCALES].sort())
    expect(files.filter(file => file.changed)).toEqual([])
  })

  test('knows which languages are here, so English stand-ins are never kept', () => {
    expect(hasGameLocale('en')).toBe(true)
    expect(hasGameLocale('es' as never)).toBe(false)
  })

  test('translates, fills placeholders and falls back', () => {
    expect(t('building.catapult-hall', 'en')).toBe('Catapult Hall')
    expect(t('building.catapult-hall', 'de')).toBe('Katapultwerkstatt')
    expect(t('building.catapult-hall', 'fr')).toBe('Atelier de Catapultes')

    expect(t('hud.population', 'en', { count: 42 })).toBe('Population: 42')
    expect(t('hud.population', 'de', { count: 42 })).toBe('Bevölkerung: 42')
    expect(t('hud.population', 'fr', { count: 42 })).toBe('Population : 42')

    // Missing key falls back cleanly to key itself.
    expect(t('nonexistent.key', 'de')).toBe('nonexistent.key')
  })

  test('covers all control center menus and construction choices in every other language', () => {
    for (const locale of ['de', 'fr', 'pl'] as const) {
      for (const menu of Object.keys(LABELS)) expect(t(`tab.${menu}`, locale)).not.toBe(`tab.${menu}`)
      for (const id of Object.keys(BUILDING_MENU)) expect(t(`building.${id}`, locale)).not.toBe(`building.${id}`)
    }
    expect(t('hud.guide', 'de')).toBe('Hilfe')
    expect(t('building.forester', 'fr')).toBe('Maison du forestier')
  })

  test('remembers local choices separately from games and tolerates corrupt or denied storage', () => {
    const data = new Map([['checkpoint', 'untouched']])
    const shelf = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => { data.set(key, value) },
    }
    expect(readAccessibility(shelf)).toEqual(DEFAULT_ACCESSIBILITY)
    const choice = { ...DEFAULT_ACCESSIBILITY, locale: 'fr' as const, reduceMotion: true, highContrast: true, textScale: 1.25 }
    expect(saveAccessibility(choice, shelf)).toBe(true)
    expect(readAccessibility(shelf)).toEqual(choice)
    expect(data.get('checkpoint')).toBe('untouched')
    expect(readAccessibility({ getItem: () => '{' })).toEqual(DEFAULT_ACCESSIBILITY)
    expect(readAccessibility({ getItem: () => '{"locale":"es","reduceMotion":"false","keyboardNavigation":42}' })).toEqual(DEFAULT_ACCESSIBILITY)
    const denied = () => { throw new Error('Storage unavailable') }
    expect(readAccessibility({ getItem: denied })).toEqual(DEFAULT_ACCESSIBILITY)
    expect(saveAccessibility(choice, { setItem: denied })).toBe(false)
  })

  test('normalizes accessibility, text scale, reduced motion, and minimum 44px touch target bounds', () => {
    expect(normalizeAccessibility()).toEqual(DEFAULT_ACCESSIBILITY)

    const clamped = normalizeAccessibility({
      locale: 'de',
      textScale: 5.0,
      reduceMotion: true,
      highContrast: true,
      touchTargetPx: 12, // below WCAG/HIG 44px minimum -> clamped up to 44
    })
    expect(clamped.locale).toBe('de')
    expect(normalizeAccessibility({ locale: 'pl-PL' as never }).locale).toBe('pl')
    expect(clamped.textScale).toBe(1.5)
    expect(clamped.reduceMotion).toBe(true)
    expect(clamped.highContrast).toBe(true)
    expect(clamped.touchTargetPx).toBe(44)
    expect(clamped.graphicsQuality).toBe('high')
    expect(normalizeAccessibility({ graphicsQuality: 'balanced' }).graphicsQuality).toBe('balanced')
    expect(normalizeAccessibility({ graphicsQuality: 'battery' }).graphicsQuality).toBe('battery')
    expect(normalizeAccessibility({ graphicsQuality: 'ultra' as never }).graphicsQuality).toBe('high')
  })
})
