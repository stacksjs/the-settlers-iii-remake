/**
 * "The Infinite Wager — Chronicles of the Eternal Frontier"
 *
 * Perpetual Settlers III sequel narrative picking up after "The Three Gods Reckoning":
 * 5 Permanent Empire Story Acts, 12 Founding Governor Onboarding Deeds,
 * 4 Rotating 8-Week Celestial Era Chronicles, and Reactive Herald Morning Dispatches.
 */

import type { Race } from '@stacksjs/ts-game-engine/simulation/faction-names'
import { HERALD_PERSONAS } from './herald-tutorial'
import { t } from './i18n'
import type { CelestialSeasonSpec } from './seasons'

export interface EmpireStoryAct {
  age: number
  actLabel: string
  title: string
  subtitle: string
  plate: string
  prologue: string
  deityQuip: Record<Race, string>
  unlockSummary: string
}

export interface FoundingDeedStep {
  id: string
  order: number
  title: string
  heraldLine: (deity: string, heraldName: string) => string
  rewardLabel: string
  rewardPlanks: number
  rewardStone: number
  rewardGold: number
  rewardRenown: number
  ctaLabel: string
  ctaTab: 'capital' | 'world' | 'war' | 'academy' | 'wonder' | 'daily'
  suggestPushOptIn?: boolean
}

export interface EraChapterEntry {
  chapter: number
  title: string
  thresholdPercent: number
  chronicleText: string
}

export interface HeraldDispatchContext {
  favoriteCiv: Race
  streak: number
  shieldUsedRecently?: boolean
  edictTitle?: string
  edictBadge?: string
  overtakenBy?: { name: string, delta: number, scoreId?: number } | null
  incomingRaid?: { attackerName: string, minutesLeft: number } | null
  lastRaidDefense?: { attackerName: string, won: boolean, wounded: number, reportId?: number } | null
  overnightPlanks?: number
  unreadInbox?: number
  contractsReadyToClaim?: number
}

export interface HeraldDispatch {
  speaker: string
  title: string
  deity: string
  portrait: string
  accent: string
  headline: string
  detail: string
  tone: 'urgent' | 'celebration' | 'advisory' | 'warm'
  ctaLabel: string
  ctaUrl: string
}

export const INFINITE_WAGER_PROLOGUE = Object.freeze({
  title: 'The Infinite Wager',
  subtitle: 'Chronicles of the Eternal Frontier',
  plate: '/images/story/infinite-wager-prologue.webp',
  quote: '"Anyone can win an afternoon skirmish," the Supreme Deity thundered. "Show me a mortal governor whose realm endures across seasons, survives greedy neighbors, and raises a Monument worthy of Olympus."',
  body: 'After the Amazons shocked the Three Gods Reckoning, Jupiter, Horus, Ch\'ih-Yu, and Q\'nqüra resumed bickering louder than ever. Exasperated, HE cast a golden compass into the mist-shrouded outer sea — birthing The Eternal Frontier around the Sunken Sanctuary at (0, 0). Here your Capital never resets, borders expand forever, and the godless Ashen Armada waits in the fog.',
})

export const EMPIRE_STORY_ACTS: readonly EmpireStoryAct[] = Object.freeze([
  {
    age: 1,
    actLabel: 'Act I · Age I',
    title: 'Landfall on the Untamed Rim',
    subtitle: 'Pioneer Outpost',
    plate: '/images/story/infinite-wager-prologue.webp',
    prologue: 'Your caravel grinds onto virgin shingle beneath towering pines. Somewhere in the surrounding fog sits an Ashen Corsair outpost guarding a cracked Relic Tablet pointing toward the Sunken Sanctuary at (0, 0).',
    deityQuip: {
      roman: 'Jupiter bellows: "Stack the planks straight and keep the wine flowing, Governor — Horus is already bragging about his sandcastles!"',
      egyptian: 'Horus laughs from the sun-disk: "Give these Roman timber huts a week and they will warp. Quarry clean sandstone and show them eternity."',
      asian: 'Ch\'ih-Yu whispers on the breeze: "Let the loud gods shout. Discipline your foresters, kindle the kilns, and outlast them all."',
      amazon: 'Q\'nqüra smiles under the canopy: "While those three posture, our pathfinders will claim the richest clearings before sunset."',
    },
    unlockSummary: '8×8 Capital grid · Timber, Stone & Bread chains · Storage Vault · 48h Novice Shield · PvE Scouting & Raiding',
  },
  {
    age: 2,
    actLabel: 'Act II · Age II',
    title: 'Border Stones & Rival Banners',
    subtitle: 'Frontier Colony',
    plate: '/images/banners/world-atlas.webp',
    prologue: 'The sea mist recedes across your entire World Region. Watchtowers glint along neighboring ridges — fellow governors, rich Resource Oases, and rivals eyeing your uncollected surplus.',
    deityQuip: {
      roman: 'Jupiter grins: "Raise your watchtowers and guard your gold! A Roman legion never lets a neighbor walk off with imperial taxes."',
      egyptian: 'Horus decrees: "Claim the Golden Oases before lesser empires dare lay eyes upon them. Gold fuels the might of our soldiers!"',
      asian: 'Ch\'ih-Yu advises: "Send scouts before swords. Know your rival\'s towers, and strike only when victory is already certain."',
      amazon: 'Q\'nqüra urges: "Swift raids, swifter healers. Protect your vault, honor the truce shields, and never forget a trespass."',
    },
    unlockSummary: '12×12 grid · Coal/Iron/Gold Mines & Smelters · Weaponsmith & Healer Tent · Full World Atlas PvP Scouting, Raiding & Oases',
  },
  {
    age: 3,
    actLabel: 'Act III · Age III',
    title: 'Sails of the Four Winds',
    subtitle: 'Sovereign Province',
    plate: '/images/story/ashen-armada.webp',
    prologue: 'Your Herald deciphers the Relic Tablet: the Sunken Sanctuary can only be awakened by tribute from multiple civilizations. Your Harbor opens deep-sea shipping lanes while Guild Citadels rise across the horizon.',
    deityQuip: {
      roman: 'Jupiter commands: "Launch the triremes and forge an alliance worthy of the Senate! Regional Monuments belong beneath the eagle."',
      egyptian: 'Horus declares: "Let our barges carry sandstone and gold across the waves. An allied Guild Citadel shines brighter than any lone keep."',
      asian: 'Ch\'ih-Yu nods: "Open the Imperial Academy. Knowledge compounds across every season long after a single raid is forgotten."',
      amazon: 'Q\'nqüra calls: "Sound the Rally Horn! When allies march as one host, not even the Ashen Armada can stand."',
    },
    unlockSummary: '16×16 grid · Harbor Voyages · Marketplace Caravans · Imperial Academy Tech Tree · Guild Reinforcements & Coordinated Rallies',
  },
  {
    age: 4,
    actLabel: 'Act IV · Age IV',
    title: 'The Crucible of Wonders',
    subtitle: 'Imperial Metropolis',
    plate: '/images/banners/guild-citadel.webp',
    prologue: 'Stone, iron, gold, and sacred offerings converge as you break ground on your Civilization\'s Great Wonder. Alarmed by your rise, the Ashen Armada probes the frontier while rival guilds contest the inner rings.',
    deityQuip: {
      roman: 'Jupiter beams: "Raise the Grand Pantheon high enough to block Horus\'s sunlight! Fill the temples and bless our ramparts!"',
      egyptian: 'Horus commands: "Set the capstone upon our Solar Pyramid! Let every ship on the horizon steer by our golden light."',
      asian: 'Ch\'ih-Yu approves: "Nine tiers of carved jade and tempered siege engines — let any invader break like surf against our walls."',
      amazon: 'Q\'nqüra sings: "Weave the Sacred Sun Temple into the ancient canopy. Our honey mead and forest wards will guard it for ages."',
    },
    unlockSummary: '20×20 grid · Large Temples & Divine Blessings · Siege Workshops · Civilization Great Wonder · Guild Harvest Festivals',
  },
  {
    age: 5,
    actLabel: 'Act V · Age V → ∞',
    title: 'The Pantheon Ascension',
    subtitle: 'Eternal Empire',
    plate: '/images/story/three-gods-finale.webp',
    prologue: 'Your Great Wonder gleams across the sea, stunning the Celestial Council. In unprecedented awe, a rival deity offers you an Overseas Colony Charter — uniting multiple Settlers III civilizations beneath a single eternal crown.',
    deityQuip: {
      roman: 'Jupiter sighs dramatically: "Fine — Horus can lend you a desert colony. Just remember who taught you to build roads first!"',
      egyptian: 'Horus smirks: "Now your ships sail between marble harbors and sandstone deltas. Truly an empire the heavens cannot ignore."',
      asian: 'Ch\'ih-Yu bows: "Harmony of all four peoples — Roman iron, Egyptian gold, Asian craft, Amazon spirit. Your chronicle knows no end."',
      amazon: 'Q\'nqüra raises her spear: "The outer rings stretch to infinity, Governor. Chart new continents and write your name among the stars!"',
    },
    unlockSummary: '24×24 grid · Multi-Faction Overseas Colonies (Romans + Egyptians + Asians + Amazons) · Masterwork Lv 21+ · Infinite Academy Mastery',
  },
])

/** 12 high-momentum opening deeds guiding a new player from first timber to Age II. */
export const FOUNDING_GOVERNOR_DEEDS: readonly FoundingDeedStep[] = Object.freeze([
  {
    id: 'deed-1-found',
    order: 1,
    title: 'Name Your Capital & Patron God',
    heraldLine: (deity: string, h: string) => `${h} here! Plant our first border stone under ${deity}'s watch — your Eternal Capital will grow even while you are away.`,
    rewardLabel: '+80 Planks · +40 Stone',
    rewardPlanks: 80,
    rewardStone: 40,
    rewardGold: 0,
    rewardRenown: 35,
    ctaLabel: 'Found Capital',
    ctaTab: 'capital',
  },
  {
    id: 'deed-2-woodcutter',
    order: 2,
    title: 'Raise a Woodcutter beside the Pines',
    heraldLine: () => 'Every great empire starts with honest timber. Place a Woodcutter on an open Capital plot — it finishes in 30 seconds!',
    rewardLabel: '+60 Planks · +25 Renown',
    rewardPlanks: 60,
    rewardStone: 20,
    rewardGold: 0,
    rewardRenown: 25,
    ctaLabel: 'Build Woodcutter',
    ctaTab: 'capital',
  },
  {
    id: 'deed-3-sawmill',
    order: 3,
    title: 'Build an Adjacent Sawmill (+15% Synergy)',
    heraldLine: () => 'Settlers III secret: place a Sawmill right next to your Woodcutter to activate a golden +15% adjacency production link!',
    rewardLabel: '+90 Planks · +35 Renown',
    rewardPlanks: 90,
    rewardStone: 30,
    rewardGold: 0,
    rewardRenown: 35,
    ctaLabel: 'Place Sawmill',
    ctaTab: 'capital',
  },
  {
    id: 'deed-4-vault',
    order: 4,
    title: 'Raise a Stonecutter & Storage Vault',
    heraldLine: () => 'A Storage Area expands overnight offline production AND locks 50–70% of your goods inside an unplunderable Vault!',
    rewardLabel: '+60 Stone · +30 Renown',
    rewardPlanks: 40,
    rewardStone: 60,
    rewardGold: 0,
    rewardRenown: 30,
    ctaLabel: 'Build Storage',
    ctaTab: 'capital',
  },
  {
    id: 'deed-5-scout',
    order: 5,
    title: 'Scout an Ashen Corsair Camp',
    heraldLine: () => 'Open the World Atlas and send a quick Scout to the nearest Ashen Camp — never march blind into unknown towers.',
    rewardLabel: '+40 Planks · +5 Gold',
    rewardPlanks: 40,
    rewardStone: 20,
    rewardGold: 5,
    rewardRenown: 35,
    ctaLabel: 'Open World Atlas',
    ctaTab: 'world',
  },
  {
    id: 'deed-6-first-raid',
    order: 6,
    title: 'Train Troops & Win Your First Raid',
    heraldLine: () => 'Muster soldiers in your Barracks and strike that Ashen Camp! You will receive a full round-by-round Battle Chronicle and loot.',
    rewardLabel: '+10 Gold · +50 Renown',
    rewardPlanks: 50,
    rewardStone: 50,
    rewardGold: 10,
    rewardRenown: 50,
    ctaLabel: 'Launch Raid',
    ctaTab: 'world',
  },
  {
    id: 'deed-7-classic-bridge',
    order: 7,
    title: 'Earn an Imperial Supply Crate',
    heraldLine: () => 'Win today\'s Daily Trial or claim a Daily Contract on /daily — every classic victory ships Supply Crates & Haste Tokens straight here!',
    rewardLabel: '+80 Planks · +50 Renown',
    rewardPlanks: 80,
    rewardStone: 40,
    rewardGold: 5,
    rewardRenown: 50,
    ctaLabel: 'Open Daily Hub',
    ctaTab: 'daily',
  },
  {
    id: 'deed-8-harbor',
    order: 8,
    title: 'Build a Harbor & Launch a Coastal Voyage',
    heraldLine: () => 'Raise a Harbor and dispatch a 15-minute Coastal Trade fleet. Want me to ping you the instant our ships return with treasure?',
    rewardLabel: '+100 Planks · +15 Gold',
    rewardPlanks: 100,
    rewardStone: 50,
    rewardGold: 15,
    rewardRenown: 55,
    ctaLabel: 'Launch Voyage',
    ctaTab: 'war',
    suggestPushOptIn: true,
  },
  {
    id: 'deed-9-academy',
    order: 9,
    title: 'Begin Your First Academy Research',
    heraldLine: () => 'Open the Imperial Academy and start a parallel technology — research runs alongside construction and persists forever.',
    rewardLabel: '+60 Stone · +40 Renown',
    rewardPlanks: 40,
    rewardStone: 60,
    rewardGold: 5,
    rewardRenown: 40,
    ctaLabel: 'Open Academy',
    ctaTab: 'academy',
  },
  {
    id: 'deed-10-watchtower',
    order: 10,
    title: 'Fortify with a Watchtower',
    heraldLine: () => 'Before your 48-hour Novice Shield fades, raise a Watchtower to boost your archers and spot enemy thieves early.',
    rewardLabel: '+80 Stone · +45 Renown',
    rewardPlanks: 40,
    rewardStone: 80,
    rewardGold: 5,
    rewardRenown: 45,
    ctaLabel: 'Build Watchtower',
    ctaTab: 'capital',
  },
  {
    id: 'deed-11-guild',
    order: 11,
    title: 'Donate to a [TAG] Guild Citadel',
    heraldLine: () => 'Set a Guild [TAG] on your profile and pool planks into a shared Guild Wonder — allies can also reinforce your walls during raids!',
    rewardLabel: '+15 Gold · +60 Renown',
    rewardPlanks: 60,
    rewardStone: 60,
    rewardGold: 15,
    rewardRenown: 60,
    ctaLabel: 'Open Guild Citadel',
    ctaTab: 'wonder',
  },
  {
    id: 'deed-12-age2',
    order: 12,
    title: 'Ascend to Age II: Frontier Colony',
    heraldLine: () => 'Your settlement is ready to expand its borders! Unlock 12×12 districts, gold smelting, Healers, and contested World Oases.',
    rewardLabel: '+150 Planks · +25 Gold · +100 Renown',
    rewardPlanks: 150,
    rewardStone: 120,
    rewardGold: 25,
    rewardRenown: 100,
    ctaLabel: 'View Capital',
    ctaTab: 'capital',
  },
])

export const ERA_CHRONICLES: Readonly<Record<CelestialSeasonSpec['eraId'], readonly EraChapterEntry[]>> = Object.freeze({
  'golden-tide': [
    { chapter: 1, title: 'Reefs of the First Cataract', thresholdPercent: 0, chronicleText: 'As the tides drop around the inner rings, sunken gold veins glimmer beneath Roman and Egyptian keels alike.' },
    { chapter: 2, title: 'The Minting Frenzy', thresholdPercent: 35, chronicleText: 'Smelters roar across every shoreline as governors race to raise Fighting Power before the first oasis clashes.' },
    { chapter: 3, title: 'Sails of the Sun-Disk', thresholdPercent: 70, chronicleText: 'Allied convoys push toward the Sunken Sanctuary while the Ashen Armada prowls the outer straits.' },
    { chapter: 4, title: 'Festival of the Golden Laurel', thresholdPercent: 100, chronicleText: 'The global treasury goal is fulfilled! Jupiter and Horus grudgingly declare a realm-wide Harvest Festival.' },
  ],
  'jade-tempest': [
    { chapter: 1, title: 'Monsoon Lanterns', thresholdPercent: 0, chronicleText: 'Eastern winds sweep fresh timber and spice routes into the frontier; Master Shen charts new sea lanes.' },
    { chapter: 2, title: 'Kilns of the Ridge', thresholdPercent: 35, chronicleText: 'Charcoal burners and terraced granaries fuel swift fleets crossing the Twin Fjords.' },
    { chapter: 3, title: 'The Dragon Watch', thresholdPercent: 70, chronicleText: 'Guild Rallies converge on contested Regional Monuments as storm clouds gather over the outer rings.' },
    { chapter: 4, title: 'Calm After the Gale', thresholdPercent: 100, chronicleText: 'Ch\'ih-Yu honors the united governors with clear skies and bountiful production across every colony.' },
  ],
  'emerald-awakening': [
    { chapter: 1, title: 'Paths Beneath the Canopy', thresholdPercent: 0, chronicleText: 'Lyra\'s pathfinders uncover lush highland clearings teeming with wild apiaries and ancient monoliths.' },
    { chapter: 2, title: 'Honey Mead & Watchfires', thresholdPercent: 35, chronicleText: 'Temples brim with golden mead as priests invoke forest wards across embattled border forts.' },
    { chapter: 3, title: 'Highland Reckoning', thresholdPercent: 70, chronicleText: 'Rival banners test the highland passes, earning honor and revenge chronicles in fierce raids.' },
    { chapter: 4, title: 'Blessing of Q\'nqüra', thresholdPercent: 100, chronicleText: 'The Emerald Grove blooms across the frontier, granting every governor a celebratory Renown surge!' },
  ],
  'ashen-eclipse': [
    { chapter: 1, title: 'Black Sails on the Rim', thresholdPercent: 0, chronicleText: 'The Ashen Armada surges from the outer fog with ironclad barges and stolen First-Age relics.' },
    { chapter: 2, title: 'The Four-God Truce', thresholdPercent: 35, chronicleText: 'Even Jupiter and Horus stop arguing long enough to rally guildmates around shared Citadel Wonders.' },
    { chapter: 3, title: 'Breach of the Obsidian Keep', thresholdPercent: 70, chronicleText: 'Coordinated Guild Rallies shatter the Corsair blockade across Rings II and III.' },
    { chapter: 4, title: 'Dawn Over the Sanctuary', thresholdPercent: 100, chronicleText: 'The eclipse breaks in golden light — the Eternal Frontier stands unbroken and ready for new colonies!' },
  ],
})

export function storyActForAge(age: number): EmpireStoryAct {
  const clamped = Math.max(1, Math.min(EMPIRE_STORY_ACTS.length, Math.floor(age || 1)))
  return EMPIRE_STORY_ACTS[clamped - 1]!
}

export function eraChapterForProgress(eraId: CelestialSeasonSpec['eraId'], currentValue: number, targetValue: number): EraChapterEntry {
  const pct = targetValue > 0 ? Math.min(100, Math.round((currentValue / targetValue) * 100)) : 0
  const list = ERA_CHRONICLES[eraId] ?? ERA_CHRONICLES['golden-tide']
  let active = list[0]!
  for (const ch of list) {
    if (pct >= ch.thresholdPercent) active = ch
  }
  return active
}

/** Composes a reactive, character-voiced morning greeting tailored to the player's live overnight events. */
export function composeHeraldDispatch(ctx: HeraldDispatchContext): HeraldDispatch {
  const race = HERALD_PERSONAS[ctx.favoriteCiv] ? ctx.favoriteCiv : 'roman'
  const p = { ...HERALD_PERSONAS[race], title: t('herald.title.' + race), deity: t('deity.' + race) }
  const base = {
    speaker: p.name,
    title: p.title,
    deity: p.deity,
    portrait: p.portrait,
    accent: p.accent,
  }

  if (ctx.incomingRaid) {
    return {
      ...base,
      tone: 'urgent',
      headline: `War horns on the horizon — ${ctx.incomingRaid.attackerName} marches!`,
      detail: `Scouts report an incoming legion arriving in ~${Math.max(1, Math.round(ctx.incomingRaid.minutesLeft))}m. Rally your garrison, invoke ${p.deity}'s blessing, or summon guild reinforcements!`,
      ctaLabel: 'Open War Room',
      ctaUrl: '/kingdom?tab=war',
    }
  }

  if (ctx.overtakenBy) {
    return {
      ...base,
      tone: 'urgent',
      headline: `${ctx.overtakenBy.name} just claimed your Daily Trial crown!`,
      detail: `They surged ahead by ${ctx.overtakenBy.delta.toLocaleString('en-US')} points on today's global seed. ${p.deity} insists we answer before UTC midnight.`,
      ctaLabel: 'Reclaim #1',
      ctaUrl: ctx.overtakenBy.scoreId ? `/play?daily=1&challenge=${ctx.overtakenBy.scoreId}` : '/play?daily=1',
    }
  }

  if (ctx.lastRaidDefense && !ctx.lastRaidDefense.won) {
    return {
      ...base,
      tone: 'advisory',
      headline: `Our vault held against ${ctx.lastRaidDefense.attackerName} — Peace Shield active`,
      detail: `Our Healers are tending ${ctx.lastRaidDefense.wounded} wounded settlers while our 12-hour Peace Shield protects the walls. Say the word and we march for revenge!`,
      ctaLabel: 'Inspect Battle Chronicle',
      ctaUrl: '/kingdom?tab=war',
    }
  }

  if (ctx.shieldUsedRecently) {
    return {
      ...base,
      tone: 'celebration',
      headline: `Your Streak Shield saved a ${ctx.streak}-day flame!`,
      detail: `${p.deity}'s Aegis cracked yesterday so your streak stayed unbroken. Clear a quick contract or today's trial to keep momentum soaring.`,
      ctaLabel: 'Play Today\'s Trial',
      ctaUrl: '/play?daily=1',
    }
  }

  if ((ctx.contractsReadyToClaim ?? 0) > 0) {
    return {
      ...base,
      tone: 'celebration',
      headline: `${ctx.contractsReadyToClaim} Royal Contract${ctx.contractsReadyToClaim === 1 ? '' : 's'} ready to claim!`,
      detail: `Fresh Season Renown and Builder Haste tokens await your seal. Collect them now and push your Royal Chronicle tier higher.`,
      ctaLabel: 'Claim Rewards',
      ctaUrl: '/daily#contracts',
    }
  }

  if ((ctx.overnightPlanks ?? 0) >= 40) {
    return {
      ...base,
      tone: 'warm',
      headline: `While you were away, our sawmills stacked ${Math.round(ctx.overnightPlanks!).toLocaleString('en-US')} planks!`,
      detail: `Your Eternal Capital has been humming under ${p.deity}'s favor. Collect the harvest and commission your next district or sea voyage.`,
      ctaLabel: 'Visit Eternal Capital',
      ctaUrl: '/kingdom',
    }
  }

  return {
    ...base,
    tone: 'warm',
    headline: ctx.edictTitle ? `Today's Edict: ${ctx.edictTitle}` : `Salve, Governor — the Frontier awaits!`,
    detail: ctx.streak > 0
      ? `Your ${ctx.streak}-day flame burns bright. ${p.deity} watches today's shared global seed and your Eternal Capital's borders.`
      : `Every enduring empire starts with one honest day's timber. Test today's shared global seed or expand your Eternal Capital.`,
    ctaLabel: 'Play Today\'s Trial',
    ctaUrl: '/play?daily=1',
  }
}
