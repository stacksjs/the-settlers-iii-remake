import type { EconomicAI, Observation } from './ai'
import type { Point } from './geometry'
import type { Command } from './state'
import { economicAI } from './ai'
import { DIRECTIONS, distance, indexOf, neighbours } from './geometry'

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
    // A ferry is queued whether or not the materials are in stock yet: the yard asks for them itself. Waiting for
    // a full stock meant waiting for ever, since the smiths take the iron first. A yard short of inputs has a ship queued.
    if (ferries.length < profile.maxFerries) {
      if (shipyard.shortage !== 'inputs') orders.push({ type: 'build-ship', building: shipyard.id, kind: 'ferry' })
    }
    else if (harbors.length >= 2 && cargoShips.length < profile.maxCargoShips && hasGoods(syRule.cargoInputs)) {
      orders.push({ type: 'build-ship', building: shipyard.id, kind: 'cargo' })
    }
  }

  // 3. Operate ferries. Pioneers used to be taken aboard and set down again on the nearest unowned shore, which
  // was the home shore: the ferry never sailed and was never free. Ferries now carry soldiers across the water.
  orders.push(...decideInvasion(o, profile, ferries))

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

/** Soldiers a ferry waits for before it sails: a landing of fewer does not hold a beach. */
const LANDING_PARTY = 5

/**
 * Carries soldiers across water once the home island holds nothing left to find. An engineering policy, with only
 * what the player has seen: the ferry gathers a party, sails along a turning heading through water it knows until
 * it finds foreign shore, lands there, and comes back for more.
 */
function decideInvasion(o: Observation, profile: DifficultyProfile, ferries: NonNullable<Observation['view']['ships']>): Order[] {
  const { view } = o, orders: Order[] = []
  if (!ferries.length) return orders
  const relations = Object.entries(view.diplomacy ?? {}).filter(([pair]) => pair.split(':').includes(String(o.player))).map(([, status]) => status)
  if (relations.length && !relations.includes('war')) return orders
  const at = (p: Point): number => indexOf(o, p.x, p.y)
  const point = (t: number): Point => ({ x: t % o.width, y: Math.floor(t / o.width) })
  // A soldier aboard is reported at his ship's position: he is not standing anywhere.
  const embarked = new Set((view.ships ?? []).flatMap(ship => ship.passengers))
  const troops = view.settlers.filter(s => s.owner === o.player && s.rank !== undefined && !s.inside && !embarked.has(s.id))
  const keep = view.buildings.find(b => b.owner === o.player && b.type === 'castle') ?? view.buildings.find(b => b.owner === o.player)
  if (!keep) return orders
  const walkable = new Set(o.rules.terrain.filter(t => t.walkable).map(t => t.id)), water = new Set(o.rules.terrain.filter(t => t.water).map(t => t.id))
  const land = (t: number): boolean => o.explored(t) && walkable.has(o.terrain(t) ?? '')
  // The home island is the land a free soldier can walk, when that includes the player's own ground. With every
  // free soldier aboard it is read from the land instead: the known land joined to the ground around the castle.
  let homeland: ReadonlySet<number> | null = null
  for (const soldier of troops.slice().sort((a, b) => Number(view.owner[at(b)] === o.player) - Number(view.owner[at(a)] === o.player) || a.id - b.id).slice(0, 3)) {
    const region = o.reachable(soldier.id)
    if ([...region].some(t => view.owner[t] === o.player)) { homeland = region; break }
  }
  if (!homeland) {
    const joined = new Set<number>(), open: number[] = []
    // From the ground around the castle only: a tower by the water can claim the far shore, which is not home.
    for (let t = 0; t < o.width * o.height; t++) if (view.owner[t] === o.player && land(t) && distance(point(t), keep) <= 6) { joined.add(t); open.push(t) }
    while (open.length) for (const n of neighbours(o, open.pop()!)) if (!joined.has(n) && land(n)) { joined.add(n); open.push(n) }
    homeland = joined
  }
  const home: ReadonlySet<number> = homeland
  const foreign = (t: number): boolean => land(t) && !home.has(t) && view.owner[t] !== o.player
  const cap = o.rules.buildings.find(b => b.shipyard)?.shipyard?.ferryCapacity ?? 15
  const party = Math.min(cap, Math.max(LANDING_PARTY, profile.attackThreshold))
  for (const ferry of ferries) {
    if (ferry.sailing) continue
    const aboard = ferry.passengers.length
    // Home waters are those beside the player's own land, whether or not a soldier stands free to say which island it is.
    let atHome = false
    for (let t = 0; t < o.width * o.height && !atHome; t++) atHome = view.owner[t] === o.player && distance(point(t), ferry) <= 6
    if (aboard) {
      // Foreign shore beside the ferry: land.
      let beach: Point | null = null
      for (let t = 0; t < o.width * o.height && !beach; t++) if (foreign(t) && distance(point(t), ferry) <= 4) beach = point(t)
      if (beach) { orders.push({ type: 'disembark-ship', ship: ferry.id, ...beach }); continue }
      // Foreign shore it knows of: the nearest. Otherwise the edge of known water along a heading that turns slowly.
      const shores: Point[] = [], edges: Point[] = []
      for (let t = 0; t < o.width * o.height; t++) {
        if (foreign(t) && neighbours(o, t).some(n => o.explored(n) && water.has(o.terrain(n) ?? ''))) shores.push(point(t))
        else if (o.explored(t) && water.has(o.terrain(t) ?? '') && neighbours(o, t).some(n => !o.explored(n))) edges.push(point(t))
      }
      const heading = DIRECTIONS[Math.floor(view.tick / (SCOUT_EVERY * 3)) % 6]!
      const ahead = { x: keep.x + heading[0] * o.width, y: keep.y + heading[1] * o.height }
      const target = shores.sort((a, b) => distance(a, ferry) - distance(b, ferry) || at(a) - at(b))[0]
        ?? edges.filter(p => distance(p, ferry) > 1).sort((a, b) => distance(a, ahead) - distance(b, ahead) || at(a) - at(b))[0]
      if (target) orders.push({ type: 'move-ship', ship: ferry.id, ...target })
      continue
    }
    // An empty ferry away from home sails back for the next party.
    if (!atHome) {
      const yard = view.buildings.find(b => b.owner === o.player && b.type === 'shipyard') ?? keep
      let berth: Point | null = null
      for (let t = 0; t < o.width * o.height; t++) {
        // Water that touches the player's own shore, so a party can board from it.
        if (!o.explored(t) || !water.has(o.terrain(t) ?? '') || !neighbours(o, t).some(n => view.owner[n] === o.player && land(n))) continue
        const p = point(t)
        if (!berth || distance(p, yard) < distance(berth, yard)) berth = p
      }
      if (berth) orders.push({ type: 'move-ship', ship: ferry.id, ...berth })
      continue
    }
    // It sails only when the home island has nothing left to find: no edge of unknown land, no enemy stronghold.
    const rules = new Map(o.rules.buildings.map(b => [b.id, b]))
    if (view.buildings.some(b => b.owner !== o.player && rules.get(b.type)?.garrison && home.has(at(b)))) continue
    if ([...home].some(t => neighbours(o, t).some(n => !o.explored(n)))) continue
    const idle = troops.filter(s => s.action !== 'walking' && home.has(at(s))).sort((a, b) => a.id - b.id)
    const beside = idle.filter(s => distance(s, ferry) <= 6)
    if (beside.length >= party) { orders.push({ type: 'embark-ship', ship: ferry.id, settlers: beside.slice(0, cap).map(s => s.id) }); continue }
    // Towers give up all but their last soldier for the crossing, as they do for an attack over land.
    const garrisons = new Set(view.buildings.filter(b => b.owner === o.player && b.garrison !== undefined && distance(b, ferry) <= o.width).map(b => b.id))
    const last = new Map<number, number>()
    const housed = view.settlers.filter(s => s.owner === o.player && s.rank !== undefined && !!s.inside && garrisons.has(s.inside))
    for (const s of housed) last.set(s.inside, Math.max(last.get(s.inside) ?? 0, s.id))
    const spare = housed.filter(s => last.get(s.inside) !== s.id).sort((a, b) => a.id - b.id)
    if (idle.length + spare.length < party) continue
    const muster = [...home].map(point).filter(p => distance(p, ferry) <= 3).sort((a, b) => distance(a, ferry) - distance(b, ferry) || at(a) - at(b))[0]
    const away = [...idle.filter(s => distance(s, ferry) > 6), ...spare].slice(0, cap)
    if (muster && away.length) orders.push({ type: 'move-soldiers', soldiers: away.map(s => s.id), ...muster })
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
