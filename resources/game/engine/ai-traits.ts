import type { Observation } from './ai'
import type { Command } from './state'
import { distance } from './geometry'

export type AITraitId =
  | 'frontGarrison'
  | 'rotatingTowers'
  | 'waves'
  | 'pincer'
  | 'formation'
  | 'thiefRaid'
  | 'woundedWithdraw'
  | 'holdLine'
  | 'exposedTowers'
  | 'goldGuard'
  | 'goldRaid'
  | 'economicTargets'
  | 'reinforceThreatened'

export type AICharacterId = 'hothead' | 'unyielding' | 'legion' | 'skirmisher'

export interface AICharacterSpec {
  id: AICharacterId
  label: string
  civilization: 'egyptian' | 'asian' | 'roman' | 'amazon'
  description: string
  traits: readonly AITraitId[]
  attackRatioOffset: number
  withdrawHealthRatio: number
  calmTicks: number
  waveTicks: number
}

export const AI_CHARACTERS: Record<AICharacterId, AICharacterSpec> = {
  hothead: {
    id: 'hothead',
    label: 'Hothead (Egyptians)',
    civilization: 'egyptian',
    description: 'Strips rear garrisons, hunts exposed towers and enemy gold hoards, and commits without retreating.',
    traits: ['frontGarrison', 'thiefRaid', 'exposedTowers', 'goldRaid'],
    attackRatioOffset: -2,
    withdrawHealthRatio: 0,
    calmTicks: 0,
    waveTicks: 0,
  },
  unyielding: {
    id: 'unyielding',
    label: 'Unyielding (Asians)',
    civilization: 'asian',
    description: 'Rotates border garrisons, guards gold vaults, reinforces threatened towers, and holds firm lines.',
    traits: ['rotatingTowers', 'holdLine', 'goldGuard', 'reinforceThreatened'],
    attackRatioOffset: 0,
    withdrawHealthRatio: 0.25,
    calmTicks: 0,
    waveTicks: 0,
  },
  legion: {
    id: 'legion',
    label: 'Legion (Romans)',
    civilization: 'roman',
    description: 'Guards gold reserves, reinforces threatened frontiers, and launches coordinated pincer waves.',
    traits: ['waves', 'pincer', 'woundedWithdraw', 'goldGuard', 'reinforceThreatened'],
    attackRatioOffset: 1,
    withdrawHealthRatio: 0.35,
    calmTicks: 1200,
    waveTicks: 600,
  },
  skirmisher: {
    id: 'skirmisher',
    label: 'Skirmisher (Amazons)',
    civilization: 'amazon',
    description: 'Screens bowmen ahead of melee, strikes exposed towers and economic hubs, and withdraws wounded troops.',
    traits: ['formation', 'thiefRaid', 'woundedWithdraw', 'exposedTowers', 'economicTargets'],
    attackRatioOffset: 2,
    withdrawHealthRatio: 0.45,
    calmTicks: 0,
    waveTicks: 0,
  },
}

/** Default signature character for each Settlers III civilization. */
export function characterForCivilization(civ: string): AICharacterId {
  switch (civ) {
    case 'egyptian': return 'hothead'
    case 'asian': return 'unyielding'
    case 'amazon': return 'skirmisher'
    default: return 'legion'
  }
}

/** Deterministic wave phase check: returns true when an attack wave window is open. */
export function isWaveActive(tick: number, calmTicks: number, waveTicks: number): boolean {
  if (calmTicks <= 0 || waveTicks <= 0) return true
  const cycle = calmTicks + waveTicks
  return (tick % cycle) >= calmTicks
}

type Order = Pick<Command, 'type'> & Record<string, unknown>

export const ECONOMIC_TARGET_BUILDINGS = new Set([
  'weaponsmith',
  'toolsmith',
  'iron-smelter',
  'gold-smelter',
  'iron-mine',
  'gold-mine',
  'coal-mine',
  'small-temple',
  'large-temple',
  'barracks',
])

const isHostile = (o: Observation, other: number): boolean => {
  if (other === o.player) return false
  const key = o.player < other ? `${o.player}:${other}` : `${other}:${o.player}`
  return (o.view.diplomacy?.[key] ?? 'war') === 'war'
}

/** Converts a map tile index into a Point. */
function stackPoint(tile: number, width: number): { x: number, y: number } {
  return { x: tile % width, y: Math.floor(tile / width) }
}

/** Resolves numeric garrison capacity for both flat and split-slot military buildings. */
function garrisonCapacity(g: number | { infantry: number, bowmen: number } | undefined): number {
  if (typeof g === 'number') return g
  if (g && typeof g === 'object') return g.infantry + g.bowmen
  return 1
}

/** True when an own fort stands guard over visible own gold stacks or a gold smelter. */
export function isGoldGuardedFort(
  o: Observation,
  fort: Observation['view']['buildings'][number],
): boolean {
  const { view } = o
  for (const s of view.stacks) {
    if (s.owner === o.player && s.good === 'gold' && distance(stackPoint(s.tile, o.width), fort) <= 14) return true
  }
  for (const b of view.buildings) {
    if (b.owner === o.player && b.phase === 'active' && (b.type === 'gold-smelter' || b.type === 'gold-mine') && distance(b, fort) <= 14) {
      return true
    }
  }
  return false
}

/**
 * Scores a visible hostile military building strictly from PlayerView data using Wave-2 traits:
 * - `exposedTowers`: rewards isolated towers with few nearby supporting forts or defenders
 * - `goldRaid`: rewards forts guarding visible enemy gold stacks or gold smelters/mines
 * - `economicTargets`: rewards forts protecting high-value enemy industry/temples/barracks
 */
export function scoreAttackTarget(
  o: Observation,
  fort: Observation['view']['buildings'][number],
  traits: readonly AITraitId[],
): number {
  const { view } = o
  let score = fort.type === 'small-tower' ? 16 : fort.type === 'large-tower' ? 12 : 10
  const isMilitary = (type: string): boolean => !!o.rules.buildings.find(r => r.id === type)?.garrison

  if (traits.includes('exposedTowers')) {
    let supportingForts = 0
    for (const other of view.buildings) {
      if (other.id !== fort.id && other.owner === fort.owner && other.phase === 'active' && isMilitary(other.type) && distance(other, fort) <= 18) {
        supportingForts++
      }
    }
    let nearbyDefenders = 0
    for (const s of view.settlers) {
      if (s.owner === fort.owner && s.rank !== undefined && !s.inside && distance(s, fort) <= 12) {
        nearbyDefenders++
      }
    }
    score += Math.max(-15, 35 - supportingForts * 14 - nearbyDefenders * 6)
  }

  if (traits.includes('goldRaid')) {
    let goldBonus = 0
    for (const st of view.stacks) {
      if (st.owner === fort.owner && st.good === 'gold' && distance(stackPoint(st.tile, o.width), fort) <= 14) {
        goldBonus += 18
      }
    }
    for (const b of view.buildings) {
      if (b.owner === fort.owner && b.phase === 'active' && (b.type === 'gold-smelter' || b.type === 'gold-mine') && distance(b, fort) <= 14) {
        goldBonus += 22
      }
    }
    score += Math.min(60, goldBonus)
  }

  if (traits.includes('economicTargets')) {
    let econBonus = 0
    for (const b of view.buildings) {
      if (b.owner === fort.owner && b.phase === 'active' && ECONOMIC_TARGET_BUILDINGS.has(b.type) && distance(b, fort) <= 14) {
        econBonus += 14
      }
    }
    score += Math.min(56, econBonus)
  }

  return score
}

/** Deterministic highest-value attack target selection from visible enemy forts. */
export function selectBestAttackTarget(
  o: Observation,
  enemyForts: readonly Observation['view']['buildings'][number][],
  traits: readonly AITraitId[],
): Observation['view']['buildings'][number] | undefined {
  let best: Observation['view']['buildings'][number] | undefined
  let bestScore = -Infinity
  for (const fort of enemyForts) {
    const score = scoreAttackTarget(o, fort, traits)
    if (score > bestScore || (score === bestScore && (!best || fort.id < best.id))) {
      bestScore = score
      best = fort
    }
  }
  return best
}

const THIEF_LOOT_PRIORITY: Record<string, number> = {
  gold: 100,
  gems: 95,
  iron: 75,
  sword: 70,
  bow: 70,
  spear: 65,
  coal: 50,
}

/**
 * Recommends a counter-unit barracks recruitment mix strictly from visible hostile soldiers.
 * Returns null when fewer than 3 enemy soldiers are currently visible.
 */
export function recommendCounterRatios(o: Observation): Record<string, number> | null {
  let swords = 0, pikes = 0, bows = 0
  for (const s of o.view.settlers) {
    if (s.owner === o.player || s.rank === undefined || !isHostile(o, s.owner)) continue
    if (s.profession === 'swordsman') swords++
    else if (s.profession === 'pikeman') pikes++
    else if (s.profession === 'bowman') bows++
  }
  const total = swords + pikes + bows
  if (total < 3) return null
  if (swords / total >= 0.5) return { swordsman: 20, pikeman: 45, bowman: 35 }
  if (bows / total >= 0.5) return { swordsman: 55, pikeman: 15, bowman: 30 }
  if (pikes / total >= 0.5) return { swordsman: 25, pikeman: 15, bowman: 60 }
  return { swordsman: 35, pikeman: 25, bowman: 40 }
}

/** Dispatches idle own thieves toward the highest-value visible hostile pile (gold > iron > weapons). */
export function decideThiefGoldRaid(o: Observation): Order[] {
  const idleThieves = o.view.settlers.filter(s =>
    s.owner === o.player && s.profession === 'thief' && s.action === 'idle' && !s.inside && s.aboard === undefined && !s.cargo,
  )
  if (!idleThieves.length) return []
  let bestStack: Observation['view']['stacks'][number] | undefined
  let bestValue = 0
  for (const st of o.view.stacks) {
    if (st.owner === o.player || !isHostile(o, st.owner) || st.amount < 1) continue
    const val = THIEF_LOOT_PRIORITY[st.good] ?? 10
    if (val > bestValue || (val === bestValue && (!bestStack || st.tile < bestStack.tile))) {
      bestValue = val
      bestStack = st
    }
  }
  if (!bestStack) return []
  const pt = stackPoint(bestStack.tile, o.width)
  return [{ type: 'thief', thief: idleThieves[0]!.id, x: pt.x, y: pt.y, steal: true }]
}

/**
 * Detects coal-scarce Roman/Asian islands where timber is active and iron/gold smelting
 * is needed (or underway), yet no coal mine exists — recommending a Charcoal Maker fallback.
 */
export function shouldBuildCharcoalBackup(o: Observation): boolean {
  const { view, player } = o
  const hasCharcoalRule = o.rules.buildings.some(r => r.id === 'charcoal-maker')
  if (!hasCharcoalRule) return false
  let sawmills = 0, woodcutters = 0, coalMines = 0, charcoalMakers = 0, metalDemand = 0
  for (const b of view.buildings) {
    if (b.owner !== player) continue
    if (b.type === 'sawmill' && b.phase === 'active') sawmills++
    else if (b.type === 'woodcutter' && b.phase === 'active') woodcutters++
    else if (b.type === 'coal-mine') coalMines++
    else if (b.type === 'charcoal-maker') charcoalMakers++
    else if (b.type === 'iron-mine' || b.type === 'iron-smelter' || b.type === 'gold-smelter' || b.type === 'weaponsmith' || b.type === 'toolsmith') metalDemand++
  }
  const hasMetalStock = view.stacks.some(st => st.owner === player && (st.good === 'ironore' || st.good === 'goldore') && st.amount > 0)
  return sawmills > 0 && woodcutters > 0 && coalMines === 0 && charcoalMakers < 2 && (metalDemand > 0 || hasMetalStock)
}

/**
 * Coordinates idle ferries with nearby shore soldiers for amphibious crossings toward visible enemy forts.
 * Strictly PlayerView-only and deterministic.
 */
export function planAmphibiousInvasion(o: Observation): Order[] {
  const { view, player } = o
  const ferries = (view.ships ?? []).filter(sh => sh.owner === player && sh.kind === 'ferry' && !sh.sailing)
  if (!ferries.length) return []
  const enemyForts = view.buildings.filter(b => b.owner !== player && b.phase === 'active' && isHostile(o, b.owner))
  if (!enemyForts.length) return []
  const civilianIds = new Set(view.settlers.filter(s => s.owner === player && s.rank === undefined).map(s => s.id))
  const orders: Order[] = []
  for (const ferry of ferries) {
    // R8: Never hijack a colony ferry carrying pioneers/carriers/civilians
    if (ferry.passengers.some(id => civilianIds.has(id))) continue
    if (ferry.passengers.length >= 4) {
      const target = enemyForts.slice().sort((a, b) => distance(ferry, a) - distance(ferry, b) || a.id - b.id)[0]!
      if (distance(ferry, target) <= 8) {
        orders.push({ type: 'disembark-ship', ship: ferry.id })
      }
      else {
        let destX = target.x
        let destY = target.y
        // Prefer an actual explored coastal water tile near the target fort when terrain is available
        if (typeof o.terrain === 'function' && o.rules?.terrain && o.width && o.height) {
          const waterIds = new Set(o.rules.terrain.filter(r => r.water).map(r => r.id))
          let bestDist = Infinity
          const minX = Math.max(0, target.x - 8), maxX = Math.min(o.width - 1, target.x + 8)
          const minY = Math.max(0, target.y - 8), maxY = Math.min(o.height - 1, target.y + 8)
          for (let y = minY; y <= maxY; y++) {
            for (let x = minX; x <= maxX; x++) {
              const tid = o.terrain(y * o.width + x)
              if (!tid || !waterIds.has(tid)) continue
              const d = distance({ x, y }, target)
              if (d < bestDist) { bestDist = d; destX = x; destY = y }
            }
          }
        }
        orders.push({ type: 'move-ship', ship: ferry.id, x: destX, y: destY })
      }
      continue
    }
    const nearbyIdle = view.settlers.filter(s =>
      s.owner === player && s.rank !== undefined && s.action === 'idle' && !s.inside && s.aboard === undefined && distance(s, ferry) <= 6,
    )
    if (nearbyIdle.length >= 2) {
      orders.push({ type: 'embark-ship', ship: ferry.id, settlers: nearbyIdle.slice(0, 6).map(s => s.id) })
    }
  }
  return orders
}

/**
 * Generates legal, PlayerView-only tactical orders driven by an AI character's traits:
 * - `frontGarrison`: trims safe rear forts to 1 guard while respecting `goldGuard` vaults
 * - `goldGuard`: refills under-garrisoned forts protecting own gold stacks or smelters
 * - `reinforceThreatened`: dispatches nearby idle soldiers when enemies approach an own fort
 * - `woundedWithdraw`: sends critically wounded field soldiers straight to a staffed healer's hut
 * - `holdLine` / `formation`: puts screening bowmen in hold stance near frontlines
 * - `exposedTowers` / `goldRaid` / `economicTargets`: scores and selects priority enemy forts
 * - `pincer`: splits large assault groups into a feint squad and an angled flanking column
 * - `rotatingTowers`: shifts idle patrols across own forts every 600 ticks
 */
export function decideTraitOrders(o: Observation, characterId: AICharacterId): Order[] {
  const spec = AI_CHARACTERS[characterId]
  const orders: Order[] = []
  const { view } = o

  const buildingRule = (type: string) => o.rules.buildings.find(r => r.id === type)
  const isMilitary = (type: string): boolean => !!buildingRule(type)?.garrison
  const ownForts = view.buildings.filter(b => b.owner === o.player && b.phase === 'active' && isMilitary(b.type))
  const enemyForts = view.buildings.filter(b => b.owner !== o.player && b.phase === 'active' && isMilitary(b.type) && isHostile(o, b.owner))
  const ownFieldSoldiers = view.settlers.filter(s => s.owner === o.player && s.rank !== undefined && !s.inside && s.aboard === undefined)
  const enemySoldiers = view.settlers.filter(s => s.owner !== o.player && s.rank !== undefined && !s.inside && isHostile(o, s.owner))
  const idleSoldiers = ownFieldSoldiers.filter(s => s.action === 'idle')

  // 1. Wounded withdrawal to staffed Healer's Hut (Hothead has 0 threshold and never retreats)
  if (spec.traits.includes('woundedWithdraw') && spec.withdrawHealthRatio > 0 && o.clinic?.canOrder && o.clinic.huts.length > 0) {
    const wounded = o.clinic.wounded
      .filter(w => w.field && !w.treatment && w.full > 0 && (w.health / w.full) <= spec.withdrawHealthRatio)
      .slice(0, 2)
    for (const w of wounded) {
      orders.push({ type: 'seek-healing', soldier: w.id })
    }
  }

  // 2. Reinforce threatened own forts when hostile squads close within 16 tiles
  let defendingNow = false
  if (spec.traits.includes('reinforceThreatened') && ownForts.length > 0 && enemySoldiers.length > 0) {
    for (const fort of ownForts) {
      const threat = enemySoldiers.find(e => distance(e, fort) <= 16)
      if (!threat) continue
      const cap = garrisonCapacity(buildingRule(fort.type)?.garrison)
      if ((fort.garrison ?? 0) < cap) {
        orders.push({ type: 'garrison', building: fort.id, action: 'call', role: 'infantry' })
      }
      if (idleSoldiers.length > 0) {
        const responders = [...idleSoldiers]
          .sort((a, b) => distance(a, fort) - distance(b, fort) || a.id - b.id)
          .slice(0, 4)
        orders.push({ type: 'move-soldiers', soldiers: responders.map(s => s.id), x: fort.x, y: fort.y })
        defendingNow = true
      }
      break
    }
  }

  // 3. Gold Guard: ensure own forts near gold stacks/smelters stay strongly garrisoned
  if (spec.traits.includes('goldGuard') && ownForts.length > 0) {
    for (const fort of ownForts) {
      if (!isGoldGuardedFort(o, fort)) continue
      const cap = garrisonCapacity(buildingRule(fort.type)?.garrison)
      if ((fort.garrison ?? 0) < cap && idleSoldiers.length > 0) {
        orders.push({ type: 'garrison', building: fort.id, action: 'call', role: 'infantry' })
        break
      }
    }
  }

  // 4. Front garrison thinning: release surplus guards from safe interior forts (never stripping gold-guarded forts)
  if (spec.traits.includes('frontGarrison') && ownForts.length >= 2 && enemyForts.length > 0) {
    for (const fort of ownForts) {
      if (spec.traits.includes('goldGuard') && isGoldGuardedFort(o, fort)) continue
      const nearestEnemy = Math.min(...enemyForts.map(e => distance(fort, e)))
      if (nearestEnemy > 26 && (fort.garrison ?? 0) > 1) {
        const housed = view.settlers.find(s => s.owner === o.player && s.rank !== undefined && s.inside === fort.id)
        if (housed) {
          orders.push({ type: 'garrison', building: fort.id, action: 'release', soldier: housed.id })
          break
        }
      }
    }
  }

  // 5. Battle formation / hold-line: bowmen screen in hold stance when enemies are spotted nearby
  if ((spec.traits.includes('formation') || spec.traits.includes('holdLine')) && ownFieldSoldiers.length >= 3 && enemySoldiers.length > 0) {
    const bowmen = ownFieldSoldiers.filter(s => s.profession === 'bowman' && s.stance !== 'hold')
    if (bowmen.length >= 2) {
      orders.push({ type: 'set-stance', soldiers: bowmen.map(b => b.id), stance: 'hold' })
    }
  }

  const peacetime = Boolean(view.peacetimeUntil && view.tick < view.peacetimeUntil)

  // 6. Priority target selection for Pincer waves & Strategic raids (exposedTowers / goldRaid / economicTargets)
  const bestTarget = enemyForts.length > 0 ? selectBestAttackTarget(o, enemyForts, spec.traits) : undefined
  if (!peacetime && !defendingNow && bestTarget && isWaveActive(view.tick, spec.calmTicks, spec.waveTicks)) {
    if (spec.traits.includes('pincer') && idleSoldiers.length >= 6) {
      const feintCount = Math.max(2, Math.floor(idleSoldiers.length * 0.35))
      const feint = idleSoldiers.slice(0, feintCount).map(s => s.id)
      const flank = idleSoldiers.slice(feintCount).map(s => s.id)
      const flankX = Math.max(2, Math.min(o.width - 3, bestTarget.x + (bestTarget.x > o.width / 2 ? -6 : 6)))
      const flankY = Math.max(2, Math.min(o.height - 3, bestTarget.y + (bestTarget.y > o.height / 2 ? -6 : 6)))
      orders.push({ type: 'attack', soldiers: feint, building: bestTarget.id })
      orders.push({ type: 'move-soldiers', soldiers: flank, x: flankX, y: flankY })
    }
    else if ((spec.traits.includes('exposedTowers') || spec.traits.includes('goldRaid') || spec.traits.includes('economicTargets')) && idleSoldiers.length >= 4) {
      orders.push({ type: 'attack', soldiers: idleSoldiers.map(s => s.id), building: bestTarget.id })
    }
  }

  // 7. Rotating towers: shift idle garrison reserve across own forts periodically
  if (!defendingNow && spec.traits.includes('rotatingTowers') && ownForts.length >= 2 && view.tick > 0 && view.tick % 600 === 0) {
    if (idleSoldiers.length >= 2) {
      const idx = Math.floor(view.tick / 600) % ownForts.length
      const post = ownForts[idx]!
      orders.push({ type: 'move-soldiers', soldiers: idleSoldiers.slice(0, 4).map(s => s.id), x: post.x, y: post.y })
    }
  }

  // 8. Counter-unit composition adaptation strictly from visible hostile army
  const counterRatios = recommendCounterRatios(o)
  if (counterRatios) {
    const cur = o.settings.recruit?.ratios
    if (!cur || cur.swordsman !== counterRatios.swordsman || cur.pikeman !== counterRatios.pikeman || cur.bowman !== counterRatios.bowman) {
      orders.push({ type: 'recruit-policy', ratios: counterRatios })
    }
  }

  // 9. Targeted thief raids against visible hostile gold/iron/weapon piles (gated by peacetime)
  if (!peacetime && spec.traits.includes('thiefRaid')) {
    orders.push(...decideThiefGoldRaid(o))
  }

  // 10. Amphibious ferry coordination strictly for combat ferries outside peacetime (R8)
  if (!peacetime && (view.ships?.length ?? 0) > 0) {
    orders.push(...planAmphibiousInvasion(o))
  }

  return orders
}
