import type { EconomicAI, Observation } from './ai'
import type { Point } from './geometry'
import type { Command } from './state'
import { economicAI, goldOpening, homeKeep, landOpening, mainland, residenceForCarriers } from './ai'
import { AI_CHARACTERS, type AICharacterId, decideTraitOrders } from './ai-traits'
import { area, DIRECTIONS, distance, indexOf } from './geometry'
import { EMPTY_TILE_SET, TileBitSet } from './tile-set'
import { wordsOf } from './perception'

interface ColonyClaims { pioneers: boolean, quota?: number, patient?: number }

type BuildingRule = Observation['rules']['buildings'][number]
interface RulesCache {
  buildings: Map<string, BuildingRule>
  siegeByKind: Map<string, NonNullable<BuildingRule['siege']>>
  professionTool: Map<string, string | null>
  walkable: Set<string>
  water: Set<string>
  waterMask: Uint8Array
  blocking: Set<string>
  hasShipyard: boolean
  ferryCapacity: number
}
const RULES_CACHE = new WeakMap<Observation['rules'], RulesCache>()
function rulesCache(rules: Observation['rules']): RulesCache {
  let cached = RULES_CACHE.get(rules)
  if (cached) return cached
  const buildings = new Map<string, BuildingRule>()
  const siegeByKind = new Map<string, NonNullable<BuildingRule['siege']>>()
  let hasShipyard = false, ferryCapacity = 15
  for (let i = 0; i < rules.buildings.length; i++) {
    const b = rules.buildings[i]!
    buildings.set(b.id, b)
    if (b.siege) siegeByKind.set(b.siege.kind, b.siege)
    if (b.shipyard) {
      if (!hasShipyard) ferryCapacity = b.shipyard.ferryCapacity ?? 15
      hasShipyard = true
    }
  }
  const professionTool = new Map<string, string | null>()
  for (let i = 0; i < rules.professions.length; i++) {
    const p = rules.professions[i]!
    professionTool.set(p.id, p.tool ?? null)
  }
  const walkable = new Set<string>(), water = new Set<string>(), blocking = new Set<string>()
  const waterMask = new Uint8Array(rules.terrain.length)
  for (let i = 0; i < rules.terrain.length; i++) {
    const t = rules.terrain[i]!
    if (t.walkable) walkable.add(t.id)
    if (t.water) { water.add(t.id); waterMask[i] = 1 }
  }
  for (let i = 0; i < rules.objects.length; i++) {
    const obj = rules.objects[i]!
    if (obj.blocks) blocking.add(obj.id)
  }
  cached = { buildings, siegeByKind, professionTool, walkable, water, waterMask, blocking, hasShipyard, ferryCapacity }
  RULES_CACHE.set(rules, cached)
  return cached
}

export type AIDifficulty = 'easy' | 'normal' | 'hard'
export type AIPersonality = 'balanced' | 'rusher' | 'boomer' | 'mystic' | AICharacterId

export const AI_PERSONALITIES: Record<AIPersonality, { label: string, description: string }> = {
  balanced: { label: 'Balanced', description: 'Steady economy, timely raids, and balanced magic.' },
  rusher: { label: 'Rusher', description: 'Fast scouting, early attacks, and relentless border pressure.' },
  boomer: { label: 'Boomer', description: 'Fortifies heavy industry, extra siege engines, and late-game waves.' },
  mystic: { label: 'Mystic', description: 'Prioritizes temples, soldier promotions, and frequent divine interventions.' },
  hothead: { label: AI_CHARACTERS.hothead.label, description: AI_CHARACTERS.hothead.description },
  unyielding: { label: AI_CHARACTERS.unyielding.label, description: AI_CHARACTERS.unyielding.description },
  legion: { label: AI_CHARACTERS.legion.label, description: AI_CHARACTERS.legion.description },
  skirmisher: { label: AI_CHARACTERS.skirmisher.label, description: AI_CHARACTERS.skirmisher.description },
}

export interface DifficultyProfile {
  difficulty: AIDifficulty
  personality?: AIPersonality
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
  easy: { difficulty: 'easy', personality: 'balanced', interval: 240, attackThreshold: 8, maxSiege: 1, maxFerries: 1, maxCargoShips: 1, useReligion: true, useSiege: true, useNaval: true },
  normal: { difficulty: 'normal', personality: 'balanced', interval: 120, attackThreshold: 5, maxSiege: 2, maxFerries: 1, maxCargoShips: 2, useReligion: true, useSiege: true, useNaval: true },
  hard: { difficulty: 'hard', personality: 'balanced', interval: 60, attackThreshold: 3, maxSiege: 3, maxFerries: 2, maxCargoShips: 2, useReligion: true, useSiege: true, useNaval: true },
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
  const rc = rulesCache(o.rules)

  // 1. Religion: promote soldiers when manna allows, and cast visible tactical interventions.
  if (profile.useReligion && view.religion) {
    const rel = view.religion
    // Manna for priests already on their way is spent at the destination.
    let budget = rel.manna
    if (o.rules.priestOrders) {
      for (const p of view.settlers) if (p.owner === o.player && p.cast)
        budget -= rel.interventions.find(i => i.id === p.cast!.spell)?.cost ?? 0
    }
    if (rel.next !== null && budget >= rel.next) {
      // Promote the soldier class currently at the lowest rank (rules keep classes within 1 rank).
      const classes = Object.entries(rel.ranks).sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
      if (classes[0]) {
        orders.push({ type: 'promote', profession: classes[0][0] })
        if (o.rules.priestOrders) budget -= rel.next
      }
    }
    const freePriest = view.settlers.find(s => s.owner === o.player && s.profession === o.rules.religion?.priest && !s.inside && !s.busy && !s.aboard && !s.cast)
    if (freePriest) {
      let foe: Observation['view']['settlers'][number] | undefined
      let foeDist = Infinity
      for (let i = 0; i < view.settlers.length; i++) {
        const s = view.settlers[i]!
        if (s.rank === undefined || !isHostile(o, s.owner)) continue
        const d = distance(s, freePriest)
        if (d < foeDist || (d === foeDist && (!foe || s.id < foe.id))) { foeDist = d; foe = s }
      }
      const affordable = (id: string) => rel.interventions.find(i => i.id === id && i.cost <= budget)

      const peacetime = Boolean(view.peacetimeUntil && view.tick < view.peacetimeUntil)
      if (foe && !peacetime) {
        let ally: Observation['view']['settlers'][number] | undefined
        let allyDist = Infinity
        for (let i = 0; i < view.settlers.length; i++) {
          const s = view.settlers[i]!
          if (s.owner !== o.player || s.rank === undefined || s.inside) continue
          const d = distance(s, foe)
          if (d < allyDist || (d === allyDist && (!ally || s.id < ally.id))) { allyDist = d; ally = s }
        }
        const foeOnOwnLand = view.owner[foe.y * o.width + foe.x] === o.player
        const combatSpell = (foeOnOwnLand ? affordable('festering-fear') : undefined)
          ?? affordable('freeze-foes')
          ?? affordable('conversion')
          ?? (foeDist <= 8 ? affordable('banning-foes') : undefined)
          ?? affordable('destroy-arrows')
          ?? (ally ? affordable('strengthen-soldiers') ?? affordable('chih-yus-shield') ?? affordable('motivate-swordsmen') : undefined)
        if (combatSpell) {
          const isFriendlyBuff = combatSpell.id === 'strengthen-soldiers' || combatSpell.id === 'chih-yus-shield' || combatSpell.id === 'motivate-swordsmen'
          if (combatSpell.id === 'banning-foes') {
            // Banishing teleports foes near the priest to the target tile: aim far toward the opposite map corner.
            const farX = freePriest.x < o.width / 2 ? Math.max(2, o.width - 6) : 5
            const farY = freePriest.y < o.height / 2 ? Math.max(2, o.height - 6) : 5
            orders.push({ type: 'cast', priest: freePriest.id, spell: combatSpell.id, x: farX, y: farY })
          }
          else {
            const target = isFriendlyBuff && ally ? ally : foe
            orders.push({ type: 'cast', priest: freePriest.id, spell: combatSpell.id, x: target.x, y: target.y })
          }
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
    let siegeHall: Observation['view']['buildings'][number] | undefined
    let queued = 0
    for (let i = 0; i < view.buildings.length; i++) {
      const b = view.buildings[i]!
      if (b.owner !== o.player) continue
      if (b.siegeQueue) queued += b.siegeQueue
      if (!siegeHall && b.phase === 'active' && !b.suspended && rc.buildings.get(b.type)?.siege) siegeHall = b
    }
    const ownSiege: NonNullable<Observation['view']['siege']> = []
    if (view.siege) {
      for (let i = 0; i < view.siege.length; i++) {
        const eng = view.siege[i]!
        if (eng.owner === o.player) ownSiege.push(eng)
      }
    }
    if (siegeHall && ownSiege.length + queued < profile.maxSiege && !siegeHall.siegeQueue && !siegeHall.cycle) {
      const rule = rc.buildings.get(siegeHall.type)!.siege!
      const canSupply = Object.entries(rule.buildInputs).every(([g, n]) => (view.goods[g] ?? 0) >= n)
      if (canSupply) orders.push({ type: 'build-siege', building: siegeHall.id, count: 1 })
    }
    let primaryTarget: Observation['view']['buildings'][number] | undefined
    let primaryMilitary = -1
    for (let i = 0; i < view.buildings.length; i++) {
      const b = view.buildings[i]!
      if (b.phase !== 'active' || !isHostile(o, b.owner)) continue
      const mil = rc.buildings.get(b.type)?.military ? 1 : 0
      if (!primaryTarget || mil > primaryMilitary || (mil === primaryMilitary && b.id < primaryTarget.id)) {
        primaryTarget = b; primaryMilitary = mil
      }
    }

    for (const eng of ownSiege) {
      const rule = rc.siegeByKind.get(eng.kind)
      if (!rule || eng.resupply) continue
      if (eng.ammo === 0) {
        if (view.stacks.some(s => s.owner === o.player && s.good === rule.ammoGood && s.role !== 'input' && s.role !== 'construction' && (s.available ?? 0) > 0)) orders.push({ type: 'resupply-siege', siege: eng.id })
        continue
      }
      if (primaryTarget && eng.attack !== primaryTarget.id) orders.push({ type: 'attack-siege', siege: [eng.id], building: primaryTarget.id })
    }
  }

  // 3. Hard-AI tactical salvage: demolish redundant interior guard towers fully enclosed by friendly land
  // so their planks/stone and garrisoned soldiers reinforce the active frontier.
  if (profile.difficulty === 'hard') {
    const redundant = findRedundantInteriorFort(o)
    if (redundant) orders.push({ type: 'demolish', building: redundant.id })
  }

  // 4. Tribute-reactive AI diplomacy: generous tribute from a peaceful partner earns an alliance offer.
  const goodwillOrders = decideTributeDiplomacy(o)
  if (goodwillOrders.length) orders.push(...goodwillOrders)

  return orders
}

export interface TributeGoodwillSummary {
  totalGoods: number
  shipments: number
  bySender: Record<string, { goods: number, shipments: number }>
}

const TRIBUTE_EVENT_RE = /^Received (\d+) \S+ tribute from (.+)$/

/**
 * Summarizes physical tribute shipments received by `player` from visible diplomacy events.
 */
export function evaluateTributeGoodwill(
  events: readonly { player: number, type: string, text: string }[],
  player: number,
): TributeGoodwillSummary {
  const bySender: Record<string, { goods: number, shipments: number }> = {}
  let totalGoods = 0
  let shipments = 0
  for (let i = 0; i < events.length; i++) {
    const ev = events[i]!
    if (ev.player !== player || ev.type !== 'diplomacy') continue
    const m = TRIBUTE_EVENT_RE.exec(ev.text)
    if (!m) continue
    const amount = Number(m[1])
    const sender = m[2]!.trim()
    if (!Number.isFinite(amount) || amount <= 0 || !sender) continue
    const entry = bySender[sender] ??= { goods: 0, shipments: 0 }
    entry.goods += amount
    entry.shipments += 1
    totalGoods += amount
    shipments += 1
  }
  return { totalGoods, shipments, bySender }
}

/**
 * Emits legal `diplomacy` alliance offers when a peaceful neighbor has sent generous physical tribute
 * (at least 10 goods or 2 shipments), honoring mutual consent rules without reading concealed state.
 */
export function decideTributeDiplomacy(o: Observation): Order[] {
  const summary = evaluateTributeGoodwill(o.view.events, o.player)
  if (summary.totalGoods < 10 && summary.shipments < 2) return []
  const diplomacy = o.view.diplomacy
  if (!diplomacy) return []
  const made = o.view.diplomacyOffers?.made ?? {}
  const received = o.view.diplomacyOffers?.received ?? {}
  const orders: Order[] = []

  const names = o.view.playerNames ?? {}
  const senderQualified = (other: number): boolean => {
    const senderName = names[other]
    if (!senderName) return Object.keys(names).length === 0
    const stats = summary.bySender[senderName]
    return !!stats && (stats.goods >= 10 || stats.shipments >= 2)
  }

  // First accept any standing alliance offer from a peaceful partner who sent tribute.
  for (const [idStr, offer] of Object.entries(received)) {
    const other = Number(idStr)
    if (!Number.isInteger(other) || other === o.player || offer !== 'ally') continue
    if (!senderQualified(other)) continue
    const key = o.player < other ? `${o.player}:${other}` : `${other}:${o.player}`
    if ((diplomacy[key] ?? 'war') === 'peace' && made[idStr] !== 'ally') {
      orders.push({ type: 'diplomacy', target: other, status: 'ally' })
      return orders
    }
  }

  // Otherwise proactively extend an alliance offer to a peaceful partner once goodwill threshold is met.
  for (const [key, status] of Object.entries(diplomacy)) {
    if (status !== 'peace') continue
    const parts = key.split(':')
    if (parts.length !== 2) continue
    const a = Number(parts[0])
    const b = Number(parts[1])
    const other = a === o.player ? b : b === o.player ? a : 0
    if (!other || made[String(other)] === 'ally' || !senderQualified(other)) continue
    orders.push({ type: 'diplomacy', target: other, status: 'ally' })
    break
  }
  return orders
}

/**
 * Finds an active non-castle guard tower that sits deep inside friendly territory
 * (every tile within radius 7 already owned by the player) when at least 4 active
 * forts exist, so Hard AI can reclaim materials and redeploy guards forward.
 */
export function findRedundantInteriorFort(o: Observation): Observation['view']['buildings'][number] | null {
  const { view, width, height, player } = o
  const rc = rulesCache(o.rules)
  const buildings = view.buildings
  const activeForts: Observation['view']['buildings'][number][] = []
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!
    if (b.owner === player && b.phase === 'active' && rc.buildings.get(b.type)?.garrison) activeForts.push(b)
  }
  if (activeForts.length < 4) return null
  for (let i = 0; i < activeForts.length; i++) {
    const fort = activeForts[i]!
    if (fort.type === 'castle' || fort.type === 'large-tower') continue
    const fortRule = rc.buildings.get(fort.type)
    const fortRadius = fortRule?.territory ?? 7
    // Only mark redundant when OTHER friendly military buildings cover fort's entire territory perimeter (P2)
    let fullyCoveredByOthers = true
    const sampleSteps = 12
    for (let s = 0; s < sampleSteps && fullyCoveredByOthers; s++) {
      const ang = (s / sampleSteps) * Math.PI * 2
      const px = Math.max(0, Math.min(width - 1, Math.round(fort.x + Math.cos(ang) * fortRadius)))
      const py = Math.max(0, Math.min(height - 1, Math.round(fort.y + Math.sin(ang) * fortRadius)))
      if (view.owner[py * width + px] !== player) continue
      let coveredByOther = false
      for (let j = 0; j < activeForts.length; j++) {
        if (j === i) continue
        const other = activeForts[j]!
        const otherR = rc.buildings.get(other.type)?.territory ?? 0
        if (otherR > 0 && distance(other, { x: px, y: py }) <= otherR) {
          coveredByOther = true
          break
        }
      }
      if (!coveredByOther) fullyCoveredByOthers = false
    }
    if (fullyCoveredByOthers) return fort
  }
  return null
}

const DIR_DX = [0, 1, 1, 0, -1, -1] as const
const DIR_DY = [-1, 0, 1, 1, 0, -1] as const

function hasMatchingNeighbour(width: number, height: number, tile: number, test: (n: number) => boolean): boolean {
  const x = tile % width, y = (tile - x) / width
  for (let d = 0; d < 6; d++) {
    const nx = x + DIR_DX[d]!, ny = y + DIR_DY[d]!
    if (nx >= 0 && ny >= 0 && nx < width && ny < height && test(ny * width + nx)) return true
  }
  return false
}

/** Finds a legal coastal placement for shipyard or harbor near explored water inside owned land. */
/**
 * Where a resting pioneer of the player's should claim next to bring its land to the sea: the unowned tile beside
 * its own land, on the home island, that is nearest known shore. Null without such a pioneer or such a tile.
 */
let scratchShoreX = new Int32Array(0)
let scratchShoreY = new Int32Array(0)

function coastFrontier(o: Observation): Point | null {
  const keep = homeKeep(o)
  const pioneer = o.view.settlers.find(s => s.owner === o.player && s.profession === 'pioneer' && !s.inside && !s.cargo && s.action !== 'walking' && (!s.busy || s.diagnostic === 'duty complete'))
  if (!keep || !pioneer) return null
  const sea = seaTiles(o)
  if (!sea.size) return null
  const { width, height } = o, ownerLayer = o.view.owner, player = o.player
  const { blocking: blocked } = rulesCache(o.rules)
  const wMinus1 = width - 1, hMinus1 = height - 1
  const d0 = -width, d1 = 1, d2 = width + 1, d3 = width, d4 = -1, d5 = -width - 1
  // The home island, and the shore tiles on it.
  const island = mainland(o)
  if (scratchShoreX.length < island.size) {
    scratchShoreX = new Int32Array(island.size)
    scratchShoreY = new Int32Array(island.size)
  }
  const shoreX = scratchShoreX, shoreY = scratchShoreY
  let shoreLen = 0
  for (const t of island) {
    const x = t % width, y = (t - x) / width
    let touchesSea = false
    if (x > 0 && x < wMinus1 && y > 0 && y < hMinus1) {
      touchesSea = sea.has(t + d0) || sea.has(t + d1) || sea.has(t + d2) || sea.has(t + d3) || sea.has(t + d4) || sea.has(t + d5)
    }
    else {
      if (y > 0 && sea.has(t + d0)) touchesSea = true
      else if (x < wMinus1 && sea.has(t + d1)) touchesSea = true
      else if (x < wMinus1 && y < hMinus1 && sea.has(t + d2)) touchesSea = true
      else if (y < hMinus1 && sea.has(t + d3)) touchesSea = true
      else if (x > 0 && sea.has(t + d4)) touchesSea = true
      else if (x > 0 && y > 0 && sea.has(t + d5)) touchesSea = true
    }
    if (touchesSea) { shoreX[shoreLen] = x; shoreY[shoreLen] = y; shoreLen++ }
  }
  if (shoreLen === 0) return null
  let bestX = -1, bestY = -1, least = Infinity
  for (const t of island) {
    if (ownerLayer[t] !== 0) continue
    const obj = o.object(t)
    if (obj !== null && blocked.has(obj)) continue
    const px = t % width, py = (t - px) / width
    let bordersPlayer = false
    if (px > 0 && px < wMinus1 && py > 0 && py < hMinus1) {
      bordersPlayer = ownerLayer[t + d0] === player || ownerLayer[t + d1] === player || ownerLayer[t + d2] === player || ownerLayer[t + d3] === player || ownerLayer[t + d4] === player || ownerLayer[t + d5] === player
    }
    else {
      if (py > 0 && ownerLayer[t + d0] === player) bordersPlayer = true
      else if (px < wMinus1 && ownerLayer[t + d1] === player) bordersPlayer = true
      else if (px < wMinus1 && py < hMinus1 && ownerLayer[t + d2] === player) bordersPlayer = true
      else if (py < hMinus1 && ownerLayer[t + d3] === player) bordersPlayer = true
      else if (px > 0 && ownerLayer[t + d4] === player) bordersPlayer = true
      else if (px > 0 && py > 0 && ownerLayer[t + d5] === player) bordersPlayer = true
    }
    if (!bordersPlayer) continue
    let d = least
    for (let i = 0; i < shoreLen; i++) {
      const dx = px - shoreX[i]!, dy = py - shoreY[i]!
      const adx = dx < 0 ? -dx : dx, ady = dy < 0 ? -dy : dy
      if (adx >= d || ady >= d) continue
      const dist = (dx >= 0) === (dy >= 0) ? (adx > ady ? adx : ady) : adx + ady
      if (dist < d) d = dist
    }
    if (d < least) { least = d; bestX = px; bestY = py }
  }
  return bestX >= 0 ? { x: bestX, y: bestY } : null
}

const seas = new WeakMap<object, ReadonlySet<number>>()
let scratchSeaSeen = new Uint8Array(0)
let scratchSeaOpen = new Int32Array(0)
let scratchSeaBody = new Int32Array(0)
let scratchSeaTiles = new Int32Array(0)
/** Known water that is coast: bodies of at least the profile's size. A pond near home is not where a yard can stand. */
function seaTiles(o: Observation): ReadonlySet<number> {
  const known = seas.get(o.view)
  if (known) return known
  if (o.topoCache?.sea) {
    seas.set(o.view, o.topoCache.sea)
    return o.topoCache.sea
  }
  const cache = rulesCache(o.rules)
  const waterIds = cache.water, waterMask = cache.waterMask, tc = o.terrainCode, least = o.rules.coastalWater ?? 1
  const { width, height } = o, size = width * height, expLayer = o.view.explored
  const expWords = wordsOf(expLayer)
  const wet = tc
    ? (t: number): boolean => { if (expLayer[t] !== 1) return false; const c = tc(t); return c >= 0 && waterMask[c] === 1 }
    : (t: number): boolean => expLayer[t] === 1 && waterIds.has(o.terrain(t) ?? '')
  if (scratchSeaSeen.length < size) {
    scratchSeaSeen = new Uint8Array(size)
    scratchSeaOpen = new Int32Array(size)
    scratchSeaBody = new Int32Array(size)
    scratchSeaTiles = new Int32Array(size)
  }
  else {
    scratchSeaSeen.fill(0, 0, size)
  }
  const seen = scratchSeaSeen, open = scratchSeaOpen, body = scratchSeaBody, seaList = scratchSeaTiles
  let seaMask: Uint8Array | null = null
  let seaCount = 0
  for (let t = 0; t < size; t++) {
    if (expWords && (t & 3) === 0) {
      while (t + 4 <= size && expWords[t >> 2] === 0) t += 4
      if (t >= size) break
    }
    if (seen[t] || !wet(t)) continue
    seen[t] = 1
    let bodyLen = 0, openLen = 0
    body[bodyLen++] = t; open[openLen++] = t
    while (openLen > 0) {
      const cur = open[--openLen]!
      const x = cur % width, y = (cur - x) / width
      for (let d = 0; d < 6; d++) {
        const nx = x + DIR_DX[d]!, ny = y + DIR_DY[d]!
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
        const n = ny * width + nx
        if (!seen[n] && wet(n)) { seen[n] = 1; body[bodyLen++] = n; open[openLen++] = n }
      }
    }
    if (bodyLen >= least) {
      if (!seaMask) seaMask = new Uint8Array(size)
      for (let i = 0; i < bodyLen; i++) {
        const tile = body[i]!
        seaMask[tile] = 1
        seaList[seaCount++] = tile
      }
    }
  }
  const sea = seaMask ? new TileBitSet(seaMask, seaList.slice(0, seaCount), seaCount) : EMPTY_TILE_SET
  seas.set(o.view, sea)
  if (o.topoCache) o.topoCache.sea = sea
  return sea
}

let scratchCoastChecked = new Uint32Array(0)
let scratchCoastStamp = 0

/** With `accept`, only such tiles are sites, and the whole known coast is searched, not just the nearest stretch. */
function findCoastalSite(o: Observation, building: string, accept?: (tile: number) => boolean): Point | null {
  const sea = seaTiles(o)
  if (!sea.size) return null
  const { width, height } = o, ownerLayer = o.view.owner, player = o.player
  const waterTiles: Point[] = []
  for (const t of sea) {
    if (hasMatchingNeighbour(width, height, t, n => !sea.has(n))) {
      const x = t % width
      waterTiles.push({ x, y: (t - x) / width })
    }
  }
  if (!waterTiles.length) return null
  const home = homeKeep(o)
  if (home) waterTiles.sort((a, b) => distance(a, home) - distance(b, home) || a.y - b.y || a.x - b.x)
  // A tower can own both banks before the first ferry exists. The workers
  // who need to build that ferry must be able to reach its shipyard on foot.
  const shore = building === 'shipyard' && o.rules.deliveryRouting ? mainland(o) : null
  const mapSize = width * height
  if (scratchCoastChecked.length < mapSize) { scratchCoastChecked = new Uint32Array(mapSize); scratchCoastStamp = 0 }
  if (++scratchCoastStamp === 0xFFFFFFFF) { scratchCoastChecked.fill(0); scratchCoastStamp = 1 }
  const checked = scratchCoastChecked, stamp = scratchCoastStamp
  const tryTile = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false
    const tile = y * width + x
    if (checked[tile] === stamp || ownerLayer[tile] !== player || (shore && !shore.has(tile)) || (accept && !accept(tile))) return false
    checked[tile] = stamp
    return !o.placement(building, x, y)
  }
  const limit = accept ? waterTiles.length : Math.min(waterTiles.length, 60)
  for (let i = 0; i < limit; i++) {
    const w = waterTiles[i]!, wx = w.x, wy = w.y
    for (let r = 2; r <= 9; r++) {
      const topY = wy - r
      if (topY >= 0 && topY < height) {
        const x0 = Math.max(0, wx - r), x1 = Math.min(width - 1, wx + r)
        for (let x = x0; x <= x1; x++) if (tryTile(x, topY)) return { x, y: topY }
      }
      const midY0 = Math.max(0, wy - r + 1), midY1 = Math.min(height - 1, wy + r - 1)
      const leftX = wx - r, rightX = wx + r
      const hasLeft = leftX >= 0 && leftX < width, hasRight = rightX >= 0 && rightX < width
      if (hasLeft || hasRight) {
        for (let y = midY0; y <= midY1; y++) {
          if (hasLeft && tryTile(leftX, y)) return { x: leftX, y }
          if (hasRight && tryTile(rightX, y)) return { x: rightX, y }
        }
      }
      const botY = wy + r
      if (botY >= 0 && botY < height) {
        const x0 = Math.max(0, wx - r), x1 = Math.min(width - 1, wx + r)
        for (let x = x0; x <= x1; x++) if (tryTile(x, botY)) return { x, y: botY }
      }
    }
  }
  return null
}

/**
 * Decides legal shipyard construction, ferry colonization, cargo harbor routes,
 * and automatic replacement if a transport vessel is lost.
 */
export function decideNavalAndColony(o: Observation, profile: DifficultyProfile, pioneerOrdered = false, claims: ColonyClaims = { pioneers: false }): Order[] {
  const rc = rulesCache(o.rules)
  if (!profile.useNaval || !rc.hasShipyard) return []
  const orders: Order[] = []
  const view = o.view
  let shipyard: Observation['view']['buildings'][number] | undefined
  const harbors: Observation['view']['buildings'][number][] = []
  for (let i = 0; i < view.buildings.length; i++) {
    const b = view.buildings[i]!
    if (b.owner !== o.player) continue
    if (!shipyard && b.type === 'shipyard') shipyard = b
    if (b.type === 'harbor' && b.phase === 'active') harbors.push(b)
  }
  const ferries: NonNullable<Observation['view']['ships']> = []
  const cargoShips: NonNullable<Observation['view']['ships']> = []
  const ships = view.ships
  if (ships) {
    for (let i = 0; i < ships.length; i++) {
      const s = ships[i]!
      if (s.owner !== o.player) continue
      if (s.kind === 'ferry') ferries.push(s)
      else if (s.kind === 'cargo') cargoShips.push(s)
    }
  }

  // 1. Build a shipyard on explored coast when materials allow.
  if (!shipyard && (view.goods.plank ?? 0) >= 6 && (view.goods.stone ?? 0) >= 6) {
    const spot = findCoastalSite(o, 'shipyard')
    if (spot) { orders.push({ type: 'build', building: 'shipyard', ...spot }); return orders }
    // No ground of its own by the sea: an idle pioneer extends the land toward the nearest known shore.
    const toward = pioneerOrdered ? null : coastFrontier(o)
    if (toward) orders.push({ type: 'specialists', profession: 'pioneer', ...toward, count: 1 })
  }

  // 2. Replace lost vessels or build initial ferry + cargo ship when shipyard is active (R7: account for shipQueue).
  if (shipyard && shipyard.phase === 'active' && !shipyard.suspended && shipyard.cycle === 0) {
    const syRule = rc.buildings.get('shipyard')!.shipyard!
    const queued = shipyard.shipQueue ?? []
    const queuedFerries = queued.filter(k => k === 'ferry').length
    const queuedCargo = queued.filter(k => k === 'cargo').length
    const hasGoods = (need: Record<string, number>) => Object.entries(need).every(([g, n]) => (view.goods[g] ?? 0) >= n)
    if (queued.length === 0) {
      if (ferries.length + queuedFerries < profile.maxFerries) {
        if (shipyard.shortage !== 'inputs') orders.push({ type: 'build-ship', building: shipyard.id, kind: 'ferry' })
      }
      else if (harbors.length >= 2 && cargoShips.length + queuedCargo < profile.maxCargoShips && hasGoods(syRule.cargoInputs)) {
        orders.push({ type: 'build-ship', building: shipyard.id, kind: 'cargo' })
      }
      else if (harbors.length === 1 && o.rules.seaLanding === 'own-shore' && cargoShips.length + queuedCargo === 0 && shipyard.shortage !== 'inputs') {
        orders.push({ type: 'build-ship', building: shipyard.id, kind: 'cargo' })
      }
    }
  }

  // 3. Operate ferries. Pioneers used to be taken aboard and set down again on the nearest unowned shore, which
  // was the home shore: the ferry never sailed and was never free. Ferries now carry soldiers across the water.
  orders.push(...decideInvasion(o, profile, ferries, cargoShips, claims))

  // 4. Operate cargo ships between owned harbors (mainland -> colony supply).
  if (harbors.length >= 2) {
    let origin = harbors[0]!, colony = harbors[1]!
    if (colony.id < origin.id) { const tmp = origin; origin = colony; colony = tmp }
    for (let i = 2; i < harbors.length; i++) {
      const h = harbors[i]!
      if (h.id < origin.id) { colony = origin; origin = h }
      else if (h.id < colony.id) colony = h
    }
    for (const ship of cargoShips) {
      if (ship.cargo.length === 0 && !ship.routed) {
        orders.push({ type: 'sea-route', ship: ship.id, fromHarbor: origin.id, toHarbor: colony.id, orders: [{ good: 'plank', amount: -1 }, { good: 'stone', amount: -1 }] })
      }
    }
  }

  return orders
}

/** Soldiers a ferry waits for before it sails: a landing of fewer does not hold a beach. */
const LANDING_PARTY = 5
/** Pioneers who found a colony, the ground they claim before most of them turn to carrying, and what is built first. */
const COLONY_PIONEERS = 3, COLONY_TILES = 150
/** The carrier quota, in percent, while a colony waits on a colonist to take up a shovel. An engineering choice. */
export const COLONY_CARRIER_RATIO = 10
/** What a colony builds after its first building, in order. An engineering choice. */
const COLONY_PLAN = ['small-residence', 'woodcutter', 'sawmill', 'forester', 'stonecutter']

/**
 * Carries soldiers across water once the home island holds nothing left to find. An engineering policy, with only
 * what the player has seen: the ferry gathers a party, sails along a turning heading through water it knows until
 * it finds foreign shore, lands there, and comes back for more.
 */
function decideInvasion(o: Observation, profile: DifficultyProfile, ferries: NonNullable<Observation['view']['ships']>, cargoShips: NonNullable<Observation['view']['ships']> = [], claims: ColonyClaims = { pioneers: false }): Order[] {
  const { view } = o, orders: Order[] = []
  if (!ferries.length && !cargoShips.length) return orders
  const relations = Object.entries(view.diplomacy ?? {}).filter(([pair]) => pair.split(':').includes(String(o.player))).map(([, status]) => status)
  const peaceful = relations.length > 0 && !relations.includes('war')
  const at = (p: Point): number => indexOf(o, p.x, p.y)
  const point = (t: number): Point => ({ x: t % o.width, y: Math.floor(t / o.width) })
  // A soldier aboard is reported at his ship's position: he is not standing anywhere.
  const embarked = new Set((view.ships ?? []).flatMap(ship => ship.passengers))
  // A boarding order would cancel the retreat, even on the tick it starts.
  const patients = new Set(o.clinic?.wounded.filter(s => s.treatment).map(s => s.id))
  if (claims.patient !== undefined) patients.add(claims.patient)
  const troops = view.settlers.filter(s => s.owner === o.player && s.rank !== undefined && !s.inside && !embarked.has(s.id) && !patients.has(s.id))
  const keep = homeKeep(o)
  if (!keep) return orders
  const rc = rulesCache(o.rules)
  const { walkable, water, buildings: rules } = rc
  const { width, height } = o
  const land = (t: number): boolean => o.explored(t) && walkable.has(o.terrain(t) ?? '')
  // The home island is the land a free soldier can walk, when that includes the player's own ground. With every
  // free soldier aboard it is read from the land instead: the known land joined to the ground around the castle.
  const nearKeep = area(o, keep, 6).filter(t => view.owner[t] === o.player)
  let homeland: ReadonlySet<number> | null = null
  for (const soldier of troops.slice().sort((a, b) => Number(view.owner[at(b)] === o.player) - Number(view.owner[at(a)] === o.player) || a.id - b.id).slice(0, 3)) {
    const region = o.reachable(soldier.id)
    if (nearKeep.some(t => region.has(t))) { homeland = region; break }
  }
  // Extend the soldiers' ground through trees and buildings. Without a
  // soldier route, start near the keep. A distant tower can own the far
  // shore, so it cannot serve as a starting point for this search.
  const island = new Set(homeland ?? nearKeep.filter(land)), frontier = [...island]
  while (frontier.length) {
    const cur = frontier.pop()!
    const x = cur % width, y = (cur - x) / width
    for (let d = 0; d < 6; d++) {
      const nx = x + DIR_DX[d]!, ny = y + DIR_DY[d]!
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
      const n = ny * width + nx
      if (!island.has(n) && land(n)) { island.add(n); frontier.push(n) }
    }
  }
  const home: ReadonlySet<number> = homeland ?? island
  const foreign = (t: number): boolean => land(t) && !island.has(t) && view.owner[t] !== o.player
  const across = (p: Point): boolean => land(at(p)) && !island.has(at(p))
  const own = view.buildings.filter(b => b.owner === o.player)
  // A colony: ground of the player's own across the water, the people on it, and what they have built.
  const colony: number[] = []
  for (let t = 0; t < o.width * o.height; t++) if (view.owner[t] === o.player && land(t) && !island.has(t)) colony.push(t)
  const colonySet = new Set(colony)
  const people = view.settlers.filter(s => s.owner === o.player && !s.inside && !embarked.has(s.id))
  const pioneers = people.filter(s => s.profession === 'pioneer')
  const pioneersAcross = pioneers.filter(across), pioneersHome = pioneers.filter(s => island.has(at(s)))
  const workersAcross = people.filter(s => ['carrier', 'builder', 'digger'].includes(s.profession) && across(s))
  // A castle or tower taken across the water holds ground and houses nobody: a colony is what its people build.
  const colonyBuildings = own.filter(b => colonySet.has(at(b)) && !rules.get(b.type)?.military)
  const resting = (s: { busy?: boolean, action: string, diagnostic?: string | null }): boolean => (!s.busy || s.diagnostic === 'duty complete') && s.action !== 'walking'
  // Pioneers cross in peace or behind soldiers already ashore, while the far side has none of the player's people.
  const settling = !pioneersAcross.length && !workersAcross.length && !colonyBuildings.some(b => b.phase === 'active') && !pioneers.some(s => embarked.has(s.id)) && (peaceful || troops.some(across))
  orders.push(...decideColony())

  /** Claims ground across the water, turns pioneers into its first carriers, has goods landed and builds from them. */
  function decideColony(): Order[] {
    const out: Order[] = []
    if (!colony.length && !pioneersAcross.length) return out
    const idle = pioneersAcross.filter(resting).sort((a, b) => a.id - b.id)
    const blocking = rc.blocking
    // The colony proper is the ground its people stand on and what joins it: a tower at home can claim a stretch
    // of the far shore that nobody there can walk to through the player's own land.
    const settled = new Set<number>(), reach: number[] = []
    // The land its people stand on, whether or not the tile under them is theirs yet.
    const ground = new Set<number>()
    for (const s of [...workersAcross, ...pioneersAcross]) if (!ground.has(at(s))) { ground.add(at(s)); reach.push(at(s)) }
    while (reach.length) {
      const cur = reach.pop()!
      const x = cur % width, y = (cur - x) / width
      for (let d = 0; d < 6; d++) {
        const nx = x + DIR_DX[d]!, ny = y + DIR_DY[d]!
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
        const n = ny * width + nx
        if (land(n) && !ground.has(n)) { ground.add(n); reach.push(n) }
      }
    }
    // Of that ground, only what joins the tiles its people stand on through the player's own land: carriers do not
    // leave their own territory, so a site or a landing place on a detached stretch is one they never reach.
    const folk = [...workersAcross, ...pioneersAcross]
    const joined = new Set<number>(colony.filter(t => ground.has(t) && folk.some(s => distance(point(t), s) <= 2))), walk = [...joined]
    while (walk.length) {
      const cur = walk.pop()!
      const x = cur % width, y = (cur - x) / width
      for (let d = 0; d < 6; d++) {
        const nx = x + DIR_DX[d]!, ny = y + DIR_DY[d]!
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
        const n = ny * width + nx
        if (colonySet.has(n) && !joined.has(n)) { joined.add(n); walk.push(n) }
      }
    }
    for (const t of ground) if (colonySet.has(t) && (!joined.size || joined.has(t))) settled.add(t)
    const centre = workersAcross[0] ?? pioneersAcross[0]
    const nearest = (a: number, b: number): number => centre ? distance(point(a), centre) - distance(point(b), centre) || a - b : a - b
    // Ground enough: a first building fits on it, or the pioneers have claimed all they were sent for.
    const fits = (type: string): Point | undefined => [...settled].sort(nearest).map(point).find(p => !o.placement(type, p.x, p.y))
    // Room for the building the colony will actually start with: a woodcutter among trees, or else a storage area.
    // Ground that held a woodcutter's hut but neither trees nor a storage area left the pioneers idle for good.
    const first = (): boolean => [...settled].map(point).some(p => !o.placement('woodcutter', p.x, p.y) && o.harvestable('woodcutter', p.x, p.y)) || (rules.has('storage') ? !!fits('storage') : !!fits('woodcutter'))
    let sorted: Point[] | undefined
    const sites = (): Point[] => sorted ??= [...settled].sort(nearest).map(point)
    /** Where the colony would put a building of this type on the ground it holds. */
    const siteOf = (type: string): Point | undefined => {
      const harvest = rules.get(type)?.workflow?.kind === 'harvest'
      // A woodcutter with no trees it knows of stands within reach of the colony's forester: the plantings fill
      // the ground right beside the forester, and the player does not see trees grow on ground nobody watches.
      const nursery = type === 'woodcutter' ? colonyBuildings.find(b => b.type === 'forester') : undefined
      return sites().find(p => !o.placement(type, p.x, p.y) && (!harvest || o.harvestable(type, p.x, p.y)))
        ?? (nursery ? sites().filter(p => distance(p, nursery) <= 12).sort((a, b) => distance(a, nursery) - distance(b, nursery) || at(a) - at(b)).find(p => !o.placement(type, p.x, p.y)) : undefined)
    }
    // The shared reserve changes when pioneers can cross. A treeless landing
    // needs room for a forester and woodcutter before a mill can use local logs.
    // Keep the previous build order for campaigns using the older rules.
    const needsTimber = o.rules.carrierReserve === 'shared' && rules.has('woodcutter') && !colonyBuildings.some(b => b.type === 'woodcutter')
    const wanted = COLONY_PLAN.filter(type => rules.has(type) && !colonyBuildings.some(b => b.type === type)
      && !(needsTimber && type === 'sawmill'))
    // A colony that stands, still has buildings to come and has no site for any of them needs more ground: a
    // pioneer goes on claiming, or one of its carriers takes up a shovel again.
    const cramped = colonyBuildings.some(b => b.phase === 'active') && colonyBuildings.every(b => b.phase === 'active') && wanted.length > 0 && !wanted.some(siteOf)
    // A colony can have the right tools and idle workers while the global
    // reserve blocks hiring. Free a place only while the workplace waits.
    if (o.releaseRatio && workersAcross.some(s => s.profession === 'carrier' && !s.busy && !s.cargo)
      && colonyBuildings.some(b => b.phase === 'active' && !b.suspended && !b.worker && rules.get(b.type)?.worker && b.shortage === 'carriers'))
      claims.quota = o.releaseRatio
    // Ground with no shore of its own cannot be supplied: a cargo ship lands only on its owner's shore. Land taken
    // with a captured stronghold lies inland, and a colony on it waited for a ship that had nowhere to land.
    const brine = seaTiles(o)
    const beach = (t: number): boolean => hasMatchingNeighbour(width, height, t, n => brine.has(n))
    let hasBeach = false
    for (const t of settled) if (beach(t)) { hasBeach = true; break }
    const coastless = settled.size > 0 && !hasBeach
    const roomy = settled.size >= COLONY_TILES && (settled.size >= COLONY_TILES * 4 || first()) && !cramped && !coastless
    let claiming = false
    // A pioneer continues claiming nearby tiles after the first order.
    // Repeating that order while the pioneer is busy can turn every local
    // carrier into a pioneer, leaving nobody to haul the landed materials.
    const expanding = o.rules.carrierReserve === 'shared' && pioneersAcross.length > 0
    if ((idle.length || (!expanding && (cramped || coastless))) && !roomy) {
      // A colonist takes up a shovel again only if a carrier can be spared: the quota that holds carriers back is
      // counted over the whole settlement, and a colony short of ground waited on it for good.
      if ((cramped || coastless) && !idle.length) claims.quota = COLONY_CARRIER_RATIO
      // Toward the middle of what is held, so the ground grows round and deep enough to build on, not as a strip
      // along the water.
      let cx = 0, cy = 0
      for (const t of settled) { cx += t % o.width; cy += Math.floor(t / o.width) }
      const middle = settled.size ? { x: Math.round(cx / settled.size), y: Math.round(cy / settled.size) } : idle[0] ?? centre!
      // Without a shore the ground grows toward the nearest one it knows of.
      let aim = middle
      if (coastless) {
        let near: Point | null = null
        for (let t = 0; t < o.width * o.height; t++) if (foreign(t) && ground.has(t) && beach(t) && (!near || distance(point(t), middle) < distance(near, middle))) near = point(t)
        if (near) aim = near
      }
      let spot: Point | null = null
      for (let t = 0; t < o.width * o.height; t++) {
        // A tree or a rock cannot be walked to: an order to one equips nobody.
        if (!foreign(t) || !ground.has(t) || view.owner[t] !== 0 || blocking.has(o.object(t) ?? '')) continue
        // With ground of its own on this land a pioneer only extends it: a tile apart from it cannot be claimed.
        if (settled.size && !hasMatchingNeighbour(width, height, t, n => settled.has(n))) continue
        const p = point(t)
        if ((settled.size > 0 || distance(p, middle) <= 24) && (!spot || distance(p, aim) < distance(spot, aim))) spot = p
      }
      // Nothing it knows of is left to claim, and there may be more land in the dark beside its own: a pioneer is
      // sent to a tile there, as a player clicks into the unknown. Water refuses him, so the tile changes with time.
      if (!spot && settled.size) {
        const darkSet = new Set<number>()
        for (const t of settled) {
          const x = t % width, y = (t - x) / width
          for (let d = 0; d < 6; d++) {
            const nx = x + DIR_DX[d]!, ny = y + DIR_DY[d]!
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
            const n = ny * width + nx
            if (!o.explored(n)) darkSet.add(n)
          }
        }
        if (darkSet.size) {
          const dark = [...darkSet].sort((a, b) => a - b)
          spot = point(dark[Math.floor(view.tick / 40) % dark.length]!)
        }
      }
      if (spot) { out.push({ type: 'specialists', profession: 'pioneer', ...spot, count: Math.max(1, idle.length) }); claiming = true }
    }
    // Enough ground, or all there is to be had with room for a first building: the pioneers lay down their shovels
    // and carry. They are the colony's first people. A small land mass can hold fewer tiles than a colony asks
    // for, and pioneers who had claimed all of it stood idle beside the landed planks for good.
    if (!claiming && idle.length && !coastless && (roomy || (!cramped && first())) && workersAcross.length < COLONY_PIONEERS) {
      // A landing can straddle the border. Only pioneers on our side can
      // put down their shovels. Keep them free of a competing frontier order.
      if (o.rules.ferryCrews) {
        for (const pioneer of idle.filter(p => !p.cargo && colonySet.has(at(p)))) {
          claims.pioneers = true
          out.push({ type: 'dismiss', profession: 'pioneer', settler: pioneer.id, count: 1 })
        }
      }
      else out.push({ type: 'dismiss', profession: 'pioneer', count: idle.length + pioneersHome.filter(resting).length })
    }
    if (!colony.length) return out
    // A landing dock at home, from which a cargo ship supplies the colony.
    const docks = own.filter(b => rules.get(b.type)?.harbor && island.has(at(b)))
    if (!docks.length && (view.goods.plank ?? 0) >= 4 && (view.goods.stone ?? 0) >= 4) {
      // On the home island, wherever its coast has room: the nearest stretch of coast is where the shipyard stands,
      // and with ground of its own across the water the nearest site could lie on the colony's side.
      const spot = findCoastalSite(o, 'harbor', tile => island.has(tile))
      if (spot) out.push({ type: 'build', building: 'harbor', ...spot })
      // No room for a dock on the ground it holds by the sea: a pioneer at home widens it toward the shore, as for
      // the shipyard. A strip a tower holds along the coast is too thin for the dock's footprint.
      else if (!pioneersHome.some(p => p.busy)) {
        const toward = coastFrontier(o)
        if (toward) out.push({ type: 'specialists', profession: 'pioneer', ...toward, count: 1 })
      }
    }
    const dock = docks.find(b => b.phase === 'active')
    const landed = (good: string): number => view.stacks.filter(st => st.owner === o.player && st.good === good && !st.building && colonySet.has(st.tile)).reduce((n, st) => n + st.amount, 0)
    // Sea, not a pond: a cargo ship is refused a landing place it cannot reach.
    const sea = seaTiles(o)
    let shore: number | undefined
    for (const t of settled) {
      if (!hasMatchingNeighbour(width, height, t, n => sea.has(n))) continue
      if (shore === undefined || nearest(t, shore) < 0) shore = t
    }
    if (dock && shore !== undefined && !colonyBuildings.some(b => b.phase === 'active') && landed('plank') < 4) {
      const ship = cargoShips.find(sh => !sh.routed && !sh.sailing && !sh.cargo.length)
      // A hammer for the builder and an axe for the woodcutter the colony builds first.
      const has = (good: string): boolean => landed(good) > 0 || people.some(s => s.tool === good && across(s))
      const tools = ['hammer', 'axe'].filter(good => !has(good)).map(good => ({ good, amount: 1 }))
      if (ship) out.push({ type: 'sea-route', ship: ship.id, fromHarbor: dock.id, ...point(shore), orders: [{ good: 'plank', amount: 6 }, { good: 'stone', amount: 4 }, ...tools] })
    }
    // The first building, from what was landed and by the people who crossed.
    if (workersAcross.length >= 2 && !colonyBuildings.length && landed('plank') >= 2) {
      // A woodcutter where trees stand in its reach; without any, a storage area, which needs neither worker nor trees.
      const open = [...settled].sort(nearest).map(point)
      const wood = open.find(p => !o.placement('woodcutter', p.x, p.y) && o.harvestable('woodcutter', p.x, p.y))
      const store = wood || !rules.has('storage') ? undefined : open.find(p => !o.placement('storage', p.x, p.y))
      if (wood) out.push({ type: 'build', building: 'woodcutter', ...wood })
      else if (store) out.push({ type: 'build', building: 'storage', ...store })
    }
    // A site across the water that still lacks what it is built from, or a tool nobody there holds, has it sent.
    // The first run is asked for once: a ship that sailed without the stone or the hammer left the first site
    // standing unbuilt beside its planks for good, with planks enough on the shore that no second run was asked.
    const unbuilt = colonyBuildings.find(b => b.phase !== 'active')
    if (dock && shore !== undefined && unbuilt) {
      // What the site has used is not the player's to read, so each good is counted by what lies at the site and
      // on the colony's ground. A good the site has already taken in is then sent once more than it needs, and
      // stays for the next building.
      const atSite = (good: string): number => view.stacks.filter(st => st.building === unbuilt.id && st.good === good).reduce((n, st) => n + st.amount, 0)
      const lacking = Object.entries(rules.get(unbuilt.type)!.cost).map(([good, n]) => ({ good, amount: n - atSite(good) - landed(good) })).filter(order => order.amount > 0)
      const tool = unbuilt.shortage?.startsWith('tool:') ? unbuilt.shortage.slice(5) : null
      if (tool && !landed(tool) && !people.some(s => s.tool === tool && across(s))) lacking.push({ good: tool, amount: 1 })
      const ship = cargoShips.find(sh => !sh.routed && !sh.sailing && !sh.cargo.length)
      if (ship && lacking.length) out.push({ type: 'sea-route', ship: ship.id, fromHarbor: dock.id, ...point(shore), orders: lacking })
    }
    // After the first building the colony grows one building at a time, each from goods landed for it: a residence
    // for people of its own, then wood, planks and stone of its own. With a sawmill it no longer waits on the ship.
    // Once logs can be cut, site the sawmill before further planting fills open ground.
    if (dock && colonyBuildings.some(b => b.phase === 'active') && colonyBuildings.every(b => b.phase === 'active')) {
      const held = (good: string): number => view.stacks.filter(st => st.owner === o.player && st.good === good && colonySet.has(st.tile) && (!st.building || st.role === 'storage' || st.role === 'output')).reduce((n, st) => n + st.amount, 0)
      for (const type of wanted) {
        const rule = rules.get(type)!
        const spot = siteOf(type)
        if (!spot) continue
        const tool = rule.worker ? rc.professionTool.get(rule.worker) ?? null : null
        const lacking = Object.entries(rule.cost).map(([good, n]) => ({ good, amount: n - held(good) })).filter(order => order.amount > 0)
        if (tool && !held(tool) && !people.some(s => s.tool === tool && across(s))) lacking.push({ good: tool, amount: 1 })
        if (!lacking.length) out.push({ type: 'build', building: type, ...spot })
        else {
          const ship = cargoShips.find(sh => !sh.routed && !sh.sailing && !sh.cargo.length)
          if (ship && shore !== undefined) out.push({ type: 'sea-route', ship: ship.id, fromHarbor: dock.id, ...point(shore), orders: lacking })
        }
        break
      }
    }
    return out
  }
  const cap = rc.ferryCapacity
  const party = Math.min(cap, Math.max(LANDING_PARTY, profile.attackThreshold))
  for (const ferry of ferries) {
    if (ferry.sailing) continue
    const aboard = ferry.passengers.length
    // Home waters are those beside the player's own land on the home island. Ground taken across the water is not
    // home: a ferry that counted it so lay off the conquered shore for the rest of the game.
    const atHome = area(o, ferry, 6).some(t => view.owner[t] === o.player && island.has(t))
    if (aboard) {
      // Pioneers go ashore on ground that is nobody's; soldiers alone land on any foreign shore.
      const settlers = ferry.passengers.some(id => view.settlers.find(s => s.id === id)?.profession === 'pioneer')
      const open = (t: number): boolean => settlers ? land(t) && !island.has(t) && (view.owner[t] === 0 || view.owner[t] === o.player) : foreign(t)
      // Foreign shore beside the ferry: land.
      const beach = area(o, ferry, 4).find(open)
      if (beach !== undefined) { orders.push({ type: 'disembark-ship', ship: ferry.id, ...point(beach) }); continue }
      // Foreign shore it knows of: the nearest. Otherwise the edge of known water along a heading that turns slowly.
      const heading = DIRECTIONS[Math.floor(view.tick / (SCOUT_EVERY * 3)) % 6]!
      const ahead = { x: keep.x + heading[0] * width, y: keep.y + heading[1] * height }
      let bestShore: Point | null = null, bestShoreDist = Infinity, bestShoreTile = Infinity
      let bestEdge: Point | null = null, bestEdgeDist = Infinity, bestEdgeTile = Infinity
      for (let t = 0; t < width * height; t++) {
        if (open(t) && hasMatchingNeighbour(width, height, t, n => o.explored(n) && water.has(o.terrain(n) ?? ''))) {
          const p = point(t), d = distance(p, ferry)
          if (d < bestShoreDist || (d === bestShoreDist && t < bestShoreTile)) { bestShoreDist = d; bestShoreTile = t; bestShore = p }
        }
        else if (!bestShore && o.explored(t) && water.has(o.terrain(t) ?? '') && hasMatchingNeighbour(width, height, t, n => !o.explored(n))) {
          const p = point(t)
          if (distance(p, ferry) > 1) {
            const d = distance(p, ahead)
            if (d < bestEdgeDist || (d === bestEdgeDist && t < bestEdgeTile)) { bestEdgeDist = d; bestEdgeTile = t; bestEdge = p }
          }
        }
      }
      const target = bestShore ?? bestEdge
      if (target) orders.push({ type: 'move-ship', ship: ferry.id, ...target })
      continue
    }
    // An empty ferry away from home sails back for the next party.
    if (!atHome) {
      const yard = view.buildings.find(b => b.owner === o.player && b.type === 'shipyard') ?? keep
      let berth: Point | null = null
      for (let t = 0; t < width * height; t++) {
        // Water that touches the player's own shore, so a party can board from it.
        if (!o.explored(t) || !water.has(o.terrain(t) ?? '') || !hasMatchingNeighbour(width, height, t, n => view.owner[n] === o.player && island.has(n))) continue
        const p = point(t)
        if (!berth || distance(p, yard) < distance(berth, yard)) berth = p
      }
      if (berth) orders.push({ type: 'move-ship', ship: ferry.id, ...berth })
      continue
    }
    let muster: Point | undefined
    let bestMusterDist = Infinity, bestMusterTile = Infinity
    for (const t of area(o, ferry, 3)) {
      if (!home.has(t)) continue
      const p = point(t), d = distance(p, ferry)
      if (d < bestMusterDist || (d === bestMusterDist && t < bestMusterTile)) {
        bestMusterDist = d; bestMusterTile = t; muster = p
      }
    }
    if (settling) {
      // The pioneers at home are wanted at the ferry: an order to the home frontier would call them away again.
      claims.pioneers = true
      // Pioneers are called to the ferry and cross together, with whatever soldiers stand beside it in wartime.
      const ready = pioneersHome.filter(s => resting(s) && distance(s, ferry) <= 6).sort((a, b) => a.id - b.id)
      if (ready.length >= COLONY_PIONEERS) {
        const escort = peaceful ? [] : troops.filter(s => s.action !== 'walking' && home.has(at(s)) && distance(s, ferry) <= 6).sort((a, b) => a.id - b.id).slice(0, cap - COLONY_PIONEERS)
        orders.push({ type: 'embark-ship', ship: ferry.id, settlers: [...ready.slice(0, COLONY_PIONEERS), ...escort].map(s => s.id) })
        continue
      }
      // A pioneer at work on the home frontier is not waited for: he would be waited for until the game ends.
      const free = pioneersHome.filter(resting).length, coming = pioneersHome.filter(s => s.action === 'walking' || distance(s, ferry) <= 6).length
      const missing = COLONY_PIONEERS - free, shovels = view.goods.shovel ?? 0
      if (muster && coming < COLONY_PIONEERS && (missing <= 0 || shovels >= missing)) {
        // Pioneers already at the ferry need no new order. While the others
        // walk, dispatch only if there is a spare carrier to equip at home.
        const carriers = people.filter(s => s.profession === 'carrier' && !s.cargo && !s.busy && (o.spareCarriers === undefined || !s.aboard) && island.has(at(s))).length
        const quota = Math.ceil(view.population * o.settings.carrierRatio / 100)
        const canTrain = o.spareCarriers === undefined ? carriers > quota : carriers > 0 && o.spareCarriers > 0
        if (free > ready.length || canTrain)
          orders.push({ type: 'specialists', profession: 'pioneer', ...muster, count: COLONY_PIONEERS })
        // With shovels ready and every carrier held by the carrier quota, the party waits on people.
        const lodging = missing > 0 ? residenceForCarriers(o) : null
        if (lodging) orders.push(lodging)
        continue
      }
      // Short of shovels: a working toolsmith is asked for them, one order at a time.
      if (missing > shovels && own.some(b => b.type === 'toolsmith' && b.phase === 'active') && !o.settings.urgentTools.includes('shovel')) orders.push({ type: 'urgent-tool', tool: 'shovel' })
      if (coming >= COLONY_PIONEERS || peaceful) continue
    }
    if (peaceful) continue
    // It sails only when the home island has nothing left to find: no edge of unknown land, no enemy stronghold.
    if (view.buildings.some(b => b.owner !== o.player && rules.get(b.type)?.garrison && home.has(at(b)))) continue
    let hasUnknownEdge = false
    for (const t of home) if (hasMatchingNeighbour(width, height, t, n => !o.explored(n))) { hasUnknownEdge = true; break }
    if (hasUnknownEdge) continue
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

/** Prioritizes building a small temple when racing a Temple Supremacy (`manna-at-least`) mission objective. */
function templeOpeningOrders(o: Observation): Order[] {
  const needsManna = o.view.mission?.objectives.some(
    goal => goal.status === 'open' && goal.id.includes(`manna-p${o.player}`),
  ) ?? false
  if (!needsManna) return []
  const rc = rulesCache(o.rules)
  if (!rc.buildings.has('small-temple')) return []
  const hasTemple = o.view.buildings.some(b => b.owner === o.player && b.type === 'small-temple')
  if (hasTemple) return []
  const templeRule = rc.buildings.get('small-temple')!
  const canAfford = Object.entries(templeRule.cost ?? {}).every(([g, n]) => (o.view.goods[g] ?? 0) >= n)
  if (!canAfford) return []
  const keep = homeKeep(o)
  if (!keep) return []
  for (let r = 3; r <= 12; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue
        const x = keep.x + dx
        const y = keep.y + dy
        if (x < 1 || y < 1 || x >= o.width - 1 || y >= o.height - 1) continue
        if (!o.placement('small-temple', x, y)) {
          return [{ type: 'build', building: 'small-temple', x, y }]
        }
      }
    }
  }
  return []
}

export function createFullAI(player: number, options: { difficulty?: AIDifficulty, personality?: AIPersonality, military?: boolean, naval?: boolean, attackThreshold?: number } = {}): EconomicAI & { difficulty: DifficultyProfile } {
  const baseProfile = DIFFICULTY_PROFILES[options.difficulty ?? 'normal']
  const personality: AIPersonality = options.personality ?? 'balanced'
  const charSpec = personality in AI_CHARACTERS ? AI_CHARACTERS[personality as AICharacterId] : null
  const personalityAttack = charSpec
    ? Math.max(2, baseProfile.attackThreshold + charSpec.attackRatioOffset)
    : personality === 'rusher'
      ? Math.max(2, baseProfile.attackThreshold - 2)
      : personality === 'boomer'
        ? baseProfile.attackThreshold + 3
        : baseProfile.attackThreshold
  const personalitySiege = personality === 'boomer' ? baseProfile.maxSiege + 1 : baseProfile.maxSiege
  const personalityInterval = personality === 'rusher' ? Math.max(40, Math.round(baseProfile.interval * 0.85)) : baseProfile.interval
  const scoutCadence = personality === 'rusher' ? Math.round(SCOUT_EVERY * 0.6) : personality === 'boomer' ? Math.round(SCOUT_EVERY * 1.25) : SCOUT_EVERY
  const profile: DifficultyProfile = {
    ...baseProfile,
    personality,
    interval: personalityInterval,
    attackThreshold: options.attackThreshold ?? personalityAttack,
    maxSiege: personalitySiege,
    useReligion: personality === 'mystic' ? true : baseProfile.useReligion,
    ...(options.naval !== undefined ? { useNaval: options.naval } : {}),
  }
  const base = economicAI(player, {
    interval: profile.interval,
    military: (options.military ?? true) ? { attackAt: profile.attackThreshold, scoutEvery: scoutCadence, scoutParty: personality === 'rusher' ? 4 : 3, march: true, siege: profile.useSiege, religion: profile.useReligion } : undefined,
  })
  return {
    player,
    interval: profile.interval,
    difficulty: profile,
    results: base.results,
    get diagnosis() { return base.diagnosis },
    decide(o) {
      const econ = base.decide(o)
      const templeOpen = templeOpeningOrders(o)
      if (goldOpening(o) || landOpening(o)) return [...templeOpen, ...econ]
      const war = decideWarfareAndReligion(o, profile)
      const traitOrders = charSpec ? decideTraitOrders(o, charSpec.id) : []
      const frontier = (order: Order): boolean => order.type === 'specialists' && order.profession === 'pioneer'
      const claims: ColonyClaims = { pioneers: false }
      const patient = econ.find(order => order.type === 'seek-healing')?.soldier
      if (typeof patient === 'number') claims.patient = patient
      const naval = decideNavalAndColony(o, profile, econ.some(frontier), claims)
      // While a colony party musters, the home frontier waits: the two orders sent the same pioneers back and
      // forth between the border and the ferry, and no party ever stood ready.
      // Return to the usual quota once the colony has its worker or pioneer.
      const usual = o.rules.population.carrierRatio, quota = Math.min(usual, claims.quota ?? usual)
      if (o.settings.carrierRatio !== quota) naval.push({ type: 'settings', settings: { carrierRatio: quota } })
      return [...templeOpen, ...(claims.pioneers ? econ.filter(order => !frontier(order)) : econ), ...war, ...traitOrders, ...naval]
    },
  }
}
