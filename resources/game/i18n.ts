export type SupportedLocale = 'en' | 'de' | 'fr'

export interface AccessibilityPreferences {
  locale: SupportedLocale
  /** Readable UI scale multiplier bounded to [0.85, 1.5]. */
  textScale: number
  reduceMotion: boolean
  highContrast: boolean
  /** Minimum interactive touch target size in logical pixels (>= 44 per WCAG/Apple HIG). */
  touchTargetPx: number
  keyboardNavigation: boolean
}

export const DEFAULT_ACCESSIBILITY: AccessibilityPreferences = {
  locale: 'en',
  textScale: 1,
  reduceMotion: false,
  highContrast: false,
  touchTargetPx: 44,
  keyboardNavigation: true,
}

export function normalizeAccessibility(input: Partial<AccessibilityPreferences> = {}): AccessibilityPreferences {
  const locale: SupportedLocale = input.locale === 'de' || input.locale === 'fr' ? input.locale : 'en'
  const rawScale = typeof input.textScale === 'number' && Number.isFinite(input.textScale) ? input.textScale : 1
  const textScale = Math.max(0.85, Math.min(1.5, Math.round(rawScale * 100) / 100))
  const rawTouch = typeof input.touchTargetPx === 'number' && Number.isFinite(input.touchTargetPx) ? input.touchTargetPx : 44
  const touchTargetPx = Math.max(44, Math.min(72, Math.round(rawTouch)))
  return {
    locale,
    textScale,
    reduceMotion: Boolean(input.reduceMotion),
    highContrast: Boolean(input.highContrast),
    touchTargetPx,
    keyboardNavigation: input.keyboardNavigation ?? true,
  }
}

export const GAME_MESSAGES: Record<SupportedLocale, Record<string, string>> = {
  en: {
    'civ.roman': 'Romans',
    'civ.egyptian': 'Egyptians',
    'civ.asian': 'Asians',
    'civ.amazon': 'Amazons',
    'deity.roman': 'Jupiter',
    'deity.egyptian': 'Horus',
    'deity.asian': 'Ch\'ih-Yu',
    'deity.amazon': 'Q\'nqüra',
    'menu.build': 'Construction',
    'menu.goods': 'Goods & Distribution',
    'menu.settlers': 'Settlers & Specialists',
    'menu.military': 'Military & Siege',
    'menu.religion': 'Religion & Interventions',
    'menu.diplomacy': 'Diplomacy & Trade',
    'building.castle': 'Castle',
    'building.small-tower': 'Small Guard Tower',
    'building.woodcutter': 'Woodcutter\'s Hut',
    'building.sawmill': 'Sawmill',
    'building.stonecutter': 'Stonecutter\'s Hut',
    'building.gunpowder-maker': 'Gunpowder Maker\'s Hut',
    'building.catapult-hall': 'Catapult Hall',
    'building.ballista-hall': 'Ballista Hall',
    'building.cannon-hall': 'Cannon Foundry',
    'building.gong-hall': 'War Gong Hall',
    'building.shipyard': 'Shipyard',
    'building.harbor': 'Harbor',
    'building.donkey-farm': 'Donkey Farm',
    'building.marketplace': 'Marketplace',
    'diplomacy.war': 'War',
    'diplomacy.peace': 'Peace',
    'diplomacy.ally': 'Alliance',
    'outcome.playing': 'In Progress',
    'outcome.won': 'Victory',
    'outcome.lost': 'Defeat',
    'hud.pause': 'Pause',
    'hud.resume': 'Resume',
    'hud.save': 'Save Game',
    'hud.load': 'Load Game',
    'hud.population': 'Population: {count}',
    'hud.manna': 'Mana: {amount}',
    'a11y.skipToCanvas': 'Skip to settlement map',
    'a11y.reduceMotion': 'Reduce incidental motion',
    'a11y.highContrast': 'High contrast borders',
    'a11y.touchSelection': 'Tap to select, hold to issue order',
  },
  de: {
    'civ.roman': 'Römer',
    'civ.egyptian': 'Ägypter',
    'civ.asian': 'Asiaten',
    'civ.amazon': 'Amazonen',
    'deity.roman': 'Jupiter',
    'deity.egyptian': 'Horus',
    'deity.asian': 'Ch\'ih-Yu',
    'deity.amazon': 'Q\'nqüra',
    'menu.build': 'Bauwesen',
    'menu.goods': 'Waren & Verteilung',
    'menu.settlers': 'Siedler & Spezialisten',
    'menu.military': 'Militär & Belagerung',
    'menu.religion': 'Religion & Wunder',
    'menu.diplomacy': 'Diplomatie & Handel',
    'building.castle': 'Burg',
    'building.small-tower': 'Kleiner Wachturm',
    'building.woodcutter': 'Holzfällerhütte',
    'building.sawmill': 'Sägewerk',
    'building.stonecutter': 'Steinmetzhütte',
    'building.gunpowder-maker': 'Schießpulvermacherei',
    'building.catapult-hall': 'Katapultwerkstatt',
    'building.ballista-hall': 'Ballistenwerkstatt',
    'building.cannon-hall': 'Kanonengießerei',
    'building.gong-hall': 'Kriegsgong-Halle',
    'building.shipyard': 'Werft',
    'building.harbor': 'Anlegestelle',
    'building.donkey-farm': 'Eselzucht',
    'building.marketplace': 'Marktplatz',
    'diplomacy.war': 'Krieg',
    'diplomacy.peace': 'Frieden',
    'diplomacy.ally': 'Bündnis',
    'outcome.playing': 'Laufend',
    'outcome.won': 'Sieg',
    'outcome.lost': 'Niederlage',
    'hud.pause': 'Pause',
    'hud.resume': 'Fortsetzen',
    'hud.save': 'Spiel speichern',
    'hud.load': 'Spiel laden',
    'hud.population': 'Bevölkerung: {count}',
    'hud.manna': 'Mana: {amount}',
    'a11y.skipToCanvas': 'Zur Siedlungskarte springen',
    'a11y.reduceMotion': 'Bewegung reduzieren',
    'a11y.highContrast': 'Hoher Kontrast',
    'a11y.touchSelection': 'Tippen zum Auswählen, halten für Befehl',
  },
  fr: {
    'civ.roman': 'Romains',
    'civ.egyptian': 'Égyptiens',
    'civ.asian': 'Asiatiques',
    'civ.amazon': 'Amazones',
    'deity.roman': 'Jupiter',
    'deity.egyptian': 'Horus',
    'deity.asian': 'Ch\'ih-Yu',
    'deity.amazon': 'Q\'nqüra',
    'menu.build': 'Construction',
    'menu.goods': 'Marchandises & Distribution',
    'menu.settlers': 'Colons & Spécialistes',
    'menu.military': 'Militaire & Siège',
    'menu.religion': 'Religion & Miracles',
    'menu.diplomacy': 'Diplomatie & Commerce',
    'building.castle': 'Château',
    'building.small-tower': 'Petite Tour de Garde',
    'building.woodcutter': 'Cabane de Bûcheron',
    'building.sawmill': 'Scierie',
    'building.stonecutter': 'Tailleur de Pierre',
    'building.gunpowder-maker': 'Poudrerie',
    'building.catapult-hall': 'Atelier de Catapultes',
    'building.ballista-hall': 'Atelier de Balistes',
    'building.cannon-hall': 'Fonderie de Canons',
    'building.gong-hall': 'Salle du Gong de Guerre',
    'building.shipyard': 'Chantier Naval',
    'building.harbor': 'Port',
    'building.donkey-farm': 'Élevage d\'Ânes',
    'building.marketplace': 'Place du Marché',
    'diplomacy.war': 'Guerre',
    'diplomacy.peace': 'Paix',
    'diplomacy.ally': 'Alliance',
    'outcome.playing': 'En cours',
    'outcome.won': 'Victoire',
    'outcome.lost': 'Défaite',
    'hud.pause': 'Pause',
    'hud.resume': 'Reprendre',
    'hud.save': 'Sauvegarder',
    'hud.load': 'Charger',
    'hud.population': 'Population : {count}',
    'hud.manna': 'Mana : {amount}',
    'a11y.skipToCanvas': 'Aller à la carte',
    'a11y.reduceMotion': 'Réduire les animations',
    'a11y.highContrast': 'Contraste élevé',
    'a11y.touchSelection': 'Toucher pour sélectionner, maintenir pour ordonner',
  },
}

/** Translates a UI key with fallback to English and placeholder interpolation `{name}`. */
export function t(key: string, locale: SupportedLocale = 'en', vars: Record<string, string | number> = {}): string {
  const raw = GAME_MESSAGES[locale]?.[key] ?? GAME_MESSAGES.en[key] ?? key
  return raw.replace(/\{(\w+)\}/g, (_, name: string) => (name in vars ? String(vars[name]) : `{${name}}`))
}

/** Verifies every English game key is present and non-empty across all supported locales. */
export function validateLocaleParity(): { valid: boolean, missing: string[] } {
  const keys = Object.keys(GAME_MESSAGES.en)
  const missing: string[] = []
  for (const locale of ['de', 'fr'] as const) {
    for (const key of keys) {
      const val = GAME_MESSAGES[locale][key]
      if (!val || !val.trim()) missing.push(`${locale}:${key}`)
    }
  }
  return { valid: missing.length === 0, missing }
}
