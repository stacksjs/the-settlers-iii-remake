/**
 * Pure, deterministic Settlers III Eternal Empire Raid, Siege, Loot & Anti-Griefing Resolver.
 *
 * Authentic Settlers III combat factors:
 * - Kampfkraft (Gold Bar Fighting Power %, 100% -> 150%)
 * - Unit role interactions (Archers from Watchtowers, Siege breaching towers, Swordsmen/Spearmen clash)
 * - Divine Temple Blessings (Shield of Jupiter, Wall of Horus, Dragon's Fog, Forest Ward)
 * - Guild Ally Reinforcements stationed inside the defending Capital
 * - Vault protection floors (never plunders protected core) & Healer wounded recovery (60-75%)
 */

import type { Race } from './engine/faction-names'
import type { SkirmishConfig } from './skirmish-generator'
import {
  EMPTY_GARRISON,
  EMPTY_STOCK,
  type GarrisonComposition,
  type KingdomGood,
  type KingdomStock,
} from './kingdom-sim'

export type TempleBlessingId = 'none' | 'shield-of-jupiter' | 'wall-of-horus' | 'dragons-fog' | 'forest-ward'

export interface TempleBlessingSpec {
  id: TempleBlessingId
  name: string
  deity: string
  mannaCost: number
  durationHours: number
  defenseBonus: number
  offenseBonus: number
  vaultBonus: number
  description: string
}

export const TEMPLE_BLESSINGS: Readonly<Record<TempleBlessingId, TempleBlessingSpec>> = Object.freeze({
  none: {
    id: 'none',
    name: 'No Active Blessing',
    deity: 'None',
    mannaCost: 0,
    durationHours: 0,
    defenseBonus: 0,
    offenseBonus: 0,
    vaultBonus: 0,
    description: 'Invoke a temple blessing using Divine Manna.',
  },
  'shield-of-jupiter': {
    id: 'shield-of-jupiter',
    name: 'Shield of Jupiter',
    deity: 'Jupiter',
    mannaCost: 40,
    durationHours: 6,
    defenseBonus: 0.20,
    offenseBonus: 0.05,
    vaultBonus: 0.05,
    description: '+20% defensive garrison strength and +5% Vault protection for 6 hours.',
  },
  'wall-of-horus': {
    id: 'wall-of-horus',
    name: 'Wall of Horus',
    deity: 'Horus',
    mannaCost: 45,
    durationHours: 6,
    defenseBonus: 0.15,
    offenseBonus: 0,
    vaultBonus: 0.15,
    description: '+15% defense and +15% extra Vault floor protecting gold & timber for 6 hours.',
  },
  'dragons-fog': {
    id: 'dragons-fog',
    name: 'Dragon\'s Fog',
    deity: 'Ch\'ih-Yu',
    mannaCost: 40,
    durationHours: 6,
    defenseBonus: 0.12,
    offenseBonus: 0.18,
    vaultBonus: 0,
    description: '+18% raid offense and +12% counter-ambush defense for 6 hours.',
  },
  'forest-ward': {
    id: 'forest-ward',
    name: 'Forest Ward of Q\'nqüra',
    deity: 'Q\'nqüra',
    mannaCost: 35,
    durationHours: 8,
    defenseBonus: 0.18,
    offenseBonus: 0.08,
    vaultBonus: 0.05,
    description: '+18% defense, +8% speed/offense, and +5% Vault safety for 8 hours.',
  },
})

export interface RaidEligibilityInput {
  attackerUserId: number
  attackerAge: number
  attackerPeacefulMode: boolean
  defenderUserId: number
  defenderAge: number
  defenderPeacefulMode: boolean
  defenderNoviceShieldUntil?: string | null
  defenderPeaceShieldUntil?: string | null
  lastRaidByAttackerAt?: string | null
  isRevengeRaid?: boolean
  attackerGuildTag?: string
  defenderGuildTag?: string
  now?: Date
}

export interface RaidEligibilityResult {
  allowed: boolean
  reason?: string
  dropsAttackerShield: boolean
}

/** Anti-griefing raid rules ensuring competitive, fair PvP without bullying. */
export function validateRaidEligibility(input: RaidEligibilityInput): RaidEligibilityResult {
  const nowMs = (input.now ?? new Date()).getTime()
  if (input.attackerUserId === input.defenderUserId) {
    return { allowed: false, reason: 'You cannot raid your own settlement.', dropsAttackerShield: false }
  }
  if (input.attackerGuildTag && input.defenderGuildTag && input.attackerGuildTag === input.defenderGuildTag) {
    return { allowed: false, reason: 'You cannot raid a fellow [TAG] guildmate — send Reinforcements or Trade instead!', dropsAttackerShield: false }
  }
  if (input.attackerPeacefulMode) {
    return { allowed: false, reason: 'Peaceful Governor mode is enabled. Switch off Peaceful Mode to raid other empires.', dropsAttackerShield: false }
  }
  if (input.defenderPeacefulMode) {
    return { allowed: false, reason: 'This commander is under Peaceful Governor protection.', dropsAttackerShield: false }
  }
  if (input.defenderNoviceShieldUntil && Date.parse(input.defenderNoviceShieldUntil) > nowMs) {
    return { allowed: false, reason: 'This settlement is protected by a 48-hour Novice Shield.', dropsAttackerShield: false }
  }
  if (!input.isRevengeRaid && input.defenderPeaceShieldUntil && Date.parse(input.defenderPeaceShieldUntil) > nowMs) {
    return { allowed: false, reason: 'This settlement is currently protected by an active Peace Shield.', dropsAttackerShield: false }
  }
  if (!input.isRevengeRaid) {
    const atkBracket = Math.min(5, input.attackerAge)
    const defBracket = Math.min(5, input.defenderAge)
    if (atkBracket - defBracket > 2) {
      return { allowed: false, reason: `Fair bracket rule: Age ${input.attackerAge} empires cannot raid Age ${input.defenderAge} settlements.`, dropsAttackerShield: false }
    }
    const atkPower = Number((input as { attackerPower?: number }).attackerPower ?? 0)
    const defPower = Number((input as { defenderPower?: number }).defenderPower ?? 0)
    if (atkPower > 0 && defPower >= 500 && atkPower > defPower * 2.5) {
      return { allowed: false, reason: 'Fair bracket rule: your Empire Power exceeds 2.5× this defender\'s strength.', dropsAttackerShield: false }
    }
  }
  if (!input.isRevengeRaid && input.lastRaidByAttackerAt) {
    const elapsedMs = nowMs - Date.parse(input.lastRaidByAttackerAt)
    if (Number.isFinite(elapsedMs) && elapsedMs < 12 * 3600_000) {
      return { allowed: false, reason: 'Target cooldown active: wait 12 hours before raiding the same empire again.', dropsAttackerShield: false }
    }
  }
  return { allowed: true, dropsAttackerShield: !input.isRevengeRaid }
}

export type RaidStance = 'balanced' | 'phalanx' | 'volley-screen' | 'siege-breach'

export interface CombatSideInput {
  civilization?: Race
  units: GarrisonComposition
  reinforcements?: GarrisonComposition
  goldBars: number
  steelTechLevel?: number
  siegeTechLevel?: number
  healerTechLevel?: number
  aegisTechLevel?: number
  healerTentLevel?: number
  watchtowerLevels?: number
  castleLevel?: number
  wonderLevel?: number
  watchtowerAdjBonus?: number
  castleAdjBonus?: number
  barracksAdjBonus?: number
  veteranRank?: number
  blessing?: TempleBlessingId
  stance?: RaidStance
}

export interface RaidCombatInput {
  seed: number
  attacker: CombatSideInput
  defender: CombatSideInput
  defenderStock: KingdomStock
  defenderVaultFloor: number
  defenderVaultRatio?: number
  attackerAge: number
  defenderAge: number
  isPvE?: boolean
}

export interface RaidCombatRound {
  round: number
  phase: 'opening-volley' | 'siege-breach' | 'melee-clash' | 'plunder'
  summary: string
  attackerPower: number
  defenderPower: number
}

export interface RaidCombatResult {
  winner: 'attacker' | 'defender'
  attackerKampfkraftPct: number
  defenderKampfkraftPct: number
  rounds: RaidCombatRound[]
  attackerLosses: GarrisonComposition
  attackerSurvivors: GarrisonComposition
  defenderLosses: GarrisonComposition
  defenderWounded: GarrisonComposition
  defenderSurvivors: GarrisonComposition
  reinforcementLossRatio: number
  reinforcementWoundedRatio: number
  towerBreached: boolean
  miracleNote?: string
  loot: Partial<KingdomStock>
  totalLootUnits: number
  warSpoils: { renown: number, relicShards: number }
  honorDeltaAttacker: number
  honorDeltaDefender: number
  grantPeaceShieldHours: number
}

/** Evaluates Settlers III Watchtower & Dragon's Fog counter-espionage against incoming scouts. */
export function evaluateScoutCounterplay(params: {
  watchtowerLevels: number
  defenderBlessing: TempleBlessingId
  attackerSpeedTech: number
  seed: number
}): { outcome: 'clear' | 'obscured' | 'intercepted', counterScore: number } {
  const counterScore = Math.max(0, params.watchtowerLevels * 15 + (params.defenderBlessing === 'dragons-fog' ? 35 : 0) - params.attackerSpeedTech * 5)
  const roll = (seededFactor(params.seed, 17) - 0.94) / 0.12 // 0..1
  if (counterScore >= 65 && roll < 0.45) return { outcome: 'intercepted', counterScore }
  if (counterScore >= 30 && roll < 0.65) return { outcome: 'obscured', counterScore }
  return { outcome: 'clear', counterScore }
}

function kampfkraftMultiplier(goldBars: number, priests = 0, romanPantheon = false): number {
  const safe = Math.max(0, Math.floor(goldBars))
  const maxBonus = romanPantheon ? 0.6 : 0.5
  const priestAura = Math.min(0.16, Math.max(0, Math.floor(priests)) * 0.02)
  return 1 + Math.min(maxBonus, safe * 0.015) + priestAura
}

function combineUnits(a: GarrisonComposition, b?: GarrisonComposition): GarrisonComposition {
  if (!b) return { ...a }
  return {
    swordsmen: a.swordsmen + b.swordsmen,
    archers: a.archers + b.archers,
    spearmen: a.spearmen + b.spearmen,
    priests: a.priests + b.priests,
    siege: a.siege + b.siege,
    donkeys: a.donkeys + b.donkeys,
    ships: a.ships + b.ships,
  }
}

function seededFactor(seed: number, step: number): number {
  let x = (seed ^ Math.imul(step + 1, 0x9E3779B1)) >>> 0
  x = Math.imul(x ^ (x >>> 16), 0x85EBCA6B) >>> 0
  x = Math.imul(x ^ (x >>> 13), 0xC2B2AE35) >>> 0
  const norm = ((x ^ (x >>> 16)) >>> 0) / 0xFFFFFFFF
  return 0.94 + norm * 0.12 // deterministic +-6% tactical variance
}

function scaleLosses(units: GarrisonComposition, ratio: number): { lost: GarrisonComposition, survived: GarrisonComposition } {
  const r = Math.max(0, Math.min(1, ratio))
  const lost = EMPTY_GARRISON()
  const survived = EMPTY_GARRISON()
  for (const key of ['swordsmen', 'archers', 'spearmen', 'priests', 'siege', 'donkeys', 'ships'] as const) {
    const count = Math.max(0, Math.floor(units[key]))
    const lossMult = key === 'donkeys' || key === 'ships' ? r * 0.35 : r
    const l = Math.min(count, Math.round(count * lossMult))
    lost[key] = l
    survived[key] = count - l
  }
  return { lost, survived }
}

const PLUNDERABLE_GOODS: readonly KingdomGood[] = [
  'gold',
  'iron',
  'planks',
  'stone',
  'coal',
  'goldOre',
  'ironOre',
  'bread',
  'sacredDrink',
  'logs',
  'grain',
]

/** Deterministic, inspectable multi-round Settlers III Raid & Siege resolver. */
export function resolveSettlersRaid(input: RaidCombatInput): RaidCombatResult {
  const atkBless = TEMPLE_BLESSINGS[input.attacker.blessing ?? 'none']
  const defBless = TEMPLE_BLESSINGS[input.defender.blessing ?? 'none']
  const atkCiv: Race = input.attacker.civilization ?? 'roman'
  const defCiv: Race = input.defender.civilization ?? 'roman'
  const defCombined = combineUnits(input.defender.units, input.defender.reinforcements)

  const atkKk = kampfkraftMultiplier(input.attacker.goldBars, input.attacker.units.priests, atkCiv === 'roman' && (input.attacker.wonderLevel ?? 0) > 0)
  const defKk = kampfkraftMultiplier(input.defender.goldBars, defCombined.priests, defCiv === 'roman' && (input.defender.wonderLevel ?? 0) > 0)

  const atkVetMult = 1 + Math.max(0, Math.min(2, (input.attacker.veteranRank ?? 1) - 1)) * 0.15
  const defVetMult = 1 + Math.max(0, Math.min(2, (input.defender.veteranRank ?? 1) - 1)) * 0.15
  const atkBarracksMult = 1 + Math.max(0, Math.min(0.45, input.attacker.barracksAdjBonus ?? 0)) * 0.35
  const defBarracksMult = 1 + Math.max(0, Math.min(0.45, input.defender.barracksAdjBonus ?? 0)) * 0.35
  const atkTech = (1 + Math.max(0, input.attacker.steelTechLevel ?? 0) * 0.04 + atkBless.offenseBonus) * atkVetMult * atkBarracksMult
  const defTech = (1 + Math.max(0, input.defender.steelTechLevel ?? 0) * 0.04 + defBless.defenseBonus) * defVetMult * defBarracksMult
  const romanFortMult = defCiv === 'roman' ? 1.15 : 1
  const defWonderLvl = input.defender.wonderLevel ?? 0
  const romanWonderFort = defCiv === 'roman' && defWonderLvl > 0 ? 0.10 : 0
  const aegisWonderBonus = defWonderLvl > 0 ? 0.08 + romanWonderFort + Math.min(0.12, (defWonderLvl - 1) * 0.02) + (input.defender.aegisTechLevel ?? 0) * 0.025 : 0
  const fortAdjMult = 1 + Math.max(0, Math.min(0.45, (input.defender.watchtowerAdjBonus ?? 0) + (input.defender.castleAdjBonus ?? 0))) * 0.5
  const rawFortBonus = Math.min(1.05, ((input.defender.watchtowerLevels ?? 0) * 0.12 + (input.defender.castleLevel ?? 0) * 0.25) * romanFortMult * fortAdjMult + aegisWonderBonus)
  const atkStance: RaidStance = input.attacker.stance ?? 'balanced'
  const defStance: RaidStance = input.defender.stance ?? 'balanced'
  const stanceVolleyAtk = atkStance === 'volley-screen' ? 1.14 : atkStance === 'phalanx' ? 0.96 : 1
  const stanceVolleyDef = defStance === 'volley-screen' ? 1.12 : 1
  const stanceSiegeAtk = atkStance === 'siege-breach' ? 1.18 : 1
  const stancePhalanxAtk = atkStance === 'phalanx' ? 1.12 : atkStance === 'siege-breach' ? 0.95 : 1
  const stancePhalanxDef = defStance === 'phalanx' ? 1.12 : 1

  // Settlers III tactical unit counter-play triangle: Spearmen > Swordsmen > Archers > Spearmen (capped +-12%)
  const counterAdvantage = (mine: GarrisonComposition, theirs: GarrisonComposition): number => {
    const myTotal = Math.max(1, mine.swordsmen + mine.archers + mine.spearmen)
    const theirTotal = Math.max(1, theirs.swordsmen + theirs.archers + theirs.spearmen)
    const spShare = mine.spearmen / myTotal
    const swShare = mine.swordsmen / myTotal
    const arShare = mine.archers / myTotal
    const tSp = theirs.spearmen / theirTotal
    const tSw = theirs.swordsmen / theirTotal
    const tAr = theirs.archers / theirTotal
    const edge = (spShare * tSw + swShare * tAr + arShare * tSp) - (swShare * tSp + arShare * tSw + spShare * tAr)
    return 1 + Math.max(-0.12, Math.min(0.12, edge * 0.45))
  }
  const atkCounterMult = counterAdvantage(input.attacker.units, defCombined)
  const defCounterMult = counterAdvantage(defCombined, input.attacker.units)

  const asianSiegeMult = (atkCiv === 'asian' ? 1.25 : 1) * stanceSiegeAtk
  const asianPriestFireBonus = (atkCiv === 'asian' && input.attacker.units.priests >= 1) ? 0.08 : 0
  const siegeMitigation = Math.min(rawFortBonus, input.attacker.units.siege * (0.14 + (input.attacker.siegeTechLevel ?? 0) * 0.01) * asianSiegeMult + asianPriestFireBonus)
  const effectiveFort = Math.max(0, rawFortBonus - siegeMitigation)

  const atkArcherMult = (atkCiv === 'amazon' ? 1.2 : 1) * (atkCiv === 'egyptian' && input.attacker.units.priests >= 1 ? 1.1 : 1) * stanceVolleyAtk
  const defArcherMult = (defCiv === 'amazon' ? 1.2 : 1) * (defCiv === 'egyptian' && defCombined.priests >= 1 ? 1.1 : 1) * stanceVolleyDef
  const atkSwordMult = atkCiv === 'roman' ? 1.15 : 1
  const defSwordMult = (defCiv === 'roman' ? 1.15 : 1) * (atkCiv === 'roman' && input.attacker.units.priests >= 1 ? 0.92 : 1)
  const miracleNote = input.attacker.units.priests >= 1
    ? (atkCiv === 'roman'
        ? 'Jupiter\'s Bolt weakened enemy melee (-8%)'
        : atkCiv === 'egyptian'
            ? 'Horus Sand-Aegis bolstered archers (+10%)'
            : atkCiv === 'asian'
                ? 'Ch\'ih-Yu Fireball scorched fortifications (-8% fort)'
                : 'Q\'nqüra Forest Mend restored 35% of fallen attackers')
    : undefined

  const rounds: RaidCombatRound[] = []

  // Round 1: Opening Archer & Priest Volley
  const r1Atk = Math.round((input.attacker.units.archers * 14 * atkArcherMult + input.attacker.units.priests * 12) * atkKk * atkTech * seededFactor(input.seed, 1))
  const r1Def = Math.round((defCombined.archers * 16 * defArcherMult + defCombined.priests * 12) * defKk * defTech * (1 + effectiveFort * 0.6) * seededFactor(input.seed, 2))
  rounds.push({
    round: 1,
    phase: 'opening-volley',
    summary: `Archers and priests exchange volleys (${r1Atk} vs ${r1Def} power; towers add +${Math.round(effectiveFort * 100)}%).`,
    attackerPower: r1Atk,
    defenderPower: r1Def,
  })

  // Round 2: Siege Breach & Pike Wall
  const r2Atk = Math.round((input.attacker.units.siege * 52 * asianSiegeMult + input.attacker.units.spearmen * 10) * atkKk * atkTech * seededFactor(input.seed, 3))
  const r2Def = Math.round((defCombined.spearmen * 12 + (input.defender.watchtowerLevels ?? 0) * 16 * romanFortMult + (input.defender.castleLevel ?? 0) * 40) * defKk * defTech * seededFactor(input.seed, 4))
  rounds.push({
    round: 2,
    phase: 'siege-breach',
    summary: siegeMitigation > 0
      ? `Siege engines reduced fortification bonus by ${Math.round(siegeMitigation * 100)}% (${r2Atk} vs ${r2Def}).`
      : `Vanguard tests the outer border towers (${r2Atk} vs ${r2Def}).`,
    attackerPower: r2Atk,
    defenderPower: r2Def,
  })

  // Sequential momentum attrition into Round 3: winning R1+R2 grants up to +-12% melee morale swing
  const earlyAtk = r1Atk + r2Atk
  const earlyDef = r1Def + r2Def
  const earlyTotal = Math.max(1, earlyAtk + earlyDef)
  const atkMomentum = 1 + Math.max(-0.12, Math.min(0.12, ((earlyAtk - earlyDef) / earlyTotal) * 0.24))
  const defMomentum = 1 + Math.max(-0.12, Math.min(0.12, ((earlyDef - earlyAtk) / earlyTotal) * 0.24))

  // Round 3: Main Legion Clash (Swordsmen lead the melee frontline; Spearmen hold counter-rank; Archers support)
  const r3Atk = Math.round((input.attacker.units.swordsmen * 22 * atkSwordMult + input.attacker.units.spearmen * 11 * stancePhalanxAtk + input.attacker.units.archers * 6) * atkKk * atkTech * atkMomentum * atkCounterMult * seededFactor(input.seed, 5))
  const r3Def = Math.round((defCombined.swordsmen * 22 * defSwordMult + defCombined.spearmen * 12 * stancePhalanxDef + defCombined.archers * 7) * defKk * defTech * defMomentum * defCounterMult * (1 + effectiveFort) * seededFactor(input.seed, 6))
  rounds.push({
    round: 3,
    phase: 'melee-clash',
    summary: `Swordsmen and spearmen clash in the settlement square (${r3Atk} vs ${r3Def}).`,
    attackerPower: r3Atk,
    defenderPower: r3Def,
  })

  const totalAtk = Math.max(1, r1Atk + r2Atk + r3Atk)
  const totalDef = Math.max(1, r1Def + r2Def + r3Def)
  const winner: 'attacker' | 'defender' = totalAtk > totalDef ? 'attacker' : 'defender'

  const atkLossRatio = winner === 'attacker'
    ? Math.min(0.50, (totalDef / totalAtk) * 0.40)
    : Math.min(0.80, 0.44 + (1 - totalAtk / totalDef) * 0.34)
  const defLossRatio = winner === 'defender'
    ? Math.min(0.45, (totalAtk / totalDef) * 0.35)
    : Math.min(0.75, 0.38 + (1 - totalDef / totalAtk) * 0.32)

  const atkOutcome = scaleLosses(input.attacker.units, atkLossRatio)
  // Amazon Forest Mend priest miracle recovers 35% of fallen attacker troops back into survivors!
  if (atkCiv === 'amazon' && input.attacker.units.priests >= 1) {
    for (const key of ['swordsmen', 'archers', 'spearmen', 'priests'] as const) {
      const mended = Math.round(atkOutcome.lost[key] * 0.35)
      atkOutcome.lost[key] = Math.max(0, atkOutcome.lost[key] - mended)
      atkOutcome.survived[key] += mended
    }
  }
  const defRawOutcome = scaleLosses(input.defender.units, defLossRatio)

  // Healer Sanctuary gating: base 20% novice recovery without Healer Tent, 45% + 5%/lvl + tech + priest aura when built!
  const healerTentLvl = input.defender.healerTentLevel ?? 1
  const amazonHealBonus = defCiv === 'amazon' ? 0.08 : 0
  const priestHealBonus = Math.min(0.10, defCombined.priests * 0.02)
  const baseRecovery = healerTentLvl > 0
    ? 0.45 + Math.min(0.20, healerTentLvl * 0.05) + Math.max(0, input.defender.healerTechLevel ?? 0) * 0.025 + amazonHealBonus + priestHealBonus
    : 0.20 + priestHealBonus
  const woundedRecoveryPct = Math.min(0.80, baseRecovery)
  const defenderWounded = EMPTY_GARRISON()
  const defenderLosses = EMPTY_GARRISON()
  for (const key of ['swordsmen', 'archers', 'spearmen', 'priests', 'siege', 'donkeys', 'ships'] as const) {
    const rawLost = defRawOutcome.lost[key]
    if (key === 'siege' || key === 'ships' || key === 'donkeys') {
      defenderLosses[key] = rawLost
      defenderWounded[key] = 0
    }
    else {
      const w = Math.round(rawLost * woundedRecoveryPct)
      defenderWounded[key] = w
      defenderLosses[key] = rawLost - w
    }
  }

  // Round 4: Vault-Safe Cargo-Capped Plunder (percentage-aware per-good protection so excess Gold carries real Kampfkraft stakes)
  const loot: Partial<KingdomStock> = {}
  let totalLootUnits = 0
  if (winner === 'attacker') {
    const marchBonusMult = 1 + Math.max(0, input.attacker.siegeTechLevel ?? 0) * 0.02
    const cargoCap = Math.round(Math.max(
      50,
      atkOutcome.survived.donkeys * 48
      + atkOutcome.survived.ships * 95
      + (atkOutcome.survived.swordsmen + atkOutcome.survived.spearmen + atkOutcome.survived.archers) * 10,
    ) * marchBonusMult)
    const baseVaultFloor = Math.round(input.defenderVaultFloor * (1 + defBless.vaultBonus))
    let remainingCap = cargoCap
    for (const good of PLUNDERABLE_GOODS) {
      if (remainingCap <= 0) break
      const stock = Math.max(0, Math.floor(input.defenderStock[good] ?? 0))
      const goodVaultFloor = (good === 'gold' || good === 'manna')
        ? Math.round(baseVaultFloor * 0.12)
        : (good === 'iron' || good === 'weapons')
            ? Math.round(baseVaultFloor * 0.4)
            : baseVaultFloor
      const unprotected = Math.max(0, stock - goodVaultFloor)
      if (unprotected <= 0) continue
      const maxTake = Math.floor(unprotected * 0.28)
      const taken = Math.min(remainingCap, maxTake)
      if (taken > 0) {
        loot[good] = taken
        totalLootUnits += taken
        remainingCap -= taken
      }
    }
  }

  rounds.push({
    round: 4,
    phase: 'plunder',
    summary: winner === 'attacker'
      ? (totalLootUnits > 0
          ? `Raiders carried off ${totalLootUnits} unprotected goods; the Vault preserved core reserves.`
          : 'Raiders broke the gate, but the Defender\'s Storage Vault protected every reserve!')
      : 'Defenders held the ramparts and drove the raiding column back to the frontier!',
    attackerPower: totalAtk,
    defenderPower: totalDef,
  })

  const atkU = input.attacker.units
  const atkCombatUnits = (atkU.swordsmen ?? 0) + (atkU.archers ?? 0) + (atkU.spearmen ?? 0) + (atkU.priests ?? 0) + (atkU.siege ?? 0)
  const defCombatUnits = defCombined.swordsmen + defCombined.archers + defCombined.spearmen + defCombined.priests + defCombined.siege
  // V12: Symmetric anti-win-trade guard blocks both 0-defender farming and 1-spearman suicide Honor feeding
  const antiWinTradeMult = !input.isPvE && Math.min(atkCombatUnits, defCombatUnits) < 5 ? 0.2 : 1
  const ageDiff = input.defenderAge - input.attackerAge
  const honorBase = input.isPvE ? 10 : Math.max(3, Math.round(Math.max(8, 25 + ageDiff * 10) * antiWinTradeMult))
  const honorDeltaAttacker = winner === 'attacker' ? honorBase : -Math.round(honorBase * 0.4)
  const honorDeltaDefender = winner === 'defender' ? Math.round(honorBase * 1.1) : -Math.round(honorBase * 0.2)
  const warSpoils = winner === 'attacker'
    ? (input.isPvE
        ? { renown: 20, relicShards: Math.max(1, Math.floor(input.defenderAge / 2)) }
        : defCombatUnits < 5
            ? { renown: 10, relicShards: 0 }
            : { renown: Math.max(30, 45 + ageDiff * 10), relicShards: Math.max(1, Math.floor((input.defenderAge + 1) / 2)) })
    : { renown: 0, relicShards: 0 }
  const towerBreached = siegeMitigation >= 0.22 && (r2Atk > r2Def || winner === 'attacker') && (input.defender.watchtowerLevels ?? 0) > 0

  return {
    winner,
    attackerKampfkraftPct: Math.round(atkKk * 100),
    defenderKampfkraftPct: Math.round(defKk * 100),
    rounds,
    attackerLosses: atkOutcome.lost,
    attackerSurvivors: atkOutcome.survived,
    defenderLosses,
    defenderWounded,
    defenderSurvivors: defRawOutcome.survived,
    reinforcementLossRatio: defLossRatio,
    reinforcementWoundedRatio: woundedRecoveryPct,
    towerBreached,
    miracleNote,
    loot,
    totalLootUnits,
    warSpoils,
    honorDeltaAttacker,
    honorDeltaDefender,
    grantPeaceShieldHours: (!input.isPvE && winner === 'attacker') ? 12 : 0,
  }
}

/** Builds a deterministic live Settlers III SkirmishConfig backed by real Kingdom Watchtowers, Veteran Rank, and Kampfkraft. */
export function buildLiveSiegeConfig(params: {
  seed: number
  attackerCiv: Race
  defenderCiv: Race
  defenderName: string
  defenderAge: number
  defenderWatchtowers?: number
  defenderVeteranRank?: number
  defenderGoldBars?: number
  attackerHardcore?: boolean
}): SkirmishConfig {
  const templates = ['highlands', 'riverlands', 'oasis', 'mirror', 'volcanic-ring'] as const
  const template = templates[Math.abs(params.seed) % templates.length]!
  const fortified = (params.defenderWatchtowers ?? 0) >= 3 || (params.defenderVeteranRank ?? 1) >= 3
  return {
    seed: Math.max(1000, Math.abs(params.seed)),
    template,
    size: params.defenderAge >= 3 ? 'medium' : 'small',
    resources: (params.defenderGoldBars ?? 0) >= 15 ? 'high' : 'medium',
    army: 'patrol',
    victory: 'elimination',
    combatRules: {
      gatehouseDoors: (params.defenderWatchtowers ?? 0) >= 2,
      pikemanArmor: true,
      elevationBonus: true,
      gemWealth: true,
      factionSiegeEffects: true,
    },
    players: [
      { name: 'Your Legion', civilization: params.attackerCiv, controller: 'human', team: 1, ...(params.attackerHardcore ? { hardcore: true } : {}) },
      {
        name: params.defenderName || 'Frontier Garrison',
        civilization: params.defenderCiv,
        controller: 'computer',
        team: 2,
        difficulty: params.defenderAge >= 4 || fortified ? 'hard' : 'normal',
        personality: fortified ? 'unyielding' : params.defenderAge >= 3 ? 'balanced' : 'boomer',
        ...(fortified ? { hardcore: true } : {}),
      },
    ],
  }
}

export function emptyLootStock(): KingdomStock {
  return EMPTY_STOCK()
}
