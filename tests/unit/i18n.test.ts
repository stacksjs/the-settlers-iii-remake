import { describe, expect, test } from 'bun:test'
import { DEFAULT_ACCESSIBILITY, normalizeAccessibility, t, validateLocaleParity } from '../../resources/game/i18n'

describe('localization, terminology parity, accessibility, and touch controls (S3-088)', () => {
  test('maintains 100% key parity across English, German, and French with placeholder interpolation and fallback', () => {
    const parity = validateLocaleParity()
    expect(parity.valid).toBe(true)
    expect(parity.missing).toEqual([])

    expect(t('building.catapult-hall', 'en')).toBe('Catapult Hall')
    expect(t('building.catapult-hall', 'de')).toBe('Katapultwerkstatt')
    expect(t('building.catapult-hall', 'fr')).toBe('Atelier de Catapultes')

    expect(t('hud.population', 'en', { count: 42 })).toBe('Population: 42')
    expect(t('hud.population', 'de', { count: 42 })).toBe('Bevölkerung: 42')
    expect(t('hud.population', 'fr', { count: 42 })).toBe('Population : 42')

    // Missing key falls back cleanly to key itself.
    expect(t('nonexistent.key', 'de')).toBe('nonexistent.key')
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
    expect(clamped.textScale).toBe(1.5)
    expect(clamped.reduceMotion).toBe(true)
    expect(clamped.highContrast).toBe(true)
    expect(clamped.touchTargetPx).toBe(44)
  })
})
