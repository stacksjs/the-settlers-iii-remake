import type { EconomicAI, Observation } from './ai'
import type { Point } from './geometry'
import type { Command } from './state'
import { economicAI } from './ai'
import { distance, indexOf } from './geometry'

export type AIDifficulty = 'easy' | 'normal' | 'hard'

export interface DifficultyProfile {
  difficulty: AIDifficulty
  interval: number
  attackThreshold: number
  maxSiege: number
  maxFerries: number
  maxCargoShips: number
  useReligion: boolean
  useSiege: boolean
  useNaval: boolean
}

export const DIFFICULTY_PROFILES: Record<AIDifficulty, DifficultyProfile> = {
  easy: { difficulty: 'easy', interval: 240, attackThreshold: 8, maxSiege: 1, maxFerries: 1, maxCargoShips: 1, useReligion: true, useSiege: true, useNaval: true },
  normal: { difficulty: 'normal', interval: 120, attackThreshold: 5, maxSiege: 2, maxFerries: 1, maxCargoShips: 2, useReligion: true, useSiege: true, useNaval: true },
  hard: { difficulty: 'hard', interval: 60, attackThreshold: 3, maxSiege: 3, maxFerries: 2, maxCargoShips: 2, useReligion: true, useSiege: true, useNaval: true },
}

type Order = Pick<Command, 'type'> & Record<string, unknown>

const isHostile = (o: Observation, other: number): boolean => {
  if (other === o.player) return false
  const key = o.player < other ? `${o.player}:${other}` : `${other}:${o.player}`
  return (o.view.diplomacy?.[key] ?? 'war') === 'war'
}

/**
 * Decides legal religious promotions, priest interventions, and faction siege orders
 * strictly from the player's allowed PlayerView (never reading concealed state).
 */
export function decideWarfareAndReligion(o: Observation, profile: DifficultyProfile): Order[] {
  const orders: Order[] = []
  const view = o.view
  const ownBuildings = view.buildings.filter(b => b.owner === o.player)

  // 1. Religion: promote soldiers when manna allows, and cast visible tactical interventions.
  if (profile.useReligion && view.religion) {
    const rel = view.religion
    if (rel.next !== null && rel.manna >= rel.next) {
      // Promote the soldier class currently at the lowest rank (rules keep classes within 1 rank).
      const classes = Object.entries(rel.ranks).sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
      if (classes[0]) orders.push({ type: 'promote', profession: classes[0][0] })
    }
    const freePriest = view.settlers.find(s => s.owner === o.player && s.profession === o.rules.religion?.priest && !s.inside && !s.busy)
    if (freePriest) {
      const visibleFoes = view.settlers.filter(s => isHostile(o, s.owner) && s.rank !== undefined)
      const visibleAllies = view.settlers.filter(s => s.owner === o.player && s.rank !== undefined && !s.inside)
      const affordable = (id: string) => rel.interventions.find(i => i.id === id && i.cost <= rel.manna)

      if (visibleFoes.length > 0) {
        const foe = visibleFoes.sort((a, b) => distance(a, freePriest) - distance(b, freePriest) || a.id - b.id)[0]!
        const ally = visibleAllies.sort((a, b) => distance(a, foe) - distance(b, foe) || a.id - b.id)[0]
        const combatSpell = affordable('festering-fear') ?? affordable('freeze-foes') ?? (ally ? affordable('strengthen-soldiers') ?? affordable('chih-yus-shield') : undefined)
        if (combatSpell) {
          const target = (combatSpell.id === 'strengthen-soldiers' || combatSpell.id === 'chih-yus-shield') && ally ? ally : foe
          orders.push({ type: 'cast', priest: freePriest.id, spell: combatSpell.id, x: target.x, y: target.y })
        }
      }
      else {
        const scoutSpell = affordable('magic-eye') ?? affordable('disperse-fog')
        if (scoutSpell) {
          // Aim remote vision spell at an unexplored tile if any exists.
          let targetTile = -1
          for (let t = 0; t < o.width * o.height; t += 17) {
            if (!o.explored(t)) { targetTile = t; break }
          }
          if (targetTile >= 0) orders.push({ type: 'cast', priest: freePriest.id, spell: scoutSpell.id, x: targetTile % o.width, y: Math.floor(targetTile / o.width) })
        }
      }
    }
  }

  // 2. Siege: queue siege engines at active halls, resupply physical ammo, and bombard visible enemy buildings.
  if (profile.useSiege) {
    const siegeHall = ownBuildings.find(b => b.phase === 'active' && !b.suspended && !!o.rules.buildings.find(r => r.id === b.type)?.siege)
    const ownSiege = (view.siege ?? []).filter(eng => eng.owner === o.player)
    if (siegeHall && ownSiege.length < profile.maxSiege && siegeHall.cycle === 0) {
      const rule = o.rules.buildings.find(r => r.id === siegeHall.type)!.siege!
      const canSupply = Object.entries(rule.buildInputs).every(([g, n]) => (view.goods[g] ?? 0) >= n)
      if (canSupply) orders.push({ type: 'build-siege', building: siegeHall.id, count: 1 })
    }
    const visibleEnemyBuildings = view.buildings
      .filter(b => isHostile(o, b.owner) && b.phase === 'active')
      .sort((a, b) => (o.rules.buildings.find(r => r.id === b.type)?.military ? 1 : 0) - (o.rules.buildings.find(r => r.id === a.type)?.military ? 1 : 0) || a.id - b.id)

    for (const eng of ownSiege) {
      const rule = o.rules.buildings.find(r => r.siege?.kind === eng.kind)?.siege
      if (!rule) continue
      if (eng.ammo === 0) {
        if ((view.goods[rule.ammoGood] ?? 0) > 0) orders.push({ type: 'resupply-siege', siege: eng.id })
        continue
      }
      if (visibleEnemyBuildings[0]) orders.push({ type: 'attack-siege', siege: [eng.id], building: visibleEnemyBuildings[0].id })
    }
  }

  return orders
}

/** Finds a legal coastal placement for shipyard or harbor near explored water inside owned land. */
function findCoastalSite(o: Observation, building: string): Point | null {
  const waterIds = new Set(o.rules.terrain.filter(t => t.water).map(t => t.id))
  const waterTiles: Point[] = []
  for (let t = 0; t < o.width * o.height; t++) {
    if (o.explored(t) && waterIds.has(o.terrain(t) ?? '')) waterTiles.push({ x: t % o.width, y: Math.floor(t / o.width) })
  }
  if (!waterTiles.length) return null
  const home = o.view.buildings.find(b => b.owner === o.player)
  if (home) waterTiles.sort((a, b) => distance(a, home) - distance(b, home) || a.y - b.y || a.x - b.x)
  const checked = new Set<number>()
  for (const w of waterTiles.slice(0, 24)) {
    for (let r = 2; r <= 9; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
          const x = w.x + dx, y = w.y + dy
          if (x < 0 || y < 0 || x >= o.width || y >= o.height) continue
          const tile = indexOf(o, x, y)
          if (checked.has(tile) || o.view.owner[tile] !== o.player) continue
          checked.add(tile)
          if (!o.placement(building, x, y)) return { x, y }
        }
      }
    }
  }
  return null
}

/**
 * Decides legal shipyard construction, ferry colonization, cargo harbor routes,
 * and automatic replacement if a transport vessel is lost.
 */
export function decideNavalAndColony(o: Observation, profile: DifficultyProfile): Order[] {
  if (!profile.useNaval || !o.rules.buildings.some(b => b.shipyard)) return []
  const orders: Order[] = []
  const view = o.view
  const ownBuildings = view.buildings.filter(b => b.owner === o.player)
  const shipyard = ownBuildings.find(b => b.type === 'shipyard')
  const ownShips = (view.ships ?? []).filter(s => s.owner === o.player)
  const ferries = ownShips.filter(s => s.kind === 'ferry')
  const cargoShips = ownShips.filter(s => s.kind === 'cargo')
  const harbors = ownBuildings.filter(b => b.type === 'harbor' && b.phase === 'active')

  // 1. Build a shipyard on explored coast when materials allow.
  if (!shipyard && (view.goods.plank ?? 0) >= 6 && (view.goods.stone ?? 0) >= 6) {
    const spot = findCoastalSite(o, 'shipyard')
    if (spot) { orders.push({ type: 'build', building: 'shipyard', ...spot }); return orders }
  }

  // 2. Replace lost vessels or build initial ferry + cargo ship when shipyard is active.
  if (shipyard && shipyard.phase === 'active' && !shipyard.suspended && shipyard.cycle === 0) {
    const syRule = o.rules.buildings.find(b => b.id === 'shipyard')!.shipyard!
    const hasGoods = (need: Record<string, number>) => Object.entries(need).every(([g, n]) => (view.goods[g] ?? 0) >= n)
    if (ferries.length < profile.maxFerries && hasGoods(syRule.ferryInputs)) {
      orders.push({ type: 'build-ship', building: shipyard.id, kind: 'ferry' })
    }
    else if (harbors.length >= 2 && cargoShips.length < profile.maxCargoShips && hasGoods(syRule.cargoInputs)) {
      orders.push({ type: 'build-ship', building: shipyard.id, kind: 'cargo' })
    }
  }

  // 3. Operate ferries: embark idle pioneers near a docked ferry, sail to unowned shore, disembark and claim colony.
  for (const ferry of ferries) {
    if (ferry.passengers.length === 0) {
      const nearby = view.settlers.filter(s => s.owner === o.player && s.profession === 'pioneer' && !s.inside && !s.cargo && distance(s, ferry) <= 6)
      if (nearby.length > 0) orders.push({ type: 'embark-ship', ship: ferry.id, settlers: nearby.slice(0, 4).map(s => s.id) })
    }
    else {
      // Look for an explored neutral shore tile away from current home to disembark onto.
      const walkableIds = new Set(o.rules.terrain.filter(t => t.walkable).map(t => t.id))
      let shore: Point | null = null
      for (let t = 0; t < o.width * o.height; t++) {
        if (!o.explored(t) || o.view.owner[t] !== 0 || !walkableIds.has(o.terrain(t) ?? '')) continue
        const p = { x: t % o.width, y: Math.floor(t / o.width) }
        if (distance(p, ferry) <= 5) { shore = p; break }
      }
      if (shore) orders.push({ type: 'disembark-ship', ship: ferry.id, x: shore.x, y: shore.y })
    }
  }

  // 4. Operate cargo ships between owned harbors (mainland -> colony supply).
  if (harbors.length >= 2) {
    const sorted = [...harbors].sort((a, b) => a.id - b.id)
    const origin = sorted[0]!, colony = sorted[1]!
    for (const ship of cargoShips) {
      if (ship.cargo.length === 0) {
        orders.push({ type: 'sea-route', ship: ship.id, fromHarbor: origin.id, toHarbor: colony.id, orders: [{ good: 'plank', amount: -1 }, { good: 'stone', amount: -1 }] })
      }
    }
  }

  return orders
}

/** Creates a complete same-rules AI combining economy, military, religion, siege, and naval colonization. */
/**
 * Ticks a scouting party keeps one heading. It was three decisions (9 to 36 seconds), which turned the scouts to a
 * new direction before they had left home: on a medium map an armed opponent never found the player in 36 minutes.
 */
export const SCOUT_EVERY = 1600

export function createFullAI(player: number, options: { difficulty?: AIDifficulty, military?: boolean, naval?: boolean, attackThreshold?: number } = {}): EconomicAI & { difficulty: DifficultyProfile } {
  const baseProfile = DIFFICULTY_PROFILES[options.difficulty ?? 'normal']
  const profile: DifficultyProfile = {
    ...baseProfile,
    ...(options.attackThreshold !== undefined ? { attackThreshold: options.attackThreshold } : {}),
    ...(options.naval !== undefined ? { useNaval: options.naval } : {}),
  }
  const base = economicAI(player, {
    interval: profile.interval,
    military: (options.military ?? true) ? { attackAt: profile.attackThreshold, scoutEvery: SCOUT_EVERY, scoutParty: 3, march: true } : undefined,
  })
  return {
    player,
    interval: profile.interval,
    difficulty: profile,
    results: base.results,
    get diagnosis() { return base.diagnosis },
    decide(o) {
      const econ = base.decide(o)
      const war = decideWarfareAndReligion(o, profile)
      const naval = decideNavalAndColony(o, profile)
      return [...econ, ...war, ...naval]
    },
  }
}
