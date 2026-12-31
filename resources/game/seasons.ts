import type { Race } from '@stacksjs/ts-game-engine/simulation/faction-names'

export type SeasonalBannerStyle = 'olympus' | 'pharaoh' | 'celestial' | 'grove' | 'obsidian'
export type LaurelFrameId = 'laurel-bronze' | 'laurel-silver' | 'laurel-gold' | 'laurel-mythic'

export type SeasonRewardKind = 'banner' | 'title' | 'frame' | 'shield' | 'crate'

export interface SeasonTierSpec {
  tier: number
  renownRequired: number
  kind: SeasonRewardKind
  rewardId: string
  label: string
  detail: string
  previewImage?: string
}

export interface CelestialSeasonSpec {
  seasonKey: string
  eraId: 'golden-tide' | 'jade-tempest' | 'emerald-awakening' | 'ashen-eclipse'
  name: string
  subtitle: string
  themeCiv: Race
  plate: string
  startsAt: string
  endsAt: string
  daysRemaining: number
}

const ERA_ROTATION: readonly {
  eraId: CelestialSeasonSpec['eraId']
  name: string
  subtitle: string
  themeCiv: Race
  plate: string
}[] = Object.freeze([
  {
    eraId: 'golden-tide',
    name: 'Era I · The Golden Tide',
    subtitle: 'Jupiter and Horus race across the Sunken Gold Archipelago.',
    themeCiv: 'roman',
    plate: '/images/story/era-golden-tide.webp',
  },
  {
    eraId: 'jade-tempest',
    name: 'Era II · The Jade Tempest',
    subtitle: 'Monsoon trade winds open Ch\'ih-Yu\'s Eastern Isles to bold fleets.',
    themeCiv: 'asian',
    plate: '/images/story/era-jade-tempest.webp',
  },
  {
    eraId: 'emerald-awakening',
    name: 'Era III · The Emerald Awakening',
    subtitle: 'Q\'nqüra\'s Highland Sanctuaries bloom across uncharted outer rings.',
    themeCiv: 'amazon',
    plate: '/images/story/era-emerald-awakening.webp',
  },
  {
    eraId: 'ashen-eclipse',
    name: 'Era IV · Eclipse of the Ashen Armada',
    subtitle: 'All four gods call a truce against the Iron Corsairs of the rim.',
    themeCiv: 'egyptian',
    plate: '/images/story/era-ashen-eclipse.webp',
  },
])

/** Strictly cosmetic & convenience 20-tier free Royal Chronicle track (zero pay-to-win). */
export const SEASON_TIERS: readonly SeasonTierSpec[] = Object.freeze([
  { tier: 1, renownRequired: 100, kind: 'title', rewardId: 'title:dawnkeeper', label: 'Title · Dawnkeeper', detail: 'Display "Dawnkeeper" beneath your commander name.' },
  { tier: 2, renownRequired: 225, kind: 'crate', rewardId: 'crate:timber-cache', label: 'Imperial Supply Crate', detail: 'Timber, Stone & 15m Builder Haste for your Eternal Capital.', previewImage: '/images/cosmetics/imperial-crate.webp' },
  { tier: 3, renownRequired: 375, kind: 'frame', rewardId: 'frame:laurel-bronze', label: 'Bronze Laurel Frame', detail: 'Bronze heraldic laurel frame on your profile and rankings.' },
  { tier: 4, renownRequired: 550, kind: 'shield', rewardId: 'shield:refill-1', label: 'Streak Shield of the Gods', detail: '+1 banked Streak Shield (max 2) protecting your Daily Trial flame.', previewImage: '/images/cosmetics/streak-shield.webp' },
  { tier: 5, renownRequired: 750, kind: 'banner', rewardId: 'banner:olympus', label: 'Banner · Olympus Gold', detail: 'Sunlit marble and golden eagle banner for your commander dossier.', previewImage: '/images/cosmetics/banner-olympus.webp' },
  { tier: 6, renownRequired: 975, kind: 'title', rewardId: 'title:master-logistician', label: 'Title · Master Logistician', detail: 'Honor the unbroken carrier chains of your empire.' },
  { tier: 7, renownRequired: 1200, kind: 'crate', rewardId: 'crate:forge-cache', label: 'Foundry Supply Crate', detail: 'Iron, Coal, Gold Ore & 20m Builder Haste for your Capital.', previewImage: '/images/cosmetics/imperial-crate.webp' },
  { tier: 8, renownRequired: 1450, kind: 'banner', rewardId: 'banner:pharaoh', label: 'Banner · Solar Nile', detail: 'Lapis and gold sandstone horizon banner for your dossier.', previewImage: '/images/cosmetics/banner-pharaoh.webp' },
  { tier: 9, renownRequired: 1700, kind: 'frame', rewardId: 'frame:laurel-silver', label: 'Silver Laurel Frame', detail: 'Engraved silver laurel border for veteran commanders.' },
  { tier: 10, renownRequired: 1975, kind: 'shield', rewardId: 'shield:refill-2', label: 'Streak Shield Refill', detail: '+1 banked Streak Shield (max 2) for busy days.', previewImage: '/images/cosmetics/streak-shield.webp' },
  { tier: 11, renownRequired: 2250, kind: 'title', rewardId: 'title:frontier-architect', label: 'Title · Frontier Architect', detail: 'Master of adjacency synergies and grand harbors.' },
  { tier: 12, renownRequired: 2550, kind: 'banner', rewardId: 'banner:celestial', label: 'Banner · Celestial Jade', detail: 'Mist-wrapped dragon peaks and lantern silk banner.', previewImage: '/images/cosmetics/banner-celestial.webp' },
  { tier: 13, renownRequired: 2850, kind: 'crate', rewardId: 'crate:treasury-cache', label: 'Treasury Supply Crate', detail: 'Gold Bars, Manna & 30m Builder Haste for your Capital.', previewImage: '/images/cosmetics/imperial-crate.webp' },
  { tier: 14, renownRequired: 3150, kind: 'frame', rewardId: 'frame:laurel-gold', label: 'Golden Laurel Frame', detail: 'Gilded champion laurel encircling your commander portrait.' },
  { tier: 15, renownRequired: 3450, kind: 'banner', rewardId: 'banner:grove', label: 'Banner · Sacred Grove', detail: 'Emerald highland canopy and golden honey-mead crests.', previewImage: '/images/cosmetics/banner-grove.webp' },
  { tier: 16, renownRequired: 3750, kind: 'shield', rewardId: 'shield:refill-3', label: 'Aegis Streak Shield', detail: '+1 banked Streak Shield (max 2) for the final stretch.', previewImage: '/images/cosmetics/streak-shield.webp' },
  { tier: 17, renownRequired: 4050, kind: 'title', rewardId: 'title:oracle-chosen', label: 'Title · Oracle of the Gods', detail: 'Favored by Jupiter, Horus, Ch\'ih-Yu, and Q\'nqüra alike.' },
  { tier: 18, renownRequired: 4350, kind: 'crate', rewardId: 'crate:wonder-cache', label: 'Wonder Architect Crate', detail: 'Relic Shards, Gold Bars & 45m Haste for your Great Wonder.', previewImage: '/images/cosmetics/imperial-crate.webp' },
  { tier: 19, renownRequired: 4700, kind: 'banner', rewardId: 'banner:obsidian', label: 'Banner · Obsidian Citadel', detail: 'Volcanic gold-veined obsidian banner of the outer rim.', previewImage: '/images/cosmetics/banner-obsidian.webp' },
  { tier: 20, renownRequired: 5100, kind: 'frame', rewardId: 'frame:laurel-mythic', label: 'Mythic Pantheon Laurel', detail: 'Radiant four-god apex laurel & "Chronicle Imperator" prestige.' },
])

export const SEASON_TITLE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  'title:dawnkeeper': 'Dawnkeeper',
  'title:master-logistician': 'Master Logistician',
  'title:frontier-architect': 'Frontier Architect',
  'title:oracle-chosen': 'Oracle of the Gods',
  'frame:laurel-mythic': 'Chronicle Imperator',
})

const EPOCH_MS = Date.UTC(2026, 0, 5, 0, 0, 0) // Anchor Monday 2026-01-05 UTC
const SEASON_DAYS = 56 // 8-week Celestial Era cadence
const SEASON_MS = SEASON_DAYS * 86_400_000

/** Deterministic 8-week Celestial Era season for any UTC date. */
export function currentSeasonFor(date: Date = new Date()): CelestialSeasonSpec {
  const nowMs = date.getTime()
  const index = Math.max(0, Math.floor((nowMs - EPOCH_MS) / SEASON_MS))
  const startMs = EPOCH_MS + index * SEASON_MS
  const endMs = startMs + SEASON_MS
  const era = ERA_ROTATION[index % ERA_ROTATION.length]!
  const cycle = Math.floor(index / ERA_ROTATION.length) + 1
  const seasonKey = `era-${cycle}-${era.eraId}`
  const daysRemaining = Math.max(1, Math.ceil((endMs - nowMs) / 86_400_000))
  return {
    seasonKey,
    eraId: era.eraId,
    name: cycle > 1 ? `${era.name} (Cycle ${cycle})` : era.name,
    subtitle: era.subtitle,
    themeCiv: era.themeCiv,
    plate: era.plate,
    startsAt: new Date(startMs).toISOString(),
    endsAt: new Date(endMs).toISOString(),
    daysRemaining,
  }
}

export const PARAGON_STEP_RENOWN = 500

export interface SeasonCrateContents {
  planks: number
  stone: number
  iron?: number
  coal?: number
  gold: number
  manna?: number
  relicShards?: number
  hasteMinutes: number
}

/** Resolves thematic Supply Crate contents for any Season Tier (including repeatable Tier 21+ Paragon Crates). */
export function seasonCrateContentsFor(tier: number): SeasonCrateContents {
  if (tier > SEASON_TIERS.length) {
    return { planks: 220, stone: 180, iron: 40, gold: 20, manna: 20, relicShards: 3, hasteMinutes: 25 }
  }
  if (tier >= 18) return { planks: 300, stone: 280, iron: 60, gold: 30, manna: 35, relicShards: 5, hasteMinutes: 30 }
  if (tier >= 12) return { planks: 200, stone: 180, iron: 45, coal: 35, gold: 22, manna: 20, relicShards: 2, hasteMinutes: 20 }
  if (tier >= 6) return { planks: 160, stone: 140, iron: 30, coal: 30, gold: 14, hasteMinutes: 15 }
  return { planks: 120, stone: 100, gold: 10, hasteMinutes: 15 }
}

export function seasonTierForRenown(renown: number): { tier: number, nextTierRenown: number, maxTier: number, paragonLevel: number } {
  const safe = Math.max(0, Math.floor(renown))
  const maxBaseRenown = SEASON_TIERS[SEASON_TIERS.length - 1]!.renownRequired
  if (safe >= maxBaseRenown) {
    const paragonLevel = Math.floor((safe - maxBaseRenown) / PARAGON_STEP_RENOWN)
    const tier = SEASON_TIERS.length + paragonLevel
    const nextTierRenown = maxBaseRenown + (paragonLevel + 1) * PARAGON_STEP_RENOWN
    return { tier, nextTierRenown, maxTier: SEASON_TIERS.length, paragonLevel }
  }
  let tier = 0
  let nextTierRenown = SEASON_TIERS[0]!.renownRequired
  for (const spec of SEASON_TIERS) {
    if (safe >= spec.renownRequired) {
      tier = spec.tier
    }
    else {
      nextTierRenown = spec.renownRequired
      break
    }
  }
  return { tier, nextTierRenown, maxTier: SEASON_TIERS.length, paragonLevel: 0 }
}

export function claimableTiersFor(renown: number, claimedTiers: readonly number[]): number[] {
  const { tier } = seasonTierForRenown(renown)
  const claimedSet = new Set(claimedTiers)
  const out: number[] = []
  for (let t = 1; t <= tier; t++) {
    if (!claimedSet.has(t)) out.push(t)
  }
  return out
}

export function isCosmeticUnlocked(cosmeticId: string, unlockedCosmetics: readonly string[]): boolean {
  if (!cosmeticId) return true
  if (unlockedCosmetics.includes(cosmeticId)) return true
  if (!cosmeticId.includes(':') && unlockedCosmetics.includes(`frame:${cosmeticId}`)) return true
  if (cosmeticId.startsWith('frame:') && unlockedCosmetics.includes(cosmeticId.slice(6))) return true
  return false
}
