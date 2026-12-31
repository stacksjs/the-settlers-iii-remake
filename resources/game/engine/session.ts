import type { Context } from './context'
import type { Point } from './geometry'
import type { Goods, RulesProfile } from './rules'
import type { Building, Command, CommandResult, DiplomaticStatus, Donkey, GameEvent, MapState, Player, PlayerSettings, Settler, Ship, SiegeEngine, Stack, State } from './state'
import { incrementalChecksum } from './digest'
import { available, changed, createContext, doorOf, emit, footprint, markFootprint, nextId, prune, record, ruleOf, terrainAt, tileOf } from './context'
import { distance, indexOf, inside } from './geometry'
import { cancelJob, cancelJobsFor, dropToGround, groundStackAt, moveStackGoodsToGround, assignDeliveries } from './logistics'
import { arm, command as militaryCommand, endTreatment, orderGarrison, orderStance, seekHealing, wage } from './military'
import { landSiegeShots, maxBuildingHealth, orderBuildSiege, orderResupplySiege, orderSiege, tickSiege } from './siege'
import { coastalWaterNear, launchShip, waterPassable, orderBuildShip, orderCancelShip, orderCarrier, orderDisembarkShip, orderEmbarkShip, orderMoveShip, orderRecallCargo, orderSeaRoute, orderSinkShip, tickNaval } from './naval'
import { orderCancelDonkey, orderTradeRoute, tickTrade } from './trade'
import { negotiate, sendTribute, setDiplomacy } from './diplomacy'
import { intervene, interventionCost, orderCast } from './interventions'
import { disguise, orderThief, recruitThieves, sneak } from './thieves'
import { promote, promotionCost, templeLost, worship } from './religion'
import { advanceMission, startMission, validateMission } from './mission'
import type { MissionDefinition } from './mission'
import { grow, work } from './production'
import { seedRandom } from './random'
import { CRAFT_QUEUE_LIMIT, crafted, rulesIdentity, validateRules } from './rules'
import { spawn, tickSettler } from './settlers'
import { orderClaim } from './site-claim'
import { cancelSurvey, dismiss, dispatch, orderGeologist, updateVisibility } from './territory'
import { complete, prioritizeSite, release, staff } from './workforce'
import { constructionCostFor } from './hardcore'
import { createWorldMemory, wordsOf } from './perception'

/** Buildings and settlers a scenario places for one player, instead of the default start. */
/** Scenario soldiers may name their rank; it defaults to the first. */
export interface PlayerScenario { buildings: { type: string, x: number, y: number }[], settlers: { profession: string, x: number, y: number, rank?: number }[] }
export interface ScenarioPile { good: string, x: number, y: number, amount: number, unclaimed?: boolean }
export interface PlayerSetup {
  name: string, civilization: string, controller?: Player['controller'], start: Point, hardcore?: boolean
  /** Placed units that count toward the workforce of a fallback start. */
  arrivals?: PlayerScenario['settlers']
  /** Pre-placed completed buildings in addition to the starting castle. */
  extraBuildings?: { type: string, x: number, y: number }[]
  ships?: (Point & { kind: Ship['kind'] })[]
  settlers?: Record<string, number>, goods?: Goods, settings?: Partial<PlayerSettings>, scenario?: PlayerScenario
}
export interface SessionSetup {
  rules: RulesProfile, map: MapState, seed: number, players: PlayerSetup[], content?: { id: string, digest: string }, startBuilding?: string
  /** Goods lying on the map at the start; each pile belongs to the owner of its tile. */
  piles?: ScenarioPile[]
  /** Declarative mission data, validated before the session starts. */
  mission?: MissionDefinition
  /** Optional resource depletion mode ('normal' default, 'scarce' 0.5x deposits, 'rich' 2x deposits, 'infinite' inexhaustible deposits). */
  depletion?: 'normal' | 'scarce' | 'rich' | 'infinite'
  /** Optional carrier footpath wear tracking (+20% walking speed on worn trails). */
  trails?: boolean
  /** Optional combat fidelity rules (gatehouse doors & pikeman armor). */
  combatRules?: { gatehouseDoors?: boolean, pikemanArmor?: boolean, elevationBonus?: boolean, gemWealth?: boolean, factionSiegeEffects?: boolean }
  /** Optional compound spell cost escalation percentage per cast (0, 10, 25, or 50). */
  spellCostIncrease?: number
  /** Optional simulation tick until which hostile combat and siege attacks are blocked. */
  peacetimeUntil?: number
}

/** Engineering start conditions; original start resources remain unverified (S3-074). */
export const DEFAULT_START = {
  settlers: { carrier: 30, digger: 4, builder: 4 } as Record<string, number>,
  goods: { plank: 30, stone: 26, log: 8, fish: 8, bread: 8, meat: 8, axe: 3, saw: 2, pickaxe: 4, shovel: 2, hammer: 4, scythe: 2, fishingrod: 2 } as Goods,
}

const defaultSettings = (rules: RulesProfile): PlayerSettings => ({
  carrierRatio: rules.population.carrierRatio, builderLimit: rules.population.builderLimit, diggerLimit: rules.population.diggerLimit,
  transportPriority: [...rules.goods], toolWeights: Object.fromEntries(rules.tools.map(t => [t, 1])), urgentTools: [], stored: [],
})

export function createState(setup: SessionSetup): State {
  const rules = validateRules(setup.rules), size = setup.map.width * setup.map.height
  if (!setup.players.length || setup.players.length > 20) throw new RangeError('A session needs between 1 and 20 players')
  const map: MapState = { ...setup.map, terrain: setup.map.terrain.slice(), elevation: setup.map.elevation.slice(), resource: setup.map.resource.slice(), resourceAmount: setup.map.resourceAmount.slice(), object: setup.map.object.slice(), objectAmount: setup.map.objectAmount.slice(), objectSince: setup.map.objectSince.slice(), owner: setup.map.owner.slice() }
  for (const [name, array] of Object.entries(map)) if (ArrayBuffer.isView(array) && (array as unknown as ArrayLike<number>).length !== size) throw new RangeError(`Map layer ${name} has the wrong size`)
  return {
    schema: 1, tick: 0, random: seedRandom(setup.seed), nextId: 1, map,
    players: setup.players.map((p, i) => ({ id: i + 1, name: p.name, civilization: p.civilization, controller: p.controller ?? 'human', ...(p.hardcore ? { hardcore: true } : {}), settings: structuredClone({ ...defaultSettings(rules), ...p.settings }), explored: new Uint8Array(size), visible: new Uint8Array(size), ...(rules.worldMemory ? { memory: createWorldMemory(size) } : {}), signs: [], craftCursor: 0 })),
    settlers: new Map(), buildings: new Map(), stacks: new Map(), jobs: new Map(), claims: new Map(), growth: [], ledger: {}, events: [], results: [], cooldowns: new Map(), pending: [], navigation: 0,
    mission: setup.mission ? startMission(validateMission(setup.mission, { players: setup.players.length, width: map.width, height: map.height, goods: rules.goods, buildings: rules.buildings.map(b => b.id) }), setup.players.length) : null,
    ...(setup.depletion && setup.depletion !== 'normal' ? { depletion: setup.depletion } : {}),
    ...(setup.trails ? { trails: new Uint8Array(size) } : {}),
    ...(setup.combatRules ? { combatRules: { ...setup.combatRules } } : {}),
    ...(setup.spellCostIncrease !== undefined ? { spellCostIncrease: setup.spellCostIncrease } : {}),
    ...(setup.peacetimeUntil !== undefined && setup.peacetimeUntil > 0 ? { peacetimeUntil: Math.floor(setup.peacetimeUntil) } : {}),
  }
}

/** Places the opening settlement for each player as completed scenario state. Returns what could not be placed. */
export function populate(ctx: Context, setup: SessionSetup): Record<string, number> {
  const skipped: Record<string, number> = {}, note = (key: string, count = 1): void => { skipped[key] = (skipped[key] ?? 0) + count }
  const map = ctx.state.map
  const standing = (owner: number, type: string, x: number, y: number): boolean => {
    const rule = ctx.building.get(type)
    if (!rule) throw new RangeError(`Unknown start building ${type}`)
    const tiles = [...footprint(rule, { x, y }), ...[...rule.protected, rule.door].map(([dx, dy]) => ({ x: x + dx, y: y + dy }))]
    // Scenario starts clear their site; this is setup, not construction work.
    if (tiles.some(q => !inside(map, q.x, q.y) || ctx.index.buildingAt[tileOf(ctx, q)] || !terrainAt(ctx, tileOf(ctx, q)).walkable)) return false
    if (footprint(rule, { x, y }).some(q => ctx.index.protectedAt[tileOf(ctx, q)])) return false
    for (const q of tiles) { const t = tileOf(ctx, q); map.object[t] = 0; map.objectAmount[t] = 0; changed(ctx, t) }
    const b = createBuilding(ctx, owner, type, x, y)
    for (const q of footprint(rule, b)) { map.elevation[tileOf(ctx, q)] = b.target; changed(ctx, tileOf(ctx, q)) }
    b.levelRemaining = 0; b.workRemaining = 0; b.used = { ...rule.cost }
    complete(ctx, b)
    return true
  }
  setup.players.forEach((p, i) => {
    const owner = i + 1
    if (p.scenario) {
      for (const b of p.scenario.buildings) if (!standing(owner, b.type, b.x, b.y)) note(`building ${b.type} does not fit`)
      return
    }
    const start = setup.startBuilding ?? 'castle'
    if (!standing(owner, start, p.start.x, p.start.y)) throw new RangeError(`Player ${owner} start does not fit on open land`)
    for (const b of p.extraBuildings ?? []) if (!standing(owner, b.type, b.x, b.y)) note(`building ${b.type} does not fit`)
  })
  setup.players.forEach((p, i) => {
    const owner = i + 1
    const remaining = { ...(p.settlers ?? DEFAULT_START.settlers) }
    for (const s of p.scenario?.settlers ?? p.arrivals ?? []) {
      const near = indexOf(map, Math.min(map.width - 1, Math.max(0, s.x)), Math.min(map.height - 1, Math.max(0, s.y)))
      const settler = spawn(ctx, owner, s.profession, near, 'scenario')
      if (!settler) { note(`settler ${s.profession} has no room`); continue }
      equipArrival(ctx, settler, s.profession, s.rank)
      if (remaining[s.profession]) remaining[s.profession]!--
    }
    if (p.scenario) return
    const castle = [...ctx.state.buildings.values()].find(b => b.owner === owner)!
    const door = doorOf(ctx, castle)
    for (const [profession, n] of Object.entries(remaining)) {
      for (let k = 0; k < n; k++) {
        const s = spawn(ctx, owner, profession, door, 'scenario')
        if (s) equipArrival(ctx, s, profession)
        else note(`player ${owner} settler ${profession}`)
      }
    }
    for (const [good, n] of Object.entries(p.goods ?? DEFAULT_START.goods)) {
      const left = dropToGround(ctx, owner, door, good, n)
      if (left) note(`player ${owner} good ${good}`, left)
      record(ctx, owner, 'created', good, n - left)
    }
  })
  const health = ctx.rules.buildings.find(b => b.shipyard)?.shipyard?.health
  setup.players.forEach((player, i) => {
    for (const ship of player.ships ?? []) {
      if (!health || !Number.isInteger(ship.x) || !Number.isInteger(ship.y) || !inside(map, ship.x, ship.y) || !waterPassable(ctx, tileOf(ctx, ship))) {
        note(`${ship.kind} outside navigable water`)
        continue
      }
      launchShip(ctx, i + 1, ship.kind, tileOf(ctx, ship), health)
    }
  })
  for (const pile of setup.piles ?? []) {
    if (!inside(map, pile.x, pile.y) || !Number.isInteger(pile.amount) || pile.amount < 1) { note('pile outside the map'); continue }
    const t = indexOf(map, pile.x, pile.y), owner = map.owner[t]!
    if (!owner && (!pile.unclaimed || ctx.rules.groundPileMerging !== 'same-owner')) { note('pile on unowned land'); continue }
    const left = dropToGround(ctx, owner, t, pile.good, pile.amount)
    if (left) note(`${pile.good} without space on the ground`, left)
    if (left < pile.amount) record(ctx, owner, 'created', pile.good, pile.amount - left)
  }
  updateVisibility(ctx)
  return skipped
}

/** Scenario arrivals bring their profession's tool; soldiers arrive armed at the first rank. */
function equipArrival(ctx: Context, s: Settler, profession: string, rank = 1): void {
  const rule = ctx.profession.get(profession)
  if (rule?.soldier && ctx.rules.military) arm(ctx, s, profession, Math.max(1, Math.min(ctx.rules.military.ranks, Math.floor(rank) || 1)))
  else s.tool = rule?.tool ?? null
  // A thief placed by a scenario is the same unit a recruited one is.
  if (ctx.rules.thieves?.profession === profession) disguise(ctx, s)
}

function createBuilding(ctx: Context, owner: number, type: string, x: number, y: number): Building {
  const rule = ctx.building.get(type)!, map = ctx.state.map, fp = rule.footprint, mapW = map.width, elev = map.elevation
  let elevSum = 0
  for (let i = 0; i < fp.length; i++) {
    const off = fp[i]!
    elevSum += elev[(y + off[1]) * mapW + (x + off[0])]!
  }
  const target = Math.round(elevSum / fp.length)
  let levelRemaining = 0
  for (let i = 0; i < fp.length; i++) {
    const off = fp[i]!
    levelRemaining += Math.abs(elev[(y + off[1]) * mapW + (x + off[0])]! - target)
  }
  let maxOrder = 0
  for (const existing of ctx.state.buildings.values()) if (existing.order > maxOrder) maxOrder = existing.order
  let workRemaining = 0
  const cost = constructionCostFor(ctx, owner, rule.cost)
  for (const g in cost) workRemaining += cost[g]!
  const b: Building = {
    id: nextId(ctx), owner, type, x, y, phase: levelRemaining ? 'leveling' : 'building', suspended: false, order: maxOrder + 1, target, levelRemaining,
    used: {}, workRemaining, worker: 0, workers: [], workArea: { x, y },
    cycle: 0, cycleGoods: {}, meals: 0, shortage: null, residents: 0, nextResident: ctx.state.tick,
  }
  ctx.state.buildings.set(b.id, b)
  markFootprint(ctx, b, b.id)
  ctx.state.navigation++
  if (b.workRemaining === 0 && b.phase === 'building') complete(ctx, b)
  return b
}

interface PlacementRuleMeta {
  minDx: number, maxDx: number, minDy: number, maxDy: number
  fpMinDx: number, fpMaxDx: number, fpMinDy: number, fpMaxDy: number
  allMinDx: number, allMaxDx: number, allMinDy: number, allMaxDy: number
  fpDx: Int8Array, fpDy: Int8Array
  protDx: Int8Array, protDy: Int8Array
  pileDx: Int8Array, pileDy: Int8Array
  builderDx: Int8Array, builderDy: Int8Array
  borderDx: Int8Array | null, borderDy: Int8Array | null
  groundMask: Uint8Array | null
  fpBuildableMask: Uint8Array
  protWalkableMask: Uint8Array
  fpGroundMask: Uint8Array | null
  groundError: string
  /** Cached map-width-specific linear offsets for zero-multiply footprint/protected/door checks. */
  cachedWidth: number
  doorOff: number
  fpOff: Int32Array
  protOff: Int32Array
  pileOff: Int32Array
  builderOff: Int32Array
  borderOff: Int32Array | null
}
const placementMetaCache = new WeakMap<RulesProfile, Record<string, PlacementRuleMeta>>()
let lastMetaRules: RulesProfile | null = null
let lastMetaTable: Record<string, PlacementRuleMeta> | null = null
let lastMetaType = ''
let lastMetaEntry: PlacementRuleMeta | undefined
function placementMetaFor(ctx: Context, type: string): PlacementRuleMeta | undefined {
  if (ctx.rules === lastMetaRules && lastMetaTable !== null) {
    if (lastMetaType === type) return lastMetaEntry
    lastMetaType = type
    lastMetaEntry = lastMetaTable[type]
    return lastMetaEntry
  }
  let table: Record<string, PlacementRuleMeta> | undefined = placementMetaCache.get(ctx.rules)
  if (!table) {
    table = Object.create(null) as Record<string, PlacementRuleMeta>
    const terrains = ctx.terrain
    for (let bi = 0; bi < ctx.rules.buildings.length; bi++) {
      const r = ctx.rules.buildings[bi]!
      const fp = r.footprint, prot = r.protected, door = r.door
      let minDx = door[0], maxDx = door[0], minDy = door[1], maxDy = door[1]
      let fpMinDx = 127, fpMaxDx = -128, fpMinDy = 127, fpMaxDy = -128
      const fpDx = new Int8Array(fp.length), fpDy = new Int8Array(fp.length)
      for (let i = 0; i < fp.length; i++) {
        const dx = fp[i]![0], dy = fp[i]![1]
        fpDx[i] = dx; fpDy[i] = dy
        if (dx < minDx) minDx = dx
        if (dx > maxDx) maxDx = dx
        if (dy < minDy) minDy = dy
        if (dy > maxDy) maxDy = dy
        if (dx < fpMinDx) fpMinDx = dx
        if (dx > fpMaxDx) fpMaxDx = dx
        if (dy < fpMinDy) fpMinDy = dy
        if (dy > fpMaxDy) fpMaxDy = dy
      }
      const protDx = new Int8Array(prot.length), protDy = new Int8Array(prot.length)
      for (let i = 0; i < prot.length; i++) {
        const dx = prot[i]![0], dy = prot[i]![1]
        protDx[i] = dx; protDy[i] = dy
        if (dx < minDx) minDx = dx
        if (dx > maxDx) maxDx = dx
        if (dy < minDy) minDy = dy
        if (dy > maxDy) maxDy = dy
      }
      let allMinDx = minDx, allMaxDx = maxDx, allMinDy = minDy, allMaxDy = maxDy
      const pileDx = new Int8Array(r.piles.length), pileDy = new Int8Array(r.piles.length)
      for (let i = 0; i < r.piles.length; i++) {
        const dx = r.piles[i]!.at[0], dy = r.piles[i]!.at[1]
        pileDx[i] = dx; pileDy[i] = dy
        if (dx < allMinDx) allMinDx = dx
        if (dx > allMaxDx) allMaxDx = dx
        if (dy < allMinDy) allMinDy = dy
        if (dy > allMaxDy) allMaxDy = dy
      }
      const builderDx = new Int8Array(r.builders.length), builderDy = new Int8Array(r.builders.length)
      for (let i = 0; i < r.builders.length; i++) {
        const dx = r.builders[i]![0], dy = r.builders[i]![1]
        builderDx[i] = dx; builderDy[i] = dy
        if (dx < allMinDx) allMinDx = dx
        if (dx > allMaxDx) allMaxDx = dx
        if (dy < allMinDy) allMinDy = dy
        if (dy > allMaxDy) allMaxDy = dy
      }
      let borderDx: Int8Array | null = null, borderDy: Int8Array | null = null
      if (r.footprintGround && r.groundBorder) {
        borderDx = new Int8Array(r.groundBorder.length)
        borderDy = new Int8Array(r.groundBorder.length)
        for (let i = 0; i < r.groundBorder.length; i++) {
          const dx = r.groundBorder[i]![0], dy = r.groundBorder[i]![1]
          borderDx[i] = dx; borderDy[i] = dy
          if (dx < allMinDx) allMinDx = dx
          if (dx > allMaxDx) allMaxDx = dx
          if (dy < allMinDy) allMinDy = dy
          if (dy > allMaxDy) allMaxDy = dy
        }
      }
      let groundMask: Uint8Array | null = null
      if (r.ground) {
        groundMask = new Uint8Array(terrains.length)
        for (let i = 0; i < terrains.length; i++) if (r.ground.includes(terrains[i]!.id)) groundMask[i] = 1
      }
      let fpGroundMask: Uint8Array | null = null
      if (r.footprintGround) {
        fpGroundMask = new Uint8Array(terrains.length)
        for (let i = 0; i < terrains.length; i++) if (r.footprintGround.includes(terrains[i]!.id)) fpGroundMask[i] = 1
      }
      const fpBuildableMask = new Uint8Array(terrains.length)
      const protWalkableMask = new Uint8Array(terrains.length)
      for (let i = 0; i < terrains.length; i++) {
        const t = terrains[i]!
        fpBuildableMask[i] = fpGroundMask ? fpGroundMask[i]! : (t.buildable || (groundMask ? groundMask[i]! === 1 : false) ? 1 : 0)
        protWalkableMask[i] = t.walkable && (!fpGroundMask || fpGroundMask[i] === 1) ? 1 : 0
      }
      table[r.id] = {
        minDx, maxDx, minDy, maxDy, fpMinDx, fpMaxDx, fpMinDy, fpMaxDy,
        allMinDx, allMaxDx, allMinDy, allMaxDy,
        fpDx, fpDy, protDx, protDy, pileDx, pileDy, builderDx, builderDy, borderDx, borderDy,
        groundMask, fpBuildableMask, protWalkableMask, fpGroundMask,
        groundError: r.ground ? `This building needs ${r.ground.join(' or ')} ground.` : '',
        cachedWidth: -1,
        doorOff: 0,
        fpOff: new Int32Array(fp.length),
        protOff: new Int32Array(prot.length),
        pileOff: new Int32Array(pileDx.length),
        builderOff: new Int32Array(builderDx.length),
        borderOff: borderDx ? new Int32Array(borderDx.length) : null,
      }
    }
    placementMetaCache.set(ctx.rules, table)
  }
  lastMetaRules = ctx.rules
  lastMetaTable = table
  lastMetaType = type
  lastMetaEntry = table[type]
  return lastMetaEntry
}

/** Why a player cannot place a building here, or null when the placement is valid. */
export function placementError(ctx: Context, owner: number, type: string, x: number, y: number): string | null {
  const rule = ctx.buildingRecord[type], map = ctx.state.map
  if (!rule) return 'Unknown building.'
  const civ = ctx.state.players[owner - 1]?.civilization ?? 'roman'
  if (rule.civilizations && !rule.civilizations.includes(civ)) return 'Your civilization cannot construct this building.'
  const { width, height, owner: ownerLayer, elevation: elevLayer, terrain: terrainLayer, object: objectLayer } = map
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= width || y >= height) return 'Choose a tile on the map.'
  const meta = placementMetaFor(ctx, type)!
  if (x + meta.minDx < 0 || x + meta.maxDx >= width || y + meta.minDy < 0 || y + meta.maxDy >= height) return 'The building does not fit here.'
  const { fpDx, fpDy, protDx, protDy, fpOff, protOff, pileDx, pileDy, pileOff, builderDx, builderDy, builderOff, borderDx, borderDy, borderOff } = meta
  const fpLen = fpDx.length, protLen = protDx.length
  if (meta.cachedWidth !== width) {
    meta.cachedWidth = width
    meta.doorOff = rule.door[1] * width + rule.door[0]
    for (let i = 0; i < fpLen; i++) fpOff[i] = fpDy[i]! * width + fpDx[i]!
    for (let i = 0; i < protLen; i++) protOff[i] = protDy[i]! * width + protDx[i]!
    for (let i = 0; i < pileDx.length; i++) pileOff[i] = pileDy[i]! * width + pileDx[i]!
    for (let i = 0; i < builderDx.length; i++) builderOff[i] = builderDy[i]! * width + builderDx[i]!
    if (borderDx && borderDy && borderOff) {
      for (let i = 0; i < borderDx.length; i++) borderOff[i] = borderDy[i]! * width + borderDx[i]!
    }
  }
  const baseTile = y * width + x
  const doorTile = baseTile + meta.doorOff
  if (ownerLayer[doorTile] !== owner) return 'Build inside your territory.'
  if (fpLen > 0 && ownerLayer[baseTile + fpOff[0]!] !== owner) return 'Build inside your territory.'
  for (let i = 1; i < fpLen; i++) {
    if (ownerLayer[baseTile + fpOff[i]!] !== owner) return 'Build inside your territory.'
  }
  for (let i = 0; i < protLen; i++) {
    if (ownerLayer[baseTile + protOff[i]!] !== owner) return 'Build inside your territory.'
  }
  const objBlocks = ctx.objectBlocks
  const buildingAt = ctx.index.buildingAt, protectedAt = ctx.index.protectedAt, settlerAt = ctx.index.settlerAt, groundStackIdx = ctx.index.groundStackAt
  // Mines stand with their origin on the mountain; the rest of the site may reach onto open land.
  if (meta.groundMask && meta.groundMask[terrainLayer[baseTile]!] === 0) return meta.groundError
  if (rule.coastal && coastalWaterNear(ctx, { x, y }, rule.coast ?? 12) === null) return 'This building must be placed on the coast.'
  const fpBuildableMask = meta.fpBuildableMask
  let minElev = 255, maxElev = 0
  for (let i = 0; i < fpLen; i++) {
    const t = baseTile + fpOff[i]!
    if (buildingAt[t] || protectedAt[t]) return 'Another building is in the way.'
    if (fpBuildableMask[terrainLayer[t]!] === 0) return 'Choose clear, buildable ground.'
    if (objectLayer[t]) return 'Trees, stones or crops are in the way.'
    if (settlerAt[t]) return 'Settlers are standing on this site.'
    if (groundStackIdx[t] !== 0 && groundStackAt(ctx, t)) return 'Goods are lying on this site.'
    const el = elevLayer[t]!
    if (el < minElev) minElev = el
    if (el > maxElev) maxElev = el
  }
  const protWalkableMask = meta.protWalkableMask
  for (let i = 0; i < protLen; i++) {
    const t = baseTile + protOff[i]!
    if (buildingAt[t]) return 'Another building is too close.'
    if (protWalkableMask[terrainLayer[t]!] === 0) return 'The building needs open ground around it.'
  }
  if (buildingAt[doorTile]) return 'Another building is too close.'
  if (protWalkableMask[terrainLayer[doorTile]!] === 0) return 'The building needs open ground around it.'
  const allInside = x + meta.allMinDx >= 0 && x + meta.allMaxDx < width && y + meta.allMinDy >= 0 && y + meta.allMaxDy < height
  if (borderDx && meta.fpGroundMask) {
    const mask = meta.fpGroundMask
    if (allInside && borderOff) {
      for (let i = 0; i < borderOff.length; i++) {
        if (mask[terrainLayer[baseTile + borderOff[i]!]!] === 0) return 'The building needs suitable ground around its border.'
      }
    }
    else {
      const bDy = borderDy!
      for (let i = 0; i < borderDx.length; i++) {
        const px = x + borderDx[i]!, py = y + bDy[i]!
        if (px >= 0 && py >= 0 && px < width && py < height && mask[terrainLayer[py * width + px]!] === 0) return 'The building needs suitable ground around its border.'
      }
    }
  }
  if (objBlocks[objectLayer[doorTile]!] !== 0) return 'The entrance is blocked.'
  // Carriers and builders must be able to stand at every pile and work spot.
  if (allInside) {
    for (let i = 0; i < pileOff.length; i++) {
      if (objBlocks[objectLayer[baseTile + pileOff[i]!]!] !== 0) return 'Trees or stones block the building\'s piles.'
    }
    for (let i = 0; i < builderOff.length; i++) {
      if (objBlocks[objectLayer[baseTile + builderOff[i]!]!] !== 0) return 'Trees or stones block the building\'s piles.'
    }
  }
  else {
    for (let i = 0; i < pileDx.length; i++) {
      const px = x + pileDx[i]!, py = y + pileDy[i]!
      if (px >= 0 && py >= 0 && px < width && py < height && objBlocks[objectLayer[py * width + px]!] !== 0) return 'Trees or stones block the building\'s piles.'
    }
    for (let i = 0; i < builderDx.length; i++) {
      const px = x + builderDx[i]!, py = y + builderDy[i]!
      if (px >= 0 && py >= 0 && px < width && py < height && objBlocks[objectLayer[py * width + px]!] !== 0) return 'Trees or stones block the building\'s piles.'
    }
  }
  if (maxElev - minElev > ctx.rules.movement.maxClimb * 4) return 'The ground is too steep.'
  const unheld = ctx.index.unheldSettlers
  if (ctx.rules.constructionOccupancy === 'current-and-next' && (!unheld || unheld.size > 0)) {
    // Walkers vacate the resting index before a step. Cache their current and
    // committed-destination tiles in a per-tick flat stamp array so AI placement
    // sweeps stay O(fpLen) instead of O(unheld × fpLen) per candidate tile.
    const stamps = unheldOccupancyStamps(ctx)
    const stampArr = stamps.stamps, stampEpoch = stamps.epoch
    if (stamps.hasAny) {
      for (let i = 0; i < fpLen; i++) {
        if (stampArr[baseTile + fpOff[i]!] === stampEpoch) return 'Settlers are crossing this site.'
      }
    }
  }
  return null
}

interface UnheldStampCache {
  tick: number
  navigation: number
  nextId: number
  settlersSize: number
  unheldSize: number
  epoch: number
  hasAny: boolean
  stamps: Uint32Array
}
const unheldStampCache = new WeakMap<State, UnheldStampCache>()

function unheldOccupancyStamps(ctx: Context): UnheldStampCache {
  const { state, index } = ctx, map = state.map, size = map.width * map.height
  const unheld = index.unheldSettlers
  const unheldSize = unheld ? unheld.size : -1
  let entry = unheldStampCache.get(state)
  if (entry
    && entry.tick === state.tick
    && entry.navigation === state.navigation
    && entry.nextId === state.nextId
    && entry.settlersSize === state.settlers.size
    && entry.unheldSize === unheldSize
    && entry.stamps.length >= size) {
    return entry
  }
  const stamps = entry && entry.stamps.length >= size ? entry.stamps : new Uint32Array(size)
  let epoch = entry ? entry.epoch + 1 : 1
  if (epoch === 0xFFFFFFFF) { stamps.fill(0); epoch = 1 }
  let hasAny = false
  const width = map.width, settlersMap = state.settlers
  const candidates = unheld ?? settlersMap.values()
  for (const s of candidates) {
    if (s.holding) { unheld?.delete(s); continue }
    if (unheld && !settlersMap.has(s.id)) { unheld.delete(s); continue }
    if (s.inside) continue
    hasAny = true
    stamps[s.y * width + s.x] = epoch
    if (s.next >= 0 && s.next < size) stamps[s.next] = epoch
  }
  const finalUnheldSize = unheld ? unheld.size : -1
  if (!entry) {
    entry = { tick: state.tick, navigation: state.navigation, nextId: state.nextId, settlersSize: settlersMap.size, unheldSize: finalUnheldSize, epoch, hasAny, stamps }
    unheldStampCache.set(state, entry)
  }
  else {
    entry.tick = state.tick
    entry.navigation = state.navigation
    entry.nextId = state.nextId
    entry.settlersSize = settlersMap.size
    entry.unheldSize = finalUnheldSize
    entry.epoch = epoch
    entry.hasAny = hasAny
    entry.stamps = stamps
  }
  return entry
}

function settings(player: Player, value: Record<string, unknown>, rules: RulesProfile): string | null {
  const next = structuredClone(player.settings)
  const percent = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 100
  const count = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 1000
  if ('carrierRatio' in value) { if (!percent(value.carrierRatio)) return 'Carrier ratio must be 0 to 100.'; next.carrierRatio = value.carrierRatio }
  if ('builderLimit' in value) { if (!count(value.builderLimit)) return 'Invalid builder limit.'; next.builderLimit = value.builderLimit }
  if ('diggerLimit' in value) { if (!count(value.diggerLimit)) return 'Invalid digger limit.'; next.diggerLimit = value.diggerLimit }
  if ('transportPriority' in value) {
    const list = value.transportPriority
    if (!Array.isArray(list) || list.length !== rules.goods.length || new Set(list).size !== list.length || !list.every(g => rules.goods.includes(g))) return 'Transport priority must list every good once.'
    next.transportPriority = list as string[]
  }
  if ('stored' in value) {
    const list = value.stored
    if (!Array.isArray(list) || new Set(list).size !== list.length || !list.every(g => rules.goods.includes(g))) return 'Stored goods must be known goods.'
    next.stored = list as string[]
  }
  if ('toolWeights' in value) {
    const weights = value.toolWeights
    if (!weights || typeof weights !== 'object' || !Object.entries(weights).every(([t, w]) => crafted(rules).includes(t) && Number.isInteger(w) && (w as number) >= 0 && (w as number) <= 10)) return 'Tool weights must be 0 to 10.'
    next.toolWeights = { ...next.toolWeights, ...(weights as Record<string, number>) }
  }
  if ('distribution' in value) {
    // Only building types that take a good as an input can receive a share of it.
    const d = value.distribution
    if (!d || typeof d !== 'object' || !Object.entries(d).every(([good, types]) => rules.goods.includes(good) && !!types && typeof types === 'object' && Object.entries(types).every(([type, w]) => !!rules.buildings.find(b => b.id === type)?.inputs[good] && Number.isInteger(w) && (w as number) >= 0 && (w as number) <= 10))) return 'Distribution shares must be 0 to 10 for buildings that use the good.'
    const merged = structuredClone(next.distribution ?? {})
    for (const [good, types] of Object.entries(d as Record<string, Record<string, number>>)) merged[good] = { ...merged[good], ...types }
    next.distribution = merged
  }
  if ('recruitAutomatic' in value || 'rank' in value) {
    if (!rules.military) return 'These rules have no soldiers.'
    if ('recruitAutomatic' in value) { if (typeof value.recruitAutomatic !== 'boolean') return 'Automatic recruitment is on or off.'; next.recruit = { ...next.recruit, automatic: value.recruitAutomatic, queue: next.recruit?.queue ?? {} } }
    if ('rank' in value && rules.religion) return 'Promote soldiers with manna instead.'
    if ('rank' in value) { if (!Number.isInteger(value.rank) || (value.rank as number) < 1 || (value.rank as number) > rules.military.ranks) return `Rank must be 1 to ${rules.military.ranks}.`; next.rank = value.rank as number }
  }
  if (rules.deliveryShares && value.distribution) {
    for (const good of Object.keys(value.distribution)) {
      const counts = player.delivered?.[good]
      if (!counts || !Object.entries(next.distribution![good]!).some(([type, weight]) => weight !== (player.settings.distribution?.[good]?.[type] ?? 1))) continue
      // Keep non-consumer totals such as cargo shipments to harbors.
      for (const rule of rules.buildings) if (rule.inputs[good]) delete counts[rule.id]
    }
  }
  player.settings = next
  return null
}

function demolish(ctx: Context, b: Building): void {
  const rule = ruleOf(ctx, b), door = doorOf(ctx, b), [num, den] = ctx.rules.demolition.refundFraction
  cancelJobsFor(ctx, b, 'building demolished')
  for (const s of ctx.state.settlers.values()) if (s.workplace === b.id || s.inside === b.id) release(ctx, s, 'building demolished')
  if (ctx.rules.garrisonOrders && rule.garrison) {
    for (const s of ctx.state.settlers.values()) {
      if (s.soldier?.garrison !== b.id) continue
      s.soldier.garrison = 0
      if (s.program?.kind === 'garrison') { s.program = null; s.path = [] }
    }
  }
  if (ctx.rules.healerOrders && rule.heal) {
    for (const s of ctx.state.settlers.values()) if (s.soldier?.treatment === b.id) endTreatment(s)
  }
  if (ctx.state.siege?.length) {
    for (const e of ctx.state.siege) if (e.attack === b.id) { e.attack = 0; e.path = [] }
  }
  // Stored, doorstep and delivered-but-unused goods stay physical: they move onto nearby ground.
  moveStackGoodsToGround(ctx, b, null)
  // Manual candidate: half of the construction materials become available again.
  const basis = b.phase === 'active' ? rule.cost : b.used
  for (const [good, n] of Object.entries(basis)) {
    const refund = Math.floor(n * num / den)
    if (refund <= 0) continue
    const left = dropToGround(ctx, b.owner, door, good, refund)
    record(ctx, b.owner, 'recovered', good, refund - left)
  }
  templeLost(ctx, b)
  markFootprint(ctx, b, 0)
  ctx.state.buildings.delete(b.id)
  ctx.state.navigation++
  emit(ctx, { player: b.owner, type: 'demolished', text: `${rule.name} demolished`, tile: door })
}

const integer = (value: unknown, min: number, max: number): value is number => Number.isInteger(value) && (value as number) >= min && (value as number) <= max

/** Executes one validated command. Every outcome is recorded so the issuing player sees accepted and rejected orders. */
function execute(ctx: Context, command: Command): CommandResult {
  const { state, rules } = ctx
  const result = (ok: boolean, reason?: string): CommandResult => ({ tick: state.tick, player: command.player, seq: command.seq, type: command.type, ok, ...(reason ? { reason } : {}) })
  const player = integer(command.player, 1, state.players.length) ? state.players[command.player - 1] : undefined
  if (!player || player.controller === 'observer') return result(false, 'Unknown or observing player.')
  const owned = (): Building | string => {
    const b = state.buildings.get(command.building as number)
    return b && b.owner === player.id ? b : 'That building is not yours.'
  }
  switch (command.type) {
    case 'build': {
      if (typeof command.building !== 'string' || !integer(command.x, 0, state.map.width - 1) || !integer(command.y, 0, state.map.height - 1)) return result(false, 'Malformed build order.')
      const error = placementError(ctx, player.id, command.building, command.x, command.y)
      if (error) return result(false, error)
      const b = createBuilding(ctx, player.id, command.building, command.x, command.y)
      if (rules.pioneerSites) for (const s of state.settlers.values()) {
        if (s.owner === player.id && s.plot?.building === b.type && s.plot.x === b.x && s.plot.y === b.y)
          orderClaim(ctx, player.id, { type: 'cancel-claim', settler: s.id })
      }
      emit(ctx, { player: player.id, type: 'site', text: `${ruleOf(ctx, b).name} site placed`, entity: b.id, tile: doorOf(ctx, b) })
      return result(true)
    }
    case 'demolish': { const b = owned(); if (typeof b === 'string') return result(false, b); demolish(ctx, b); return result(true) }
    case 'repair': {
      const b = owned(); if (typeof b === 'string') return result(false, b)
      if (b.phase !== 'active') return result(false, 'Only completed buildings can be repaired.')
      const maxHp = maxBuildingHealth(ctx, b)
      const current = b.health ?? maxHp
      if (current >= maxHp) return result(false, 'This building is already at full structural integrity.')
      let spentGood: string | null = null
      for (const good of ['plank', 'stone']) {
        for (const st of state.stacks.values()) {
          if (st.owner !== b.owner || st.good !== good || available(st) < 1) continue
          if (st.role !== 'ground' && st.role !== 'storage' && st.role !== 'output') continue
          st.amount -= 1
          prune(ctx, st)
          record(ctx, b.owner, 'consumed', good, 1)
          spentGood = good
          break
        }
        if (spentGood) break
      }
      if (!spentGood) return result(false, 'Need at least 1 free plank or stone to repair this building.')
      const heal = Math.max(10, Math.round(maxHp * 0.35))
      const nextHp = Math.min(maxHp, current + heal)
      if (nextHp >= maxHp) delete b.health
      else b.health = nextHp
      emit(ctx, { player: b.owner, type: 'repaired', text: `${ruleOf(ctx, b).name} repaired using 1 ${spentGood}`, entity: b.id, tile: doorOf(ctx, b) })
      return result(true)
    }
    case 'prioritize-site': {
      const b = owned(); if (typeof b === 'string') return result(false, b)
      const error = prioritizeSite(ctx, b)
      return error ? result(false, error) : result(true)
    }
    case 'suspend': {
      const b = owned(); if (typeof b === 'string') return result(false, b)
      if (typeof command.suspended !== 'boolean') return result(false, 'Malformed suspend order.')
      if (rules.residenceSuspension === 'pause-arrivals' && b.phase === 'active' && ruleOf(ctx, b).residents && command.suspended !== b.suspended)
        b.nextResident = command.suspended ? Math.max(0, b.nextResident - state.tick) : state.tick + b.nextResident
      b.suspended = command.suspended
      // Deliveries not yet picked up are withdrawn; goods already in a carrier's hands arrive.
      if (b.suspended && b.phase !== 'active') for (const job of [...state.jobs.values()]) if (job.kind === 'deliver' && !job.picked && state.stacks.get(job.target)?.building === b.id) cancelJob(ctx, job, 'site suspended')
      return result(true)
    }
    case 'work-area': {
      const b = owned(); if (typeof b === 'string') return result(false, b)
      const w = ruleOf(ctx, b).workflow
      if (!('radius' in w) || !integer(command.x, 0, state.map.width - 1) || !integer(command.y, 0, state.map.height - 1)) return result(false, 'This building has no working area.')
      if (distance(b, { x: command.x, y: command.y }) > w.radius * 3) return result(false, 'That working area is too far away.')
      b.workArea = { x: command.x, y: command.y }
      state.cooldowns.delete(`work:${b.id}`)
      return result(true)
    }
    case 'specialize-storage': {
      const b = owned(); if (typeof b === 'string') return result(false, b)
      if (!ruleOf(ctx, b).storage) return result(false, 'Only storage buildings can specialize in one good.')
      const good = command.good
      if (good === null || good === undefined || good === '') {
        delete b.specializedGood
        return result(true)
      }
      if (typeof good !== 'string' || !rules.goods.includes(good)) return result(false, 'Unknown good for storehouse specialization.')
      b.specializedGood = good
      return result(true)
    }
    case 'recruit-policy': {
      const recruit = player.settings.recruit ?? (player.settings.recruit = { automatic: false, queue: {} })
      if (typeof command.waitForRank3 === 'boolean') {
        if (command.waitForRank3) recruit.waitForRank3 = true
        else delete recruit.waitForRank3
      }
      if (command.ratios === null) {
        delete recruit.ratios
      }
      else if (command.ratios && typeof command.ratios === 'object') {
        const clean: Record<string, number> = {}
        for (const [k, v] of Object.entries(command.ratios as Record<string, unknown>)) {
          if (ctx.profession.get(k)?.soldier && typeof v === 'number' && Number.isFinite(v)) {
            clean[k] = Math.max(0, Math.min(100, Math.round(v)))
          }
        }
        if (Object.keys(clean).length > 0) recruit.ratios = clean
      }
      return result(true)
    }
    case 'garrison-policy': {
      const policy = command.policy
      if (policy !== 'balanced' && policy !== 'border-first' && policy !== 'manual') {
        return result(false, 'Unknown garrison policy.')
      }
      if (policy === 'balanced') delete player.settings.garrisonPolicy
      else player.settings.garrisonPolicy = policy
      return result(true)
    }
    case 'auto-retreat': {
      const pct = command.percent
      if (pct !== 0 && pct !== 30 && pct !== 50) {
        return result(false, 'Auto-retreat threshold must be 0, 30, or 50 percent.')
      }
      if (pct === 0) delete player.settings.autoRetreatPercent
      else player.settings.autoRetreatPercent = pct
      return result(true)
    }
    case 'settings': {
      const error = settings(player, (command.settings ?? {}) as Record<string, unknown>, rules)
      return error ? result(false, error) : result(true)
    }
    case 'urgent-tool': {
      const queue = player.settings.urgentTools
      if (typeof command.tool !== 'string' || !crafted(rules).includes(command.tool)) return result(false, 'Unknown tool order.')
      const count = rules.craftRotation && command.count !== undefined ? command.count : 1
      if (!integer(count, 1, CRAFT_QUEUE_LIMIT)) return result(false, 'Invalid order quantity.')
      if (queue.length + count > CRAFT_QUEUE_LIMIT) return result(false, rules.craftRotation ? 'The priority queue is full for this order.' : 'Unknown tool order.')
      for (let i = 0; i < count; i++) queue.push(command.tool)
      return result(true)
    }
    case 'change-craft': {
      const queue = player.settings.urgentTools
      const { expected, index, action } = command
      if (!rules.craftRotation) return result(false, 'This settlement uses the original order queue.')
      // Production may have started since the order left the client. Comparing
      // the entire waiting list also catches repeated orders of the same good.
      if (!Array.isArray(expected) || expected.length !== queue.length || queue.some((good, i) => expected[i] !== good))
        return result(false, 'The order queue changed. Choose a waiting order again.')
      if (!integer(index, 0, queue.length - 1) || (action !== 'cancel' && action !== 'first')) return result(false, 'Invalid priority order.')
      const [good] = queue.splice(index, 1)
      if (action === 'first') queue.unshift(good!)
      return result(true)
    }
    case 'geologist': {
      if (!rules.geologistOrders) return result(false, 'These rules have no individual geologist orders.')
      if (!integer(command.settler, 1, state.nextId)) return result(false, 'Choose a geologist.')
      if (command.action === 'cancel') {
        const cancelled = integer(command.job, 1, state.nextId) && cancelSurvey(ctx, player.id, command.settler, command.job)
        return cancelled ? result(true) : result(false, 'This survey is no longer waiting for a hammer.')
      }
      if (command.action !== 'recall' && command.action !== 'survey') return result(false, 'Malformed geologist order.')
      let target: number | null = null
      if (command.action === 'survey') {
        if (!integer(command.x, 0, state.map.width - 1) || !integer(command.y, 0, state.map.height - 1)) return result(false, 'Choose a tile on the map.')
        target = indexOf(state.map, command.x, command.y)
      }
      const error = orderGeologist(ctx, player.id, command.settler, target)
      return error ? result(false, error) : result(true)
    }
    case 'specialists': {
      if ((command.profession !== 'geologist' && command.profession !== 'pioneer') || !integer(command.x, 0, state.map.width - 1) || !integer(command.y, 0, state.map.height - 1) || !integer(command.count, 1, 50)) return result(false, 'Malformed specialist order.')
      const specific = rules.ferryCrews ? command.settler : undefined
      if (specific !== undefined && (command.profession !== 'pioneer' || !integer(specific, 1, state.nextId) || command.count !== 1)) return result(false, 'Choose one of your pioneers.')
      const target = indexOf(state.map, command.x, command.y)
      const muster = !!rules.ferryCrews && command.muster === true
      if (muster && (command.profession !== 'pioneer' || command.count !== 1 || state.map.owner[target] !== player.id)) return result(false, 'Gather one pioneer on your own land.')
      const sent = dispatch(ctx, player.id, command.profession, target, command.count, specific, muster)
      if (!sent && specific !== undefined) return result(false, 'That pioneer is busy or cannot reach the destination.')
      return sent ? result(true) : result(false, `No ${command.profession} could be equipped.`)
    }
    case 'dismiss': {
      const specialists = ['geologist', 'pioneer', ...(rules.thieves ? [rules.thieves.profession] : [])]
      if (typeof command.profession !== 'string' || !specialists.includes(command.profession) || !integer(command.count, 1, 50)) return result(false, 'Malformed order to return specialists.')
      const pioneer = rules.ferryCrews && command.profession === 'pioneer'
      const geologist = rules.geologistOrders && command.profession === 'geologist'
      const specific = pioneer || geologist || (rules.thiefOrders && command.profession === rules.thieves?.profession) ? command.settler : undefined
      if (specific !== undefined && (!integer(specific, 1, state.nextId) || command.count !== 1)) return result(false, geologist ? 'Choose one of your geologists.' : pioneer ? 'Choose one of your pioneers.' : 'Choose one of your thieves.')
      return dismiss(ctx, player.id, command.profession, command.count, specific) ? result(true) : result(false, `No idle ${command.profession} can return to carrying.`)
    }
    case 'cancel-recruit': {
      const profession = typeof command.profession === 'string' ? command.profession : ''
      if (!rules.military || !ctx.profession.get(profession)?.soldier || !integer(command.count, 1, 1000)) return result(false, 'Malformed recruitment cancellation.')
      const queue = player.settings.recruit?.queue
      const queued = queue?.[profession] ?? 0
      if (!queue || command.count > queued) return result(false, 'There are not that many waiting recruits.')
      // Assigned enlistment jobs have already left this queue. Only waiting orders change.
      if (queued === command.count) delete queue[profession]
      else queue[profession] = queued - command.count
      return result(true)
    }
    case 'recruit': {
      const soldier = typeof command.profession === 'string' ? ctx.profession.get(command.profession)?.soldier : undefined
      if (!rules.military || !soldier || !integer(command.count, 1, 100)) return result(false, 'Malformed recruitment order.')
      const orders = player.settings.recruit ??= { automatic: false, queue: {} }
      const queued = orders.queue[command.profession as string] ?? 0
      if (queued + command.count > 1000) return result(false, 'Too many recruits are waiting.')
      orders.queue[command.profession as string] = queued + command.count
      return result(true)
    }
    case 'thieves': {
      if (!rules.thieves || !integer(command.count, 1, 5)) return result(false, 'Malformed thief recruitment.')
      return recruitThieves(ctx, player.id, command.count) ? result(true) : result(false, 'No carriers can be spared.')
    }
    case 'recall-thief':
    case 'thief': {
      if (command.type === 'recall-thief' && !rules.thiefOrders) return result(false, 'These rules have no thief recall.')
      const error = orderThief(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'cancel-cast':
    case 'cast': {
      const error = orderCast(ctx, player, command)
      return error ? result(false, error) : result(true)
    }
    case 'promote': {
      if (typeof command.profession !== 'string') return result(false, 'Malformed promotion.')
      const error = promote(ctx, player, command.profession)
      return error ? result(false, error) : result(true)
    }
    case 'seek-healing': {
      const error = seekHealing(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'garrison': {
      const error = orderGarrison(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'move-soldiers':
    case 'attack': {
      const error = militaryCommand(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'set-stance': {
      const error = orderStance(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'set-rally': {
      const b = owned(); if (typeof b === 'string') return result(false, b)
      if (b.type !== 'barracks' || b.phase !== 'active') return result(false, 'Only a completed barracks can hold a rally flag.')
      if (command.clear === true) {
        delete b.rally
        return result(true)
      }
      if (!integer(command.x, 0, state.map.width - 1) || !integer(command.y, 0, state.map.height - 1)) return result(false, 'Choose a rally tile on the map.')
      const tile = indexOf(state.map, command.x, command.y)
      if (!terrainAt(ctx, tile).walkable) return result(false, 'Soldiers cannot rally on water or impassable ground.')
      b.rally = { x: command.x, y: command.y }
      emit(ctx, { player: player.id, type: 'rally', text: `Barracks rally point set at ${command.x}, ${command.y}`, entity: b.id, tile })
      return result(true)
    }
    case 'cancel-siege':
    case 'build-siege': {
      const error = orderBuildSiege(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'halt-siege':
    case 'move-siege':
    case 'attack-siege': {
      const error = orderSiege(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'resupply-siege': {
      const error = orderResupplySiege(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'build-ship': {
      const error = orderBuildShip(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'cancel-ship': {
      const error = orderCancelShip(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'move-ship': {
      const error = orderMoveShip(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'claim-site':
    case 'cancel-claim': {
      const error = orderClaim(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'call-carrier':
    case 'cancel-boarding': {
      const error = orderCarrier(ctx, player.id, command, command.type === 'cancel-boarding')
      return error ? result(false, error) : result(true)
    }
    case 'embark-ship': {
      const error = orderEmbarkShip(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'disembark-ship': {
      const error = orderDisembarkShip(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'sea-route': {
      const error = orderSeaRoute(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'recall-cargo': {
      const error = orderRecallCargo(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'sink-ship': {
      const error = orderSinkShip(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'trade-route': {
      const error = orderTradeRoute(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'cancel-donkey': {
      const error = orderCancelDonkey(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'negotiate': {
      const error = negotiate(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'diplomacy': {
      const error = setDiplomacy(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'send-tribute': {
      const error = sendTribute(ctx, player.id, command)
      return error ? result(false, error) : result(true)
    }
    case 'set-peacetime': {
      const minutes = command.minutes
      if (!integer(minutes, 0, 90)) return result(false, 'Peacetime must be between 0 and 90 minutes.')
      const humanCount = state.players.filter(p => p.controller === 'human').length
      if (state.tick > 0 && humanCount > 1) return result(false, 'Peacetime cannot be changed mid-match in multiplayer.')
      if (state.tick > 0 && minutes > 0 && !state.peacetimeUntil) return result(false, 'Peacetime can only be configured at match start.')
      if (minutes === 0) {
        delete state.peacetimeUntil
      }
      else {
        state.peacetimeUntil = state.tick + minutes * rules.tickRate * 60
      }
      emit(ctx, { player: player.id, type: 'diplomacy', text: minutes > 0 ? `Peacetime truce set for ${minutes} minutes` : 'Peacetime truce lifted' })
      return result(true)
    }
    default: return result(false, 'Unknown command.')
  }
}

/** The offers one player may know of: their own, and those addressed to them. */
function offersFor(state: State, player: number): { diplomacyOffers?: { made: Record<string, 'peace' | 'ally'>, received: Record<string, 'peace' | 'ally'> } } {
  const offers = state.diplomacyOffers
  if (!offers) return {}
  const made: Record<string, 'peace' | 'ally'> = {}, received: Record<string, 'peace' | 'ally'> = {}
  let any = false
  for (const key in offers) {
    const sep = key.indexOf('>')
    const from = Number(key.slice(0, sep)), to = Number(key.slice(sep + 1))
    if (from === player) { made[String(to)] = offers[key]!; any = true }
    else if (to === player) { received[String(from)] = offers[key]!; any = true }
  }
  return any ? { diplomacyOffers: { made, received } } : {}
}

const COMMAND_TYPES = new Set(['build', 'demolish', 'repair', 'prioritize-site', 'suspend', 'work-area', 'specialize-storage', 'recruit-policy', 'garrison-policy', 'auto-retreat', 'settings', 'urgent-tool', 'change-craft', 'specialists', 'geologist', 'recruit', 'cancel-recruit', 'garrison', 'seek-healing', 'move-soldiers', 'attack', 'set-stance', 'set-rally', 'promote', 'cancel-cast', 'cast', 'thieves', 'thief', 'recall-thief', 'dismiss', 'build-siege', 'cancel-siege', 'halt-siege', 'move-siege', 'attack-siege', 'resupply-siege', 'build-ship', 'cancel-ship', 'move-ship', 'claim-site', 'cancel-claim', 'call-carrier', 'cancel-boarding', 'embark-ship', 'disembark-ship', 'sea-route', 'recall-cargo', 'sink-ship', 'trade-route', 'cancel-donkey', 'diplomacy', 'negotiate', 'send-tribute', 'set-peacetime'])

export interface PlayerView {
  tick: number, player: number, width: number, height: number
  explored: Uint8Array, visible: Uint8Array, owner: Uint8Array
  /** Frozen map poses, without live inventories, availability or diagnostics. */
  remembered?: Pick<NonNullable<Player['memory']>, 'buildings' | 'stacks' | 'signs'>
  settlers: (Pick<Settler, 'id' | 'owner' | 'profession' | 'x' | 'y' | 'next' | 'step' | 'stepTicks' | 'dir' | 'action' | 'cargo' | 'inside' | 'tool' | 'diagnostic'> & { rank?: number, health?: number, stance?: 'aggressive' | 'hold', busy?: boolean,
    thief?: { health: number, detected: boolean, target: number, home: number, stealing: boolean, returning: boolean },
    cast?: Settler['cast'], aboard?: number, effects?: Settler['effects'] })[]
  /** Garrison counts are known for the player's own buildings only. */
  buildings: (Pick<Building, 'id' | 'owner' | 'type' | 'x' | 'y' | 'phase' | 'suspended' | 'shortage' | 'worker' | 'levelRemaining' | 'workRemaining' | 'workArea' | 'cycle'> & { door: number, garrison?: number, residentsRemaining?: number, siegeQueue?: number, shipQueue?: ('ferry' | 'cargo')[], health?: number, rally?: Point })[]
  eyes?: { tile: number, until: number }[]
  /** Arrows in flight where the player can see them. */
  projectiles: { from: number, to: number, fired: number, arrives: number }[]
  /** Visible siege engines on the map. */
  siege?: (Pick<SiegeEngine, 'id' | 'owner' | 'kind' | 'x' | 'y' | 'dir' | 'health' | 'ammo' | 'next' | 'step' | 'stepTicks'> & { order?: number, attack?: number, resupply?: boolean, cooldown?: number })[]
  /** Visible vessels on water. */
  /** `sailing` is told of the player's own ships only: whether the ship is under way. */
  ships?: (Pick<Ship, 'id' | 'owner' | 'kind' | 'x' | 'y' | 'dir' | 'health' | 'passengers' | 'cargo'> & { sailing?: boolean, routed?: boolean })[]
  /** Visible transport donkeys. */
  donkeys?: Pick<Donkey, 'id' | 'owner' | 'x' | 'y' | 'dir' | 'cargo'>[]
  /** Diplomatic status with other players. */
  diplomacy?: Record<string, DiplomaticStatus>
  /** Offers of peace or alliance this player has made (`made`) or been sent (`received`), by the other player's id. */
  diplomacyOffers?: { made: Record<string, 'peace' | 'ally'>, received: Record<string, 'peace' | 'ally'> }
  /** Display names of all players indexed by 1-based player id. */
  playerNames?: Record<number, string>
  /** Simulation tick until which peacetime truce blocks combat. */
  peacetimeUntil?: number
  stacks: (Pick<Stack, 'id' | 'owner' | 'tile' | 'building' | 'role' | 'good' | 'amount' | 'capacity'> & { available?: number })[]
  goods: Goods, professions: Record<string, number>, population: number
  signs: Player['signs'], events: GameEvent[], results: CommandResult[]
  mission: { objectives: { id: string, text: string, status: 'open' | 'complete' | 'failed' }[], outcome: 'playing' | 'won' | 'lost' } | null
  /** The player's own manna, the next promotion's cost and the rank each soldier class now joins at. */
  religion: { manna: number, produced: number, next: number | null, ranks: Record<string, number>, interventions: { id: string, name: string, cost: number }[] } | null
}

export interface Session {
  readonly rules: RulesProfile
  readonly state: State
  readonly context: Context
  readonly identity: { rules: ReturnType<typeof rulesIdentity>, content: { id: string, digest: string } }
  /** Scenario records that could not be placed when the session was created. */
  readonly skipped: Record<string, number>
  /** Accepts a command for its tick. Returns a rejection immediately for malformed or late commands. */
  enqueue: (command: Command) => CommandResult | null
  advance: (ticks?: number) => void
  view: (player: number) => PlayerView
  placement: (player: number, type: string, x: number, y: number) => string | null
  /** The state checksum, rehashing only map and fog chunks written since the last call. Equals checksum(state). */
  checksum: () => string
  dispose: () => void
}

export function openSession(
  rules: RulesProfile,
  state: State,
  content: { id: string, digest: string },
  prepared?: { rulesIdentity?: ReturnType<typeof rulesIdentity>, digest?: Context['digest'] },
): Session {
  validateRules(rules)
  if (state.players.some(player => !!player.memory !== !!rules.worldMemory)) throw new TypeError('The world observation history does not belong to these rules.')
  const context = createContext(rules, state)
  if (prepared?.digest) context.digest = prepared.digest
  let disposed = false
  const identity = { rules: prepared?.rulesIdentity ? { ...prepared.rulesIdentity } : rulesIdentity(rules), content: { ...content } }
  const guard = (): void => { if (disposed) throw new Error('This game session has been disposed.') }
  const dueScratch: Command[] = []
  const tick = (): void => {
    if (state.pending.length > 0 && state.pending[0]!.tick === state.tick) {
      dueScratch.length = 0
      while (state.pending.length && state.pending[0]!.tick === state.tick) dueScratch.push(state.pending.shift()!)
      for (let i = 0; i < dueScratch.length; i++) {
        const command = dueScratch[i]!
        const outcome = execute(context, command)
        state.results.push(outcome)
        if (!outcome.ok) emit(context, { player: command.player, type: 'rejected', text: outcome.reason! })
      }
      dueScratch.length = 0
      if (state.results.length > 128) state.results.splice(0, state.results.length - 128)
    }
    grow(context)
    if (state.tick % rules.logistics.assignmentInterval === 0) { staff(context); assignDeliveries(context) }
    let anyThief = false
    let anyEffectOrCast = false
    for (const s of state.settlers.values()) {
      tickSettler(context, s)
      if (s.thief) anyThief = true
      if (s.effects || s.cast) anyEffectOrCast = true
    }
    if (anyThief) sneak(context)
    if (state.projectiles?.length) landSiegeShots(context)
    wage(context)
    tickSiege(context)
    tickNaval(context)
    tickTrade(context)
    worship(context)
    if (anyEffectOrCast || state.eyes?.length) intervene(context)
    work(context)
    advanceMission(context)
    if (state.tick % rules.visibility.interval === 0) updateVisibility(context)
    state.tick++
  }
  return {
    rules, state, context, identity, skipped: {},
    enqueue(command) {
      guard()
      const reject = (reason: string): CommandResult => ({ tick: state.tick, player: Number(command?.player) || 0, seq: Number(command?.seq) || 0, type: String(command?.type ?? ''), ok: false, reason })
      if (!command || typeof command !== 'object' || !COMMAND_TYPES.has(command.type)) return reject('Unknown command.')
      if (!integer(command.tick, state.tick, state.tick + 1_000_000) || !integer(command.player, 1, state.players.length) || !integer(command.seq, 0, Number.MAX_SAFE_INTEGER)) return reject('Commands need a current tick, a player and a sequence number.')
      if (JSON.stringify(command).length > 4096) return reject('Command is too large.')
      if (state.pending.length >= 10_000) return reject('Too many pending commands.')
      const copy = structuredClone(command)
      const at = state.pending.findIndex(c => c.tick > copy.tick || (c.tick === copy.tick && (c.player > copy.player || (c.player === copy.player && c.seq > copy.seq))))
      if (state.pending.some(c => c.tick === copy.tick && c.player === copy.player && c.seq === copy.seq)) return reject('Duplicate command sequence.')
      state.pending.splice(at < 0 ? state.pending.length : at, 0, copy)
      return null
    },
    advance(ticks = 1) {
      guard()
      if (!integer(ticks, 0, 1_000_000)) throw new RangeError('Advance by a whole number of ticks.')
      for (let i = 0; i < ticks; i++) tick()
    },
    view: player => { guard(); return view(context, player) },
    placement: (player, type, x, y) => placementError(context, player, type, x, y),
    checksum: () => { guard(); return incrementalChecksum(state, context.digest) },
    dispose() { disposed = true },
  }
}

export function createSession(setup: SessionSetup): Session {
  const state = createState(setup)
  const session = openSession(setup.rules, state, setup.content ?? { id: 'generated', digest: 'unverified' })
  Object.assign(session.skipped, populate(session.context, setup))
  if (setup.rules.initialGrowth === 'scheduled') {
    // Scenario buildings clear their sites first. Only the surviving objects
    // start timers; opening a saved session never rebuilds its growth queue.
    for (let tile = 0; tile < state.map.object.length; tile++) {
      const growth = setup.rules.objects[state.map.object[tile]! - 1]?.grows
      if (growth) state.growth.push([growth.ticks, tile])
    }
    state.growth.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  }
  return session
}

const garrisonCountsScratch = new Map<number, number>()

/** Information this player may know. Foreign entities appear only where the player currently sees. */
export function view(ctx: Context, playerId: number): PlayerView {
  const { state } = ctx, player = state.players[playerId - 1]
  if (!player || player.id !== playerId) throw new RangeError('Unknown player')
  const { width, height, owner: mapOwner } = state.map
  const vis = player.visible, exp = player.explored, isObserver = player.controller === 'observer'
  const own = (owner: number): boolean => owner === playerId || isObserver
  const goods: Goods = {}, professions: Record<string, number> = {}
  const stacks: PlayerView['stacks'] = []
  const hasMemory = !!player.memory
  for (const s of state.stacks.values()) {
    if (s.amount <= 0) continue
    if (s.owner === playerId) goods[s.good] = (goods[s.good] ?? 0) + s.amount
    const isOwn = s.owner === playerId || isObserver
    if (vis[s.tile] === 1 || (!hasMemory && isOwn)) {
      const item: PlayerView['stacks'][number] = { id: s.id, owner: s.owner, tile: s.tile, building: s.building, role: s.role, good: s.good, amount: s.amount, capacity: s.capacity }
      if (isOwn) item.available = available(s)
      stacks.push(item)
    }
  }
  let people = 0
  const settlers: PlayerView['settlers'] = []
  garrisonCountsScratch.clear()
  let hasGarrisonCounts = false
  const tickNow = state.tick
  for (const s of state.settlers.values()) {
    if (s.inside && s.soldier?.garrison === s.inside) {
      hasGarrisonCounts = true
      garrisonCountsScratch.set(s.inside, (garrisonCountsScratch.get(s.inside) ?? 0) + 1)
    }
    if (s.owner === playerId) {
      people++
      professions[s.profession] = (professions[s.profession] ?? 0) + 1
      if (s.cargo) goods[s.cargo] = (goods[s.cargo] ?? 0) + 1
    }
    const isOwn = s.owner === playerId || isObserver
    if (!isOwn && (s.inside || vis[s.y * width + s.x] !== 1)) continue
    const item: PlayerView['settlers'][number] = {
      id: s.id, owner: s.owner,
      profession: s.thief && !isOwn && (s.thief.uncovered.length === 0 || !s.thief.uncovered.includes(playerId)) ? 'carrier' : s.profession,
      x: s.x, y: s.y, next: s.next, step: s.step, stepTicks: s.stepTicks, dir: s.dir, action: s.action, cargo: s.cargo, inside: s.inside, tool: s.tool,
      diagnostic: isOwn ? s.diagnostic : null,
    }
    if (isOwn) {
      item.busy = !!s.program
      if (s.thief) item.thief = { health: s.thief.health, detected: s.thief.uncovered.length > 0, target: s.thief.target, home: s.thief.home, stealing: s.thief.steal, returning: s.program?.kind === 'flee' }
      if (s.cast) item.cast = { spell: s.cast.spell, tile: s.cast.tile }
      if (s.aboard) item.aboard = s.aboard
    }
    if (s.effects) {
      const activeEffects: NonNullable<PlayerView['settlers'][number]['effects']> = []
      for (let i = 0; i < s.effects.length; i++) {
        const e = s.effects[i]!
        if (e.until > tickNow && (s.owner === playerId || e.caster === playerId)) activeEffects.push({ kind: e.kind, until: e.until, caster: e.caster })
      }
      item.effects = activeEffects
    }
    if (s.soldier) {
      item.rank = s.soldier.rank
      item.health = s.soldier.health
      if (isOwn && s.soldier.stance) item.stance = s.soldier.stance
    }
    settlers.push(item)
  }
  const buildings: PlayerView['buildings'] = []
  const buildingRecord = ctx.buildingRecord
  for (const b of state.buildings.values()) {
    const isOwn = b.owner === playerId || isObserver
    const rule = buildingRecord[b.type]!
    if (!isOwn) {
      let visibleFootprint = false
      const fp = rule.footprint
      for (let i = 0; i < fp.length; i++) {
        if (vis[(b.y + fp[i]![1]) * width + b.x + fp[i]![0]] === 1) { visibleFootprint = true; break }
      }
      if (!visibleFootprint) continue
    }
    const item: PlayerView['buildings'][number] = {
      id: b.id, owner: b.owner, type: b.type, x: b.x, y: b.y, phase: b.phase,
      suspended: isOwn && b.suspended, shortage: isOwn ? b.shortage : null, worker: isOwn ? b.worker : 0,
      levelRemaining: b.levelRemaining, workRemaining: b.workRemaining,
      workArea: isOwn ? { x: b.workArea.x, y: b.workArea.y } : { x: b.x, y: b.y },
      cycle: isOwn ? b.cycle : 0, door: (b.y + rule.door[1]) * width + b.x + rule.door[0],
    }
    if (b.health !== undefined) item.health = b.health
    if (isOwn) {
      if (b.rally) item.rally = { x: b.rally.x, y: b.rally.y }
      if (b.siegeQueue) item.siegeQueue = b.siegeQueue
      if (b.shipQueue?.length) item.shipQueue = b.shipQueue.slice()
      if (rule.garrison) item.garrison = hasGarrisonCounts ? (garrisonCountsScratch.get(b.id) ?? 0) : 0
      if (rule.residents) item.residentsRemaining = Math.max(0, rule.residents.count - b.residents)
    }
    buildings.push(item)
  }
  // Borders are known only where the player has been. Mask 4 bytes at once via
  // branchless byte-wise expansion (each byte of `exp` is 0 or 1, so sw * 0xFF
  // expands 0x01 -> 0xFF per lane with zero cross-byte carry). Construct the
  // output Uint32Array view directly so newly allocated `owner` buffers do not
  // churn the shared `wordsOf()` WeakMap on every view() call.
  const tiles = mapOwner.length
  const owner = new Uint8Array(tiles)
  const seenWords = wordsOf(exp), mapOwnerWords = wordsOf(mapOwner)
  const words = seenWords && mapOwnerWords ? tiles >> 2 : 0
  if (words > 0) {
    const outOwnerWords = new Uint32Array(owner.buffer, 0, words)
    let w = 0
    const words4 = words - 3
    while (w < words4) {
      const o0 = mapOwnerWords![w]!, o1 = mapOwnerWords![w + 1]!, o2 = mapOwnerWords![w + 2]!, o3 = mapOwnerWords![w + 3]!
      if ((o0 | o1 | o2 | o3) !== 0) {
        if (o0 !== 0) { const s0 = seenWords![w]!; if (s0 !== 0) outOwnerWords[w] = o0 & Math.imul(s0, 0xFF) }
        if (o1 !== 0) { const s1 = seenWords![w + 1]!; if (s1 !== 0) outOwnerWords[w + 1] = o1 & Math.imul(s1, 0xFF) }
        if (o2 !== 0) { const s2 = seenWords![w + 2]!; if (s2 !== 0) outOwnerWords[w + 2] = o2 & Math.imul(s2, 0xFF) }
        if (o3 !== 0) { const s3 = seenWords![w + 3]!; if (s3 !== 0) outOwnerWords[w + 3] = o3 & Math.imul(s3, 0xFF) }
      }
      w += 4
    }
    while (w < words) {
      const ow = mapOwnerWords![w]!
      if (ow !== 0) { const sw = seenWords![w]!; if (sw !== 0) outOwnerWords[w] = ow & Math.imul(sw, 0xFF) }
      w++
    }
  }
  for (let t = words << 2; t < tiles; t++) {
    if (exp[t] === 1) owner[t] = mapOwner[t]!
  }
  const tick = state.tick
  let eyes: { tile: number, until: number }[] | undefined
  if (state.eyes?.length) {
    for (let i = 0; i < state.eyes.length; i++) {
      const e = state.eyes[i]!
      if (e.player === playerId && e.until > tick) (eyes ??= []).push({ tile: e.tile, until: e.until })
    }
  }
  const projectiles: PlayerView['projectiles'] = []
  if (state.projectiles?.length) {
    for (let i = 0; i < state.projectiles.length; i++) {
      const p = state.projectiles[i]!
      if (vis[p.from] === 1 || vis[p.to] === 1) projectiles.push({ from: p.from, to: p.to, fired: p.fired, arrives: p.arrives })
    }
  }
  let siege: PlayerView['siege']
  if (state.siege?.length) {
    siege = []
    for (let i = 0; i < state.siege.length; i++) {
      const eng = state.siege[i]!
      const isOwn = own(eng.owner)
      if (!isOwn && vis[eng.y * width + eng.x] !== 1) continue
      siege.push({
        id: eng.id, owner: eng.owner, kind: eng.kind, x: eng.x, y: eng.y, dir: eng.dir, health: eng.health, ammo: eng.ammo, next: eng.next, step: eng.step, stepTicks: eng.stepTicks,
        ...(isOwn ? { order: eng.order, attack: eng.attack, cooldown: eng.cooldown, resupply: !!eng.resupply } : {}),
      })
    }
  }
  let ships: PlayerView['ships']
  if (state.ships?.length) {
    ships = []
    for (let i = 0; i < state.ships.length; i++) {
      const sh = state.ships[i]!
      const isOwn = own(sh.owner)
      if (!isOwn && vis[sh.y * width + sh.x] !== 1) continue
      ships.push({
        id: sh.id, owner: sh.owner, kind: sh.kind, x: sh.x, y: sh.y, dir: sh.dir, health: sh.health,
        passengers: isOwn && sh.passengers.length ? [...sh.passengers] : [],
        cargo: isOwn && sh.cargo.length ? sh.cargo.map(c => ({ ...c })) : [],
        ...(isOwn ? { sailing: sh.next >= 0 || sh.path.length > 0, routed: !!sh.route } : {}),
      })
    }
  }
  let donkeys: PlayerView['donkeys']
  if (state.donkeys?.length) {
    donkeys = []
    for (let i = 0; i < state.donkeys.length; i++) {
      const d = state.donkeys[i]!
      if (!own(d.owner) && vis[d.y * width + d.x] !== 1) continue
      donkeys.push({ id: d.id, owner: d.owner, x: d.x, y: d.y, dir: d.dir, cargo: d.cargo })
    }
  }
  const signs: Player['signs'] = []
  for (let i = 0; i < player.signs.length; i++) {
    const sign = player.signs[i]!
    if (sign.until > tick) signs.push({ tile: sign.tile, good: sign.good, amount: sign.amount, until: sign.until })
  }
  const events: GameEvent[] = []
  for (let i = state.events.length - 1; i >= 0 && events.length < 32; i--) {
    const ev = state.events[i]!
    if (ev.player === playerId) {
      const copy: GameEvent = { tick: ev.tick, player: ev.player, type: ev.type, text: ev.text }
      if (ev.tile !== undefined) copy.tile = ev.tile
      if (ev.entity !== undefined) copy.entity = ev.entity
      events.push(copy)
    }
  }
  if (events.length > 1) events.reverse()
  const results: CommandResult[] = []
  for (let i = state.results.length - 1; i >= 0 && results.length < 32; i--) {
    const res = state.results[i]!
    if (res.player === playerId) {
      const copy: CommandResult = { tick: res.tick, player: res.player, seq: res.seq, type: res.type, ok: res.ok }
      if (res.reason !== undefined) copy.reason = res.reason
      results.push(copy)
    }
  }
  if (results.length > 1) results.reverse()
  let religion: PlayerView['religion'] = null
  if (ctx.rules.religion) {
    const ranks: Record<string, number> = {}
    for (let i = 0; i < ctx.rules.professions.length; i++) {
      const p = ctx.rules.professions[i]!
      if (p.soldier) ranks[p.id] = 1 + (player.religion?.levels[p.id] ?? 0)
    }
    const interventions: { id: string, name: string, cost: number }[] = []
    const rulesInterventions = ctx.rules.religion.interventions
    if (rulesInterventions) {
      for (let i = 0; i < rulesInterventions.length; i++) {
        const it = rulesInterventions[i]!
        if (!it.civilizations || it.civilizations.includes(player.civilization))
          interventions.push({ id: it.id, name: it.name, cost: interventionCost(ctx, player, it.id)! })
      }
    }
    religion = { manna: player.religion?.manna ?? 0, produced: player.religion?.produced ?? 0, next: promotionCost(ctx, player), ranks, interventions }
  }
  let mission: PlayerView['mission'] = null
  if (state.mission) {
    const objectives: { id: string, text: string, status: 'open' | 'complete' | 'failed' }[] = []
    const defs = state.mission.definition.objectives
    for (let i = 0; i < defs.length; i++) {
      const o = defs[i]!
      if (o.player === playerId) objectives.push({ id: o.id, text: o.text, status: state.mission.objectives[o.id]! })
    }
    mission = { objectives, outcome: state.mission.outcome[String(playerId)] ?? 'playing' }
  }
  const playerNames: Record<number, string> = {}
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i]!
    playerNames[p.id] = p.name
  }
  let remembered: PlayerView['remembered']
  if (player.memory) {
    const mb = player.memory.buildings, ms = player.memory.stacks, msi = player.memory.signs
    const rBuildings = new Array<NonNullable<Player['memory']>['buildings'][number]>(mb.length)
    for (let i = 0; i < mb.length; i++) {
      const b = mb[i]!
      rBuildings[i] = { id: b.id, owner: b.owner, type: b.type, x: b.x, y: b.y, phase: b.phase, workRemaining: b.workRemaining, elevation: b.elevation }
    }
    const rStacks = new Array<NonNullable<Player['memory']>['stacks'][number]>(ms.length)
    for (let i = 0; i < ms.length; i++) {
      const st = ms[i]!
      rStacks[i] = { id: st.id, owner: st.owner, tile: st.tile, building: st.building, role: st.role, good: st.good, amount: st.amount, capacity: st.capacity, elevation: st.elevation }
    }
    const rSigns = new Array<NonNullable<Player['memory']>['signs'][number]>(msi.length)
    for (let i = 0; i < msi.length; i++) {
      const sign = msi[i]!
      rSigns[i] = { tile: sign.tile, good: sign.good, amount: sign.amount, until: sign.until, elevation: sign.elevation }
    }
    remembered = { buildings: rBuildings, stacks: rStacks, signs: rSigns }
  }
  return {
    tick, player: playerId, width, height, explored: exp.slice(), visible: vis.slice(), owner,
    settlers, buildings, stacks,
    ...(remembered ? { remembered } : {}),
    ...(eyes ? { eyes } : {}),
    projectiles,
    ...(siege ? { siege } : {}),
    ...(ships ? { ships } : {}),
    ...(donkeys ? { donkeys } : {}),
    ...(state.diplomacy ? { diplomacy: { ...state.diplomacy } } : {}),
    ...(offersFor(state, playerId)),
    playerNames,
    ...(state.peacetimeUntil !== undefined ? { peacetimeUntil: state.peacetimeUntil } : {}),
    goods, professions, population: people,
    signs, events, results, religion, mission,
  }
}
