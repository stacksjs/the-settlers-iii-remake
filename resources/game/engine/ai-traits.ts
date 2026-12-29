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
    description: 'Strips rear garrisons, raids borders early, and commits everything without retreating.',
    traits: ['frontGarrison', 'thiefRaid'],
    attackRatioOffset: -2,
    withdrawHealthRatio: 0,
    calmTicks: 0,
    waveTicks: 0,
  },
  unyielding: {
    id: 'unyielding',
    label: 'Unyielding (Asians)',
    civilization: 'asian',
    description: 'Rotates border garrisons and holds firm defensive lines without breaking formation.',
    traits: ['rotatingTowers', 'holdLine'],
    attackRatioOffset: 0,
    withdrawHealthRatio: 0.25,
    calmTicks: 0,
    waveTicks: 0,
  },
  legion: {
    id: 'legion',
    label: 'Legion (Romans)',
    civilization: 'roman',
    description: 'Builds in calm phases and launches coordinated two-angle pincer assault waves.',
    traits: ['waves', 'pincer', 'woundedWithdraw'],
    attackRatioOffset: 1,
    withdrawHealthRatio: 0.35,
    calmTicks: 1200,
    waveTicks: 600,
  },
  skirmisher: {
    id: 'skirmisher',
    label: 'Skirmisher (Amazons)',
    civilization: 'amazon',
    description: 'Screens bowmen ahead of melee, sends border thieves, and withdraws wounded troops to healers.',
    traits: ['formation', 'thiefRaid', 'woundedWithdraw'],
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

const isHostile = (o: Observation, other: number): boolean => {
  if (other === o.player) return false
  const key = o.player < other ? `${o.player}:${other}` : `${other}:${o.player}`
  return (o.view.diplomacy?.[key] ?? 'war') === 'war'
}

/**
 * Generates legal, PlayerView-only tactical orders driven by an AI character's traits:
 * - `frontGarrison`: trims safe rear forts to 1 guard while keeping frontier forts manned
 * - `woundedWithdraw`: sends critically wounded field soldiers straight to a staffed healer's hut
 * - `holdLine` / `formation`: puts screening bowmen in hold stance near frontlines
 * - `pincer`: splits large assault groups into a feint squad and an angled flanking column
 * - `rotatingTowers`: shifts idle patrols across own forts every 600 ticks
 */
export function decideTraitOrders(o: Observation, characterId: AICharacterId): Order[] {
  const spec = AI_CHARACTERS[characterId]
  const orders: Order[] = []
  const { view } = o

  const isMilitary = (type: string): boolean => !!o.rules.buildings.find(r => r.id === type)?.garrison
  const ownForts = view.buildings.filter(b => b.owner === o.player && b.phase === 'active' && isMilitary(b.type))
  const enemyForts = view.buildings.filter(b => b.owner !== o.player && b.phase === 'active' && isMilitary(b.type) && isHostile(o, b.owner))
  const ownFieldSoldiers = view.settlers.filter(s => s.owner === o.player && s.rank !== undefined && !s.inside && s.aboard === undefined)

  // 1. Wounded withdrawal to staffed Healer's Hut (Hothead has 0 threshold and never retreats)
  if (spec.traits.includes('woundedWithdraw') && spec.withdrawHealthRatio > 0 && o.clinic?.canOrder && o.clinic.huts.length > 0) {
    const wounded = o.clinic.wounded
      .filter(w => w.field && !w.treatment && w.full > 0 && (w.health / w.full) <= spec.withdrawHealthRatio)
      .slice(0, 2)
    for (const w of wounded) {
      orders.push({ type: 'seek-healing', soldier: w.id })
    }
  }

  // 2. Front garrison thinning: release surplus guards from safe interior forts
  if (spec.traits.includes('frontGarrison') && ownForts.length >= 2 && enemyForts.length > 0) {
    for (const fort of ownForts) {
      const nearestEnemy = Math.min(...enemyForts.map(e => distance(fort, e)))
      if (nearestEnemy > 26 && (fort.garrison ?? 0) > 1) {
        orders.push({ type: 'garrison', building: fort.id, action: 'leave' })
        break
      }
    }
  }

  // 3. Battle formation / hold-line: bowmen screen in hold stance when enemies are spotted nearby
  if ((spec.traits.includes('formation') || spec.traits.includes('holdLine')) && ownFieldSoldiers.length >= 3) {
    const enemySoldiers = view.settlers.filter(s => s.owner !== o.player && s.rank !== undefined && !s.inside && isHostile(o, s.owner))
    if (enemySoldiers.length > 0) {
      const bowmen = ownFieldSoldiers.filter(s => s.profession === 'bowman' && s.stance !== 'hold')
      if (bowmen.length >= 2) {
        orders.push({ type: 'set-stance', soldiers: bowmen.map(b => b.id), stance: 'hold' })
      }
    }
  }

  // 4. Pincer assault wave: split >= 6 free soldiers into feint (35%) + angled flank (65%)
  if (spec.traits.includes('pincer') && enemyForts.length > 0 && isWaveActive(view.tick, spec.calmTicks, spec.waveTicks)) {
    const target = enemyForts[0]!
    const freeSoldiers = ownFieldSoldiers.filter(s => s.action === 'idle')
    if (freeSoldiers.length >= 6) {
      const feintCount = Math.max(2, Math.floor(freeSoldiers.length * 0.35))
      const feint = freeSoldiers.slice(0, feintCount).map(s => s.id)
      const flank = freeSoldiers.slice(feintCount).map(s => s.id)
      const flankX = Math.max(2, Math.min(o.width - 3, target.x + (target.x > o.width / 2 ? -6 : 6)))
      const flankY = Math.max(2, Math.min(o.height - 3, target.y + (target.y > o.height / 2 ? -6 : 6)))
      orders.push({ type: 'attack', soldiers: feint, building: target.id })
      orders.push({ type: 'move-soldiers', soldiers: flank, x: flankX, y: flankY })
    }
  }

  // 5. Rotating towers: shift idle garrison reserve across own forts periodically
  if (spec.traits.includes('rotatingTowers') && ownForts.length >= 2 && view.tick > 0 && view.tick % 600 === 0) {
    const idle = ownFieldSoldiers.filter(s => s.action === 'idle')
    if (idle.length >= 2) {
      const idx = Math.floor(view.tick / 600) % ownForts.length
      const post = ownForts[idx]!
      orders.push({ type: 'move-soldiers', soldiers: idle.slice(0, 4).map(s => s.id), x: post.x, y: post.y })
    }
  }

  return orders
}
