import type { Point, RulesProfile, Session } from './engine'
import { wordsOf } from './engine/perception'
import { originalScenery, toView } from './engine/runtime'
import { geologistSurveyImage } from './geologist-images'
import { surveyMarker } from './survey-signs'
import { SHADOW_ROW_OFFSET } from './shadow-images'
import { borderPostAt, borderPostImage } from './border-posts'
import { maxBuildingHealth, siegeRuleFor } from './engine/siege'
import { arrowImage, arrowLift } from './arrow-images'

const magicEyeSecondsCache = new WeakMap<RulesProfile, number>()
function magicEyeSecondsOf(rules: RulesProfile): number {
  let secs = magicEyeSecondsCache.get(rules)
  if (secs === undefined) {
    secs = rules.religion?.interventions?.find(i => i.id === 'magic-eye')?.seconds ?? 30
    magicEyeSecondsCache.set(rules, secs)
  }
  return secs
}

const prevSiegeScratch = new Map<number, any>()
const prevShipScratch = new Map<number, any>()
const prevDonkeyScratch = new Map<number, any>()

function indexByIdInto<T extends { id: number }>(list: readonly T[] | undefined, scratch: Map<number, T>): Map<number, T> | null {
  if (!list || list.length <= 2) return null
  scratch.clear()
  for (let i = 0; i < list.length; i++) {
    const item = list[i]!
    scratch.set(item.id, item)
  }
  return scratch
}

function findById<T extends { id: number }>(list: readonly T[] | undefined, map: Map<number, T> | null, id: number): T | undefined {
  if (map) return map.get(id)
  if (!list) return undefined
  for (let i = 0; i < list.length; i++) {
    const item = list[i]!
    if (item.id === id) return item
  }
  return undefined
}

const SMOKY_BUILDINGS = new Set([
  'iron-smelter', 'gold-smelter', 'bakery', 'charcoal-maker', 'toolsmith', 'weaponsmith',
  'gunpowder-maker', 'alchemist', 'brewery', 'distillery', 'mead-brewery',
  'mill', 'windmill', 'sawmill', 'stonecutter', 'waterworks', 'winery', 'slaughterhouse',
  'pig-farm', 'donkey-farm', 'beekeeper', 'small-temple', 'big-temple', 'large-temple',
  'shipyard', 'catapult-hall', 'ballista-hall', 'cannon-hall', 'siege-workshop',
])

// The scene is everything a player's screen shows, derived only from the
// session and that player's sight. The canvas painter draws it; tests compare it
// with the simulation. Each item is a live entity or a retained observation.
export interface SceneItem {
  kind: 'tree' | 'sapling' | 'stone' | 'scenery' | 'crop' | 'pile' | 'building' | 'site' | 'settler' | 'siege' | 'ship' | 'donkey' | 'shadow' | 'sign' | 'arrow' | 'border' | 'effect'
  /** Sprite key and frame in the original atlas. */
  sprite: string, frame: number
  /** Projection and map-row depth are independent, as in MapObjectDrawer.getZ. */
  view: Point, depth: number
  /** Original map scan order breaks equal-depth ties independently of projection. */
  tile: number
  /** Simulation entity: tile for objects and signs, id for piles, buildings and settlers. */
  entity: number, owner: number
  /** Construction share built in, for sites. */
  reveal?: number
  /** Active digger and builder counts assigned to a construction site. */
  diggers?: number, builders?: number
  /** Growth share for saplings and crops. */
  growth?: number
  /** Active woodcutting felling progress (0..1) on a tree currently being chopped. */
  chopProgress?: number
  /** Active civilian work-cycle progress (0..1) and profession for tool-swing animation. */
  workProgress?: number, profession?: string
  good?: string, amount?: number, action?: string, phase?: string, suspended?: boolean
  /** Soldier rank and remaining health share. */
  rank?: number, health?: number
  /** Siege/ship/donkey metadata for presentation and verification. */
  ammo?: number, passengers?: number, cargoCount?: number, variant?: string
  /** Visible sprite keys for soldiers standing on ferry decks & grouped cargo stacks on cargo ship decks. */
  deckUnits?: string[]
  deckCargo?: { good: string, count: number }[]
  /** Active ship construction state at a shipyard slipway. */
  shipBuild?: { kind: 'ferry' | 'cargo', progress: number }
  /** Garrisoned bowmen standing on tower and castle battlements (drawn between back wall and front merlons). */
  roofBowmen?: { sprite: string, dir: number, progress?: number }[]
  /** Garrisoned melee infantry peeking out of tower and castle window embrasures (DAT 12:28..33, 22:33..38, 32:28..33, 42:26..31). */
  windowInfantry?: { civ: string, variant: number }[]
  /** True when a siege engine is actively rolling between tiles (gates wheel rotation animation). */
  moving?: boolean
  /** Visible stored good stacks inside active storage and marketplace bays. */
  storedGoods?: { good: string, amount: number }[]
  /** True when an active workshop is mid-production cycle (chimney smoke cue) or a site has crew working. */
  working?: boolean
  /** True when an active own building has an active shortage and is not paused. */
  stalled?: boolean
  /** Workshop productivity indicator for the optional world status overlay. */
  productivity?: 'active' | 'waiting' | 'stalled'
  /** Active divine intervention aura on a settler/soldier. */
  aura?: 'bless' | 'curse' | 'frozen'
  /** Exact 1998 DAT 01 status badge kind (`EEffectType`: 128..134). */
  statusBadge?: 'growth' | 'fear' | 'morale' | 'shield' | 'motivate' | 'frozen' | 'no-arrows'
  /** Share of a strike or shot completed; the frame is then the direction, and the painter picks the step within it. */
  progress?: number
  /** Where an arrow flies from and to, in view coordinates. */
  from?: Point, to?: Point
}
export interface SeatMotion { previous: Session['state'], fraction: number }
export interface SceneOptions { player: number, revealAll?: boolean, motion?: SeatMotion, shared?: boolean, rows?: [number, number], columns?: (y: number) => [number, number], reduceMotion?: boolean, staticCacheKey?: string }

/**
 * Original settler sequences hold twelve frames per direction in the order south-west, west,
 * north-west, north-east, east, south-east (the reference remake's movables.txt). The engine's
 * directions run north-east, east, south-east, south-west, west, north-west.
 */
const TREE_SPRITES = ['tree-0', 'tree-1', 'tree-2', 'tree-3', 'tree-4', 'tree-5', 'tree-6'] as const
const stackSpriteCache = new Map<string, string>()
function stackSprite(good: string): string {
  let key = stackSpriteCache.get(good)
  if (!key) { key = `stack:${good}`; stackSpriteCache.set(good, key) }
  return key
}
const buildingArtTable: Record<string, Record<string, Record<string, string>>> = Object.create(null)
const settlerArtTable: Record<string, Record<string, string>> = Object.create(null)
const shipArtTable: Record<string, Record<string, string>> = Object.create(null)
const carrySpriteTable: Record<string, string> = Object.create(null)
const soldierSpriteTable: Record<string, Record<string, string[]>> = Object.create(null)
const walkableMaskCache = new WeakMap<RulesProfile, Uint8Array>()

function walkableMaskOf(rules: RulesProfile): Uint8Array {
  let mask = walkableMaskCache.get(rules)
  if (!mask) {
    const t = rules.terrain
    mask = new Uint8Array(t.length)
    for (let i = 0; i < t.length; i++) if (t[i]?.walkable) mask[i] = 1
    walkableMaskCache.set(rules, mask)
  }
  return mask
}

function carrySprite(good: string): string {
  let key = carrySpriteTable[good]
  if (key === undefined) { key = `carry:${good}`; carrySpriteTable[good] = key }
  return key
}

function soldierSprite(striking: boolean, profession: string, rank: number): string {
  const mode = striking ? 'strike' : 'soldier'
  let byProf = soldierSpriteTable[mode]
  if (!byProf) { byProf = Object.create(null); soldierSpriteTable[mode] = byProf! }
  let byRank = byProf![profession]
  if (!byRank) { byRank = []; byProf![profession] = byRank }
  let hit = byRank[rank]
  if (hit === undefined) { hit = `${mode}:${profession}-${rank}`; byRank[rank] = hit }
  return hit
}

/** Sprite key of a building or site: the Romans' art is keyed by building, any other civilization's by civilization and building. */
export const buildingArt = (kind: 'building' | 'site', civilization: string, type: string): string => {
  let byCiv = buildingArtTable[kind]
  if (!byCiv) { byCiv = Object.create(null); buildingArtTable[kind] = byCiv! }
  let byType = byCiv![civilization]
  if (!byType) { byType = Object.create(null); byCiv![civilization] = byType! }
  let hit = byType![type]
  if (hit === undefined) {
    hit = civilization === 'roman' ? `${kind}:${type}` : `${kind}:${civilization}/${type}`
    byType![type] = hit
  }
  return hit
}
/** Sprite key of a settler or ship: Romans use the base key, other civilizations use `<civ>/<key>` with graceful fallback in the renderer. */
export const settlerArt = (civilization: string, key: string): string => {
  if (civilization === 'roman') return key
  let byKey = settlerArtTable[civilization]
  if (!byKey) { byKey = Object.create(null); settlerArtTable[civilization] = byKey! }
  let hit = byKey![key]
  if (hit === undefined) {
    hit = `${civilization}/${key}`
    byKey![key] = hit
  }
  return hit
}
export const shipArt = (civilization: string, kind: string): string => {
  let byKind = shipArtTable[civilization]
  if (!byKind) { byKind = Object.create(null); shipArtTable[civilization] = byKind! }
  let hit = byKind![kind]
  if (hit === undefined) {
    hit = civilization === 'roman' ? `ship:${kind}` : `ship:${civilization}/${kind}`
    byKind![kind] = hit
  }
  return hit
}
/** The original draws a stone block smaller with every cut: frame 0 is a full block of 12, frame 11 the last stone. */
export const stoneFrame = (amount: number): number => Math.max(0, Math.min(11, 12 - amount))
export const spriteDirection = (direction: number): number => (direction + 3) % 6

/** Interpolated view positions of a player's own outdoor units, for click and band hit-testing without building the full tile scene. */
export function ownUnitViews(session: Session, player: number, motion?: SeatMotion, reduceMotion = false) {
  const { state } = session, { map } = state, width = map.width, elevation = map.elevation
  const activeMotion = reduceMotion ? undefined : motion
  const previous = activeMotion?.previous
  const prevElevation = previous?.map.elevation
  const frac = activeMotion?.fraction ?? 0
  type Moving = Point & { owner: number, next: number, step: number, stepTicks: number, action?: string }
  const resolveView = (current: Moving, prior: Moving | undefined, walking: boolean, curWalking: boolean): Point => {
    const t = current.y * width + current.x
    let vx = current.x * 16 - current.y * 8
    let vy = current.y * 9 - elevation[t]! * 2
    if (curWalking && current.next >= 0 && current.stepTicks > 0) {
      const nx = current.next % width, ny = (current.next - nx) / width
      const share = current.step / current.stepTicks
      vx += ((nx * 16 - ny * 8) - vx) * share
      vy += ((ny * 9 - elevation[current.next]! * 2) - vy) * share
    }
    if (activeMotion && prevElevation && prior && prior.owner === current.owner
      && Math.abs(current.x - prior.x) <= 2 && Math.abs(current.y - prior.y) <= 2) {
      const pt = prior.y * width + prior.x
      let fx = prior.x * 16 - prior.y * 8
      let fy = prior.y * 9 - prevElevation[pt]! * 2
      if (walking && (!prior.action || prior.action === 'walking') && prior.next >= 0 && prior.stepTicks > 0) {
        const pnx = prior.next % width, pny = (prior.next - pnx) / width
        const pshare = prior.step / prior.stepTicks
        fx += ((pnx * 16 - pny * 8) - fx) * pshare
        fy += ((pny * 9 - prevElevation[prior.next]! * 2) - fy) * pshare
      }
      vx = fx + (vx - fx) * frac
      vy = fy + (vy - fy) * frac
    }
    return { x: vx, y: vy }
  }
  const soldiers: { id: number, view: Point }[] = []
  const thieves: { id: number, view: Point }[] = []
  const vehicles: { id: number, kind: 'siege' | 'ship', view: Point }[] = []
  for (const s of state.settlers.values()) {
    if (s.owner !== player || s.inside || s.aboard !== undefined || (!s.soldier && !s.thief)) continue
    const prior = activeMotion ? previous?.settlers.get(s.id) : undefined
    const validPrior = prior && !prior.inside && prior.aboard === undefined ? prior : undefined
    const view = resolveView(s, validPrior, true, s.action === 'walking')
    if (s.soldier) soldiers.push({ id: s.id, view })
    if (s.thief) thieves.push({ id: s.id, view })
  }
  const prevSiegeMap = indexByIdInto(previous?.siege, prevSiegeScratch)
  for (const eng of state.siege ?? []) {
    if (eng.owner !== player) continue
    const prior = findById(previous?.siege, prevSiegeMap, eng.id)
    vehicles.push({ id: eng.id, kind: 'siege', view: resolveView(eng, prior, true, true) })
  }
  const prevShipMap = indexByIdInto(previous?.ships, prevShipScratch)
  for (const sh of state.ships ?? []) {
    if (sh.owner !== player) continue
    const prior = findById(previous?.ships, prevShipMap, sh.id)
    vehicles.push({ id: sh.id, kind: 'ship', view: resolveView(sh, prior, true, true) })
  }
  return { soldiers, thieves, vehicles }
}

const pileSlots = new Map<number, number>()
const choppingTrees = new Map<number, number>()
const borderItemsScratch: SceneItem[] = []
const staticItemsScratch: SceneItem[] = []
const staticLayerCache = new WeakMap<Session['state'], { key: string, border: SceneItem[], static: SceneItem[], treesByTile: Map<number, SceneItem>, choppedTiles: number[] }>()
const storedByBuildingScratch = new Map<number, { good: string, amount: number }[]>()
const roofBowmenScratch = new Map<number, { sprite: string, dir: number, progress?: number }[]>()
const windowInfantryScratch = new Map<number, { civ: string, variant: number }[]>()

export function scene(session: Session, options: SceneOptions): SceneItem[] {
  const { state, rules, context } = session, { map } = state, viewer = state.players[options.player - 1]!
  const width = map.width, height = map.height
  const [yMin, yMax] = options.rows ?? [0, height - 1]
  const visible = viewer.visible, explored = viewer.explored, elevation = map.elevation, ownerArr = map.owner
  const buildingAt = context.index.buildingAt, scenery = map.scenery
  const professionRecord = context.professionRecord
  const seen = (t: number): boolean => !!options.revealAll || visible[t] === 1
  const staticCacheKey = options.staticCacheKey
  const cachedStatic = staticCacheKey ? staticLayerCache.get(state) : undefined
  const useCachedStatic = !!(cachedStatic && cachedStatic.key === staticCacheKey)
  let borderItems: SceneItem[]
  let staticItems: SceneItem[]
  if (useCachedStatic) {
    borderItems = cachedStatic!.border
    staticItems = cachedStatic!.static
  }
  else if (staticCacheKey) {
    borderItems = []
    staticItems = []
  }
  else {
    borderItemsScratch.length = 0
    staticItemsScratch.length = 0
    borderItems = borderItemsScratch
    staticItems = staticItemsScratch
  }
  const dynamicItems: SceneItem[] = []
  // Only move bodies present in the new observation. Never extrapolate an
  // order or keep a sprite on screen once its tile is hidden.
  const motion = options.reduceMotion ? undefined : options.motion
  const previous = motion?.previous
  const prevElevation = previous?.map.elevation
  const prevVisible = previous?.players[options.player - 1]?.visible
  const frac = motion?.fraction ?? 0
  type Moving = Point & { owner: number, next: number, step: number, stepTicks: number, action?: string }
  const resolveView = (current: Moving, prior: Moving | undefined, walking: boolean, curWalking: boolean): Point => {
    const t = current.y * width + current.x
    let vx = current.x * 16 - current.y * 8
    let vy = current.y * 9 - elevation[t]! * 2
    if (curWalking && current.next >= 0 && current.stepTicks > 0 && (!options.shared || visible[current.next] === 1)) {
      const nx = current.next % width, ny = (current.next - nx) / width
      const share = current.step / current.stepTicks
      vx += ((nx * 16 - ny * 8) - vx) * share
      vy += ((ny * 9 - elevation[current.next]! * 2) - vy) * share
    }
    if (motion && prevElevation && prior && prior.owner === current.owner
      && Math.abs(current.x - prior.x) <= 2 && Math.abs(current.y - prior.y) <= 2) {
      const pt = prior.y * width + prior.x
      if (prior.owner === options.player || (visible[pt] === 1 && prevVisible?.[pt] === 1)) {
        let fx = prior.x * 16 - prior.y * 8
        let fy = prior.y * 9 - prevElevation[pt]! * 2
        if (walking && (!prior.action || prior.action === 'walking') && prior.next >= 0 && prior.stepTicks > 0) {
          const pnx = prior.next % width, pny = (prior.next - pnx) / width
          const pshare = prior.step / prior.stepTicks
          fx += ((pnx * 16 - pny * 8) - fx) * pshare
          fy += ((pny * 9 - prevElevation[prior.next]! * 2) - fy) * pshare
        }
        vx = fx + (vx - fx) * frac
        vy = fy + (vy - fy) * frac
      }
    }
    return { x: vx, y: vy }
  }
  const sharedSight = options.shared ? visible : undefined
  const mem = viewer.memory
  const memObj = mem?.object, memElev = mem?.elevation, memAmt = mem?.amount, memAge = mem?.age
  const mapObj = map.object, mapObjAmt = map.objectAmount, mapObjSince = map.objectSince
  const tick = state.tick
  // Single pre-pass over settlers indexes both chopping trees and garrisoned parapet bowmen (cuts settler scans per frame by 33%).
  choppingTrees.clear()
  roofBowmenScratch.clear()
  windowInfantryScratch.clear()
  const mapSize = width * height
  for (const s of state.settlers.values()) {
    if (s.inside) {
      if (s.soldier) {
        const sRule = professionRecord[s.profession]?.soldier
        const civ = state.players[s.owner - 1]?.civilization ?? 'roman'
        if (sRule?.ranged) {
          let list = roofBowmenScratch.get(s.inside)
          if (!list) {
            list = []
            roofBowmenScratch.set(s.inside, list)
          }
          if (list.length < 6) {
            const striking = s.soldier.cooldown > 0
            const spr = settlerArt(civ, soldierSprite(striking, s.profession, s.soldier.rank))
            const progress = striking && !options.reduceMotion ? Math.max(0, Math.min(1, 1 - s.soldier.cooldown / Math.max(1, sRule.attackTicks))) : undefined
            list.push({ sprite: spr, dir: spriteDirection(s.dir), ...(progress !== undefined ? { progress } : {}) })
          }
        }
        else if (sRule) {
          let wList = windowInfantryScratch.get(s.inside)
          if (!wList) {
            wList = []
            windowInfantryScratch.set(s.inside, wList)
          }
          if (wList.length < 6) {
            const rankIdx = Math.max(0, Math.min(2, s.soldier.rank - 1))
            const variant = s.profession === 'pikeman' ? 3 + rankIdx : rankIdx
            wList.push({ civ, variant })
          }
        }
      }
      continue
    }
    if (s.action !== 'working' || s.profession !== 'woodcutter' || s.aboard !== undefined || !s.program) continue
    const curStep = s.program.steps[s.program.pc]
    if (curStep?.op !== 'work') continue
    let targetTile = Number.NaN
    const steps = s.program.steps
    for (let si = 0; si < steps.length; si++) {
      const op = steps[si]!
      if (op.op === 'do' && op.effect === 'harvest') {
        targetTile = Number(op.args?.tile)
        break
      }
    }
    if (!Number.isInteger(targetTile) || targetTile < 0 || targetTile >= mapSize) continue
    if (s.owner !== options.player && visible[targetTile] !== 1) continue
    choppingTrees.set(targetTile, Math.max(0, Math.min(1, s.step / Math.max(1, curStep.ticks))))
  }
  if (useCachedStatic && cachedStatic) {
    // Sync woodcutter chop wobble in O(active woodcutters) without re-scanning viewport tiles.
    if (cachedStatic.choppedTiles.length) {
      for (let i = 0; i < cachedStatic.choppedTiles.length; i++) {
        const treeItem = cachedStatic.treesByTile.get(cachedStatic.choppedTiles[i]!)
        if (treeItem) delete treeItem.chopProgress
      }
      cachedStatic.choppedTiles.length = 0
    }
    if (choppingTrees.size) {
      for (const [tile, cp] of choppingTrees) {
        const treeItem = cachedStatic.treesByTile.get(tile)
        if (treeItem) {
          treeItem.chopProgress = cp
          cachedStatic.choppedTiles.push(tile)
        }
      }
    }
  }
  if (!useCachedStatic) {
    const rowStart = Math.max(0, yMin), rowEnd = Math.min(height - 1, yMax)
    const revealAll = !!options.revealAll
    const rulesObjects = rules.objects
    const mapTerrain = map.terrain
    const walkableMask = walkableMaskOf(rules)
    const columnsFn = options.columns
    const maxW = width - 1, maxH = height - 1
    const aligned4 = (width & 3) === 0
    const expWords = !revealAll && aligned4 ? wordsOf(explored) : null
    const ownWords = aligned4 ? wordsOf(ownerArr) : null
    const objWords = aligned4 ? wordsOf(mapObj) : null
    const memObjWords = aligned4 && memObj ? wordsOf(memObj) : null
    const visWords = aligned4 ? wordsOf(visible) : null
    const rowWords = width >> 2
    const noScenery = !scenery
    for (let y = rowStart; y <= rowEnd; y++) {
    let colStart = 0, colEnd = maxW
    if (columnsFn) {
      const range = columnsFn(y)
      colStart = range[0] > 0 ? range[0] : 0
      colEnd = range[1] < maxW ? range[1] : maxW
    }
    const rowOffset = y * width
    const innerY = y > 0 && y < maxH
    const baseY9 = y * 9
    for (let x = colStart; x <= colEnd; x++) {
      if (aligned4 && (x & 3) === 0 && x + 3 <= colEnd) {
        const wi = (rowOffset + x) >> 2
        if (expWords && expWords[wi] === 0) {
          x += 3
          continue
        }
        if (noScenery && objWords![wi] === 0) {
          const ow = ownWords![wi]!
          if (ow === 0 && (!memObjWords || memObjWords[wi] === 0)) {
            x += 3
            continue
          }
          if (revealAll || visWords![wi] === 0x01010101) {
            if (ow === 0) {
              x += 3
              continue
            }
            // Fast interior-territory skip: if all 4 tiles and their 6-neighbor envelope share the exact same owner,
            // none of the 4 tiles can be a border post and objWords[wi] === 0 guarantees no trees/stones/crops.
            if (!sharedSight && innerY && x > 0 && x + 4 < width
              && (ow === 0x01010101 || ow === 0x02020202 || ow === 0x03030303 || ow === 0x04040404)
              && ownWords![wi - rowWords] === ow && ownWords![wi + rowWords] === ow) {
              const ownerByte = ow & 0xFF
              const t0 = rowOffset + x
              if (ownerArr[t0 - 1] === ownerByte && ownerArr[t0 + 4] === ownerByte
                && ownerArr[t0 - width - 1] === ownerByte && ownerArr[t0 + width + 4] === ownerByte) {
                x += 3
                continue
              }
            }
          }
        }
      }
      const t = rowOffset + x
      if (!revealAll && !explored[t]) continue
      const isSeen = revealAll || visible[t] === 1
      const owner = ownerArr[t]!
      if (isSeen && owner === 0 && mapObj[t] === 0 && noScenery) continue
      if (isSeen && owner !== 0 && walkableMask[mapTerrain[t]!] === 1) {
        let isBorder = false
        if (!sharedSight && innerY && x > 0 && x < maxW) {
          isBorder = (ownerArr[t - 1] !== owner && walkableMask[mapTerrain[t - 1]!] === 1)
            || (ownerArr[t + 1] !== owner && walkableMask[mapTerrain[t + 1]!] === 1)
            || (ownerArr[t - width] !== owner && walkableMask[mapTerrain[t - width]!] === 1)
            || (ownerArr[t + width] !== owner && walkableMask[mapTerrain[t + width]!] === 1)
            || (ownerArr[t - width - 1] !== owner && walkableMask[mapTerrain[t - width - 1]!] === 1)
            || (ownerArr[t + width + 1] !== owner && walkableMask[mapTerrain[t + width + 1]!] === 1)
        }
        else {
          isBorder = borderPostAt(map, rules, t, sharedSight)
        }
        if (isBorder) {
          // getZ(-0.1, y), with z_per_y = 1/(mapHeight*100),
          // places these behind every ordinary map object, not inside terrain.
          borderItems.push({ kind: 'border', sprite: borderPostImage.key, frame: 0, view: { x: x * 16 - y * 8, y: baseY9 - elevation[t]! * 2 }, depth: y - height * 10, tile: t, entity: t, owner })
        }
      }
      const useMem = !isSeen && mem !== undefined
      const object = useMem ? memObj![t]! : mapObj[t]!
      if (object === 0) {
        // Scenery from an original map is drawn where the land is known and nothing stands on it.
        const sceneryCode = scenery ? scenery[t]! : 0
        if (sceneryCode !== 0 && (!options.shared || isSeen) && !buildingAt[t]) {
          const art = originalScenery(sceneryCode)
          if (art) staticItems.push({ kind: 'scenery', sprite: art.sprite, frame: art.frame, view: { x: x * 16 - y * 8, y: baseY9 - (useMem ? memElev![t]! : elevation[t]!) * 2 }, depth: y, tile: t, entity: t, owner: 0 })
        }
        continue
      }
      const rule = rulesObjects[object - 1]!
      const view = { x: x * 16 - y * 8, y: baseY9 - (useMem ? memElev![t]! : elevation[t]!) * 2 }
      if (rule.id === 'tree') {
        const variety = (((x * 73856093) ^ (y * 19349663)) >>> 0) % 7
        const item: SceneItem = { view, depth: y, tile: t, entity: t, owner: 0, kind: 'tree', sprite: TREE_SPRITES[variety]!, frame: 0 }
        if (choppingTrees.size && isSeen) {
          const cp = choppingTrees.get(t)
          if (cp !== undefined) item.chopProgress = cp
        }
        staticItems.push(item)
      }
      else if (rule.id === 'stone') {
        const amount = useMem ? memAmt![t]! : mapObjAmt[t]!
        staticItems.push({ view, depth: y, tile: t, entity: t, owner: 0, kind: 'stone', sprite: 'stone-deposit', frame: stoneFrame(amount), amount })
      }
      else if (rule.id === 'ripe-grain') {
        staticItems.push({ view, depth: y, tile: t, entity: t, owner: 0, kind: 'crop', sprite: 'crop', frame: 7 })
      }
      else if (rule.id === 'ripe-vine') {
        staticItems.push({ view, depth: y, tile: t, entity: t, owner: 0, kind: 'crop', sprite: 'vine', frame: 3 })
      }
      else if (rule.id === 'ripe-rice') {
        staticItems.push({ view, depth: y, tile: t, entity: t, owner: 0, kind: 'crop', sprite: 'vfx:rice', frame: 5 })
      }
      else {
        const age = useMem ? memAge![t]! : Math.max(0, tick - mapObjSince[t]!)
        const growth = rule.grows ? Math.min(0.999, age / rule.grows.ticks) : 1
        // The painter maps growth onto however many sapling frames the atlas holds.
        if (rule.id === 'sapling') staticItems.push({ view, depth: y, tile: t, entity: t, owner: 0, kind: 'sapling', sprite: 'sapling', frame: 0, growth })
        else if (rule.id === 'field') staticItems.push({ view, depth: y, tile: t, entity: t, owner: 0, kind: 'crop', sprite: 'crop', frame: Math.floor(growth * 7) })
        else if (rule.id === 'vine') staticItems.push({ view, depth: y, tile: t, entity: t, owner: 0, kind: 'crop', sprite: 'vine', frame: Math.floor(growth * 3) })
        else if (rule.id === 'rice-field') staticItems.push({ view, depth: y, tile: t, entity: t, owner: 0, kind: 'crop', sprite: 'vfx:rice', frame: Math.floor(growth * 5) })
      }
    }
    }
    if (staticCacheKey) {
      const treesByTile = new Map<number, SceneItem>()
      const choppedTiles: number[] = []
      for (let i = 0; i < staticItems.length; i++) {
        const item = staticItems[i]!
        if (item.kind === 'tree') {
          treesByTile.set(item.tile, item)
          if (item.chopProgress !== undefined) choppedTiles.push(item.tile)
        }
      }
      staticLayerCache.set(state, { key: staticCacheKey, border: borderItems, static: staticItems, treesByTile, choppedTiles })
    }
  }
  const items = dynamicItems
  pileSlots.clear()
  const pushStack = (st: { id: number, tile: number, owner: number, good: string, amount: number, elevation?: number }): void => {
    if (st.amount < 1) return
    const x = st.tile % width, y = (st.tile - x) / width
    if (y < yMin || y > yMax) return
    // Piles lie on their own tiles; several piles waiting at one door fan out beside it.
    const slot = pileSlots.get(st.tile) ?? 0
    pileSlots.set(st.tile, slot + 1)
    const bx = x * 16 - y * 8
    const by = y * 9 - (st.elevation !== undefined ? st.elevation : elevation[st.tile]!) * 2
    const view = slot ? { x: bx + 10 + ((slot - 1) % 3) * 9, y: by + Math.floor((slot - 1) / 3) * 6 - 2 } : { x: bx, y: by }
    items.push({ kind: 'pile', sprite: stackSprite(st.good), frame: Math.min(8, st.amount) - 1, view, depth: y, tile: st.tile, entity: st.id, owner: st.owner, good: st.good, amount: st.amount })
  }
  const tileMin = yMin * width, tileMax = (yMax + 1) * width - 1
  storedByBuildingScratch.clear()
  for (const st of state.stacks.values()) {
    if (st.amount < 1) continue
    if (st.role === 'storage' && st.building > 0) {
      let bays = storedByBuildingScratch.get(st.building)
      if (!bays) {
        bays = []
        storedByBuildingScratch.set(st.building, bays)
      }
      if (bays.length < 6) bays.push({ good: st.good, amount: st.amount })
    }
    if (st.tile < tileMin || st.tile > tileMax) continue
    if (seen(st.tile) || (!viewer.memory && st.owner === options.player)) pushStack(st)
  }
  if (viewer.memory) for (const st of viewer.memory.stacks) pushStack(st)

  const buildingRecord = context.buildingRecord
  const civilization = (owner: number): string => state.players[owner - 1]?.civilization ?? 'roman'
  const pushBuilding = (b: { id: number, owner: number, type: string, x: number, y: number, phase: string, workRemaining: number, elevation?: number, suspended?: boolean, cycle?: number, health?: number }, remembered: boolean): void => {
    if (b.y < yMin - 10 || b.y > yMax + 10) return
    const rule = buildingRecord[b.type]!
    if (!remembered && b.owner !== options.player) {
      let anySeen = false
      const fp = rule.footprint
      for (let i = 0; i < fp.length; i++) if (visible[(b.y + fp[i]![1]) * width + b.x + fp[i]![0]] === 1) { anySeen = true; break }
      if (!anySeen) return
    }
    const view = toView(b.x, b.y, remembered ? b.elevation! : elevation[b.y * width + b.x]!)
    const suspended = !remembered && b.owner === options.player && !!b.suspended
    if (b.phase === 'active') {
      const working = !remembered && !b.suspended && ((b.cycle ?? 0) > 0 || !!(b as { shipQueue?: unknown[] }).shipQueue?.length || ((b as { siegeQueue?: number }).siegeQueue ?? 0) > 0) && SMOKY_BUILDINGS.has(b.type)
      const stalled = !remembered && b.owner === options.player && !b.suspended && !!(b as { shortage?: string | null }).shortage
      const productivity: SceneItem['productivity'] = !remembered && b.owner === options.player && !b.suspended
        ? (stalled ? 'stalled' : ((b.cycle ?? 0) > 0 || !rule.workflow ? 'active' : 'waiting'))
        : undefined
      const health = !remembered && b.health !== undefined ? Math.max(0, Math.min(1, b.health / maxBuildingHealth(context, b as Parameters<typeof maxBuildingHealth>[1]))) : undefined
      const shipQueue = (b as { shipQueue?: ('ferry' | 'cargo')[] }).shipQueue
      const shipBuild = !remembered && rule.shipyard && shipQueue?.length && (b.cycle ?? 0) > 0
        ? { kind: shipQueue[0]!, progress: Math.max(0.08, Math.min(1, 1 - (b.cycle ?? 0) / Math.max(1, rule.shipyard.buildWork))) }
        : undefined
      const roofBowmen = !remembered && rule.garrison && roofBowmenScratch.size > 0 ? roofBowmenScratch.get(b.id) : undefined
      const windowInfantry = !remembered && rule.garrison && windowInfantryScratch.size > 0 ? windowInfantryScratch.get(b.id) : undefined
      const storedGoods = !remembered && (b.type === 'storage' || b.type === 'marketplace') && storedByBuildingScratch.size > 0 ? storedByBuildingScratch.get(b.id) : undefined
      const bItem: SceneItem = { kind: 'building', sprite: buildingArt('building', civilization(b.owner), b.type), frame: 0, view, depth: b.y, tile: b.y * width + b.x, entity: b.id, owner: b.owner, phase: b.phase, suspended }
      if (working) bItem.working = true
      if (stalled) bItem.stalled = true
      if (productivity) bItem.productivity = productivity
      if (health !== undefined) bItem.health = health
      if (shipBuild) bItem.shipBuild = shipBuild
      if (roofBowmen?.length) bItem.roofBowmen = roofBowmen
      if (windowInfantry?.length) bItem.windowInfantry = windowInfantry
      if (storedGoods?.length) bItem.storedGoods = storedGoods
      items.push(bItem)
    }
    else {
      let reveal = 0
      if (b.phase === 'building') {
        let total = 0
        for (const k in rule.cost) total += rule.cost[k]!
        reveal = (total - b.workRemaining) / (total || 1)
      }
      else if (b.phase === 'leveling') {
        const rem = (b as { levelRemaining?: number }).levelRemaining ?? 0
        reveal = rem <= 0 ? 1 : Math.max(0.08, 1 / (1 + rem * 0.14))
      }
      const siteWorkers = (b as { workers?: number[] }).workers
      let diggers = 0
      let builders = 0
      let activeCrew = 0
      if (!remembered && siteWorkers?.length) {
        for (let i = 0; i < siteWorkers.length; i++) {
          const w = state.settlers.get(siteWorkers[i]!)
          if (!w) continue
          if (w.profession === 'digger') diggers++
          else if (w.profession === 'builder') builders++
          if (w.action === 'working' && w.program) {
            const steps = w.program.steps
            for (let si = 0; si < steps.length; si++) {
              const op = steps[si]!
              if (op.op === 'do' && (op.effect === 'build' || op.effect === 'level')) {
                activeCrew++
                break
              }
            }
          }
        }
      }
      const working = !remembered && !b.suspended && activeCrew > 0
      const sItem: SceneItem = { kind: 'site', sprite: buildingArt('site', civilization(b.owner), b.type), frame: 0, view, depth: b.y + 1, tile: b.y * width + b.x, entity: b.id, owner: b.owner, phase: b.phase, reveal, suspended }
      if (working) sItem.working = true
      if (diggers) sItem.diggers = diggers
      if (builders) sItem.builders = builders
      items.push(sItem)
    }
  }
  for (const b of state.buildings.values()) pushBuilding(b, false)
  if (viewer.memory) for (const b of viewer.memory.buildings) pushBuilding(b, true)

  const priestProfession = rules.religion?.priest
  for (const s of state.settlers.values()) {
    if (s.inside || s.aboard !== undefined) continue
    if (s.y < yMin - 1 || s.y > yMax + 1) continue
    const t = s.y * width + s.x
    if (s.owner !== options.player && !seen(t)) continue
    const walking = s.action === 'walking' && s.next >= 0
    const step = walking && s.stepTicks ? s.step / s.stepTicks : 0
    const prior = motion ? previous?.settlers.get(s.id) : undefined
    const validPrior = prior && !prior.inside && prior.aboard === undefined ? prior : undefined
    const view = resolveView(s, validPrior, true, walking)
    let stride = step
    if (validPrior && walking && validPrior.action === 'walking' && validPrior.stepTicks && validPrior.next >= 0) {
      const start = validPrior.step / validPrior.stepTicks
      stride = start + (step - start + (step < start ? 1 : 0)) * frac
    }
    let frame = spriteDirection(s.dir) * 12 + (walking && !options.reduceMotion ? 1 + Math.floor(stride * 11) % 11 : 0)
    let workProgress: number | undefined
    if (!walking && s.action === 'working' && !s.soldier && s.program) {
      const workStep = s.program.steps[s.program.pc]
      let siteIdleWait = false
      if (s.profession === 'builder' || s.profession === 'digger') {
        siteIdleWait = true
        const steps = s.program.steps
        for (let si = 0; si < steps.length; si++) {
          const op = steps[si]!
          if (op.op === 'do' && (op.effect === 'build' || op.effect === 'level')) { siteIdleWait = false; break }
        }
      }
      if (workStep?.op === 'work' && workStep.ticks > 0 && !siteIdleWait) {
        workProgress = Math.max(0, Math.min(1, s.step / workStep.ticks))
        if (!options.reduceMotion) {
          frame = spriteDirection(s.dir) * 12 + (1 + Math.floor(s.step / 3) % 11)
        }
      }
    }
    // Soldiers wear their rank's original sequence; health is shown as a share of the rank's maximum.
    const soldier = s.soldier ? professionRecord[s.profession]?.soldier : undefined
    // A soldier between blows plays its rank's strike sequence; its direction faces the target.
    const striking = !!soldier && s.action === 'working' && s.soldier!.cooldown > 0
    const civ = civilization(s.owner)
    const baseSprite = soldier ? soldierSprite(striking, s.profession, s.soldier!.rank) : s.cargo ? carrySprite(s.cargo) : s.profession === priestProfession ? 'priest' : s.profession === 'geologist' ? 'geologist' : 'worker'
    let sprite = baseSprite === 'geologist'
      ? (civ === 'egyptian' || civ === 'asian' ? `${civ}/geologist` : 'geologist')
      : settlerArt(civ, baseSprite)
    if (!s.cargo && s.profession === 'geologist' && s.action === 'working' && s.program?.kind === 'duty') {
      const work = s.program.steps[s.program.pc]
      if (work?.op === 'work') {
        const share = options.reduceMotion ? 0 : (s.step - 1) / Math.max(1, work.ticks - 1)
        if (civ === 'amazon' || civ === 'egyptian' || civ === 'asian') {
          sprite = `${civ}/specialist:geologist:work`
          frame = Math.min(30, Math.max(0, Math.floor(share * 31)))
        }
        else {
          const image = geologistSurveyImage(share)
          sprite = image.sprite; frame = image.frame
        }
      }
    }
    let aura: SceneItem['aura']
    let statusBadge: SceneItem['statusBadge']
    if (s.effects?.length) {
      for (let ei = 0; ei < s.effects.length; ei++) {
        const eff = s.effects[ei]!
        if (eff.until <= tick) continue
        if (eff.kind === 'frozen') { aura = 'frozen'; statusBadge = 'frozen'; break }
        if (eff.kind === 'fear' || eff.kind === 'no-arrows') { aura = 'curse'; statusBadge = eff.kind }
        else if (!aura) { aura = 'bless'; statusBadge = eff.kind }
      }
    }
    const exposed = s.thief && (s.owner === options.player || s.thief.uncovered.includes(options.player))
    const body: SceneItem = { kind: 'settler', sprite, frame: striking ? spriteDirection(s.dir) : frame, view, depth: s.y, tile: t, entity: s.id, owner: s.owner, action: s.action }
    if (striking) body.progress = 1 - s.soldier!.cooldown / soldier!.attackTicks
    if (workProgress !== undefined) { body.workProgress = workProgress; body.profession = s.profession }
    else if (!soldier && !s.cargo && s.profession !== 'carrier' && s.profession !== priestProfession && s.profession !== 'geologist') {
      body.profession = s.profession
    }
    if (s.cargo) body.good = s.cargo
    if (aura) body.aura = aura
    if (statusBadge) body.statusBadge = statusBadge
    if (exposed) body.health = s.thief!.health / rules.thieves!.health
    if (soldier) { body.rank = s.soldier!.rank; body.health = s.soldier!.health / soldier.health[s.soldier!.rank - 1]! }
    // The reference adds 20*z_per_y to fragment depth. Its ortho projection
    // maps Z with factor -1/2, placing a shadow 40 map rows behind its body.
    // A separate ordered layer preserves occlusion even on steep terrain.
    const shItem: SceneItem = { kind: 'shadow', sprite: body.sprite, frame: body.frame, view: body.view, depth: s.y - SHADOW_ROW_OFFSET, tile: t, entity: s.id, owner: s.owner }
    if (body.progress !== undefined) shItem.progress = body.progress
    if (body.action !== undefined) shItem.action = body.action
    if (body.workProgress !== undefined) shItem.workProgress = body.workProgress
    if (body.profession !== undefined) shItem.profession = body.profession
    items.push(shItem, body)
  }
  const prevSiegeMap = state.siege?.length ? indexByIdInto(previous?.siege, prevSiegeScratch) : null
  for (const eng of state.siege ?? []) {
    if (eng.y < yMin - 1 || eng.y > yMax + 1) continue
    const t = eng.y * width + eng.x
    if (eng.owner !== options.player && !seen(t)) continue
    const prior = findById(previous?.siege, prevSiegeMap, eng.id)
    const view = resolveView(eng, prior, true, true)
    const sRule = siegeRuleFor(context, eng.kind)
    const fireProgress = eng.cooldown > 0 ? Math.max(0, Math.min(1, 1 - eng.cooldown / Math.max(1, sRule?.reloadTicks ?? 60))) : undefined
    const engItem: SceneItem = { kind: 'siege', sprite: `siege:${eng.kind}`, frame: spriteDirection(eng.dir), view, depth: eng.y, tile: t, entity: eng.id, owner: eng.owner, health: Math.max(0, Math.min(1, eng.health / (sRule?.health ?? 100))), ammo: eng.ammo, variant: eng.kind }
    if (fireProgress !== undefined) engItem.progress = fireProgress
    if (eng.next >= 0) engItem.moving = true
    items.push(engItem)
  }
  const shipMaxHealth = rules.buildings.find(b => b.shipyard)?.shipyard?.health ?? 200
  const prevShipMap = state.ships?.length ? indexByIdInto(previous?.ships, prevShipScratch) : null
  for (const sh of state.ships ?? []) {
    if (sh.y < yMin - 2 || sh.y > yMax + 2) continue
    const t = sh.y * width + sh.x
    if (sh.owner !== options.player && !seen(t)) continue
    const prior = findById(previous?.ships, prevShipMap, sh.id)
    const view = resolveView(sh, prior, true, true)
    const cargoCount = sh.cargo.length
    let deckUnits: string[] | undefined
    if (sh.kind === 'ferry' && sh.passengers.length > 0) {
      deckUnits = []
      const lim = Math.min(7, sh.passengers.length)
      for (let pi = 0; pi < lim; pi++) {
        const ps = state.settlers.get(sh.passengers[pi]!)
        if (!ps) continue
        const pCiv = civilization(ps.owner)
        deckUnits.push(settlerArt(pCiv, ps.soldier ? soldierSprite(false, ps.profession, ps.soldier.rank) : ps.profession))
      }
    }
    let deckCargo: { good: string, count: number }[] | undefined
    if (sh.kind === 'cargo' && cargoCount > 0) {
      deckCargo = []
      for (let ci = 0; ci < cargoCount; ci++) {
        const g = sh.cargo[ci]!.good
        const existing = deckCargo.find(slot => slot.good === g && slot.count < 8)
        if (existing) existing.count++
        else if (deckCargo.length < 3) deckCargo.push({ good: g, count: 1 })
      }
    }
    const shipItem: SceneItem = { kind: 'ship', sprite: shipArt(civilization(sh.owner), sh.kind), frame: spriteDirection(sh.dir), view, depth: sh.y, tile: t, entity: sh.id, owner: sh.owner, action: sh.next >= 0 ? 'sailing' : 'idle', health: Math.max(0, Math.min(1, sh.health / shipMaxHealth)), variant: sh.kind }
    if (sh.owner === options.player) { shipItem.passengers = sh.passengers.length; shipItem.cargoCount = cargoCount }
    if (deckUnits?.length) shipItem.deckUnits = deckUnits
    if (deckCargo?.length) shipItem.deckCargo = deckCargo
    items.push(shipItem)
  }
  const prevDonkeyMap = state.donkeys?.length ? indexByIdInto(previous?.donkeys, prevDonkeyScratch) : null
  for (const d of state.donkeys ?? []) {
    if (d.y < yMin - 1 || d.y > yMax + 1) continue
    const t = d.y * width + d.x
    if (d.owner !== options.player && !seen(t)) continue
    const prior = findById(previous?.donkeys, prevDonkeyMap, d.id)
    const view = resolveView(d, prior, true, true)
    const dItem: SceneItem = { kind: 'donkey', sprite: 'donkey', frame: spriteDirection(d.dir), view, depth: d.y, tile: t, entity: d.id, owner: d.owner }
    if (d.cargo) dItem.good = d.cargo
    items.push(dItem)
  }
  for (const p of state.projectiles ?? []) {
    // Shared projections may not give away the other endpoint in the fog.
    if (options.shared ? !seen(p.from) || !seen(p.to) : !seen(p.from) && !seen(p.to)) continue
    const at = (t: number): Point => toView(t % width, Math.floor(t / width), elevation[t]!)
    const time = motion ? motion.previous.tick + (state.tick - motion.previous.tick) * motion.fraction : state.tick
    const from = at(p.from), to = at(p.to), share = Math.min(1, Math.max(0, (time - p.fired) / Math.max(1, p.arrives - p.fired)))
    const image = arrowImage({ x: p.from % width, y: Math.floor(p.from / width) }, { x: p.to % width, y: Math.floor(p.to / width) }, share)
    const lift = p.kind === 'boulder' || p.kind === 'cannonball' ? arrowLift(share) * 1.65 : p.kind === 'wave' ? 6 : arrowLift(share)
    const view = { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share - lift }
    const body: SceneItem = { kind: 'arrow', ...image, view, depth: Math.floor(p.from / width) + (Math.floor(p.to / width) - Math.floor(p.from / width)) * share, tile: p.from, entity: p.id, owner: p.owner, from, to, ...(p.kind ? { variant: p.kind } : {}) }
    items.push({ kind: 'shadow', ...image, view, depth: body.depth - SHADOW_ROW_OFFSET, tile: p.from, entity: p.id, owner: p.owner }, body)
  }
  if (state.eyes?.length) {
    const total = magicEyeSecondsOf(rules) * rules.tickRate
    const denom = Math.max(1, total)
    for (const eye of state.eyes) {
      if (eye.until <= tick || eye.player !== options.player) continue
      const x = eye.tile % width, y = (eye.tile - x) / width
      if (y < yMin - 2 || y > yMax + 2) continue
      items.push({ kind: 'effect', sprite: 'effect:eye', frame: 0, view: toView(x, y, elevation[eye.tile]!), depth: y + 0.5, tile: eye.tile, entity: eye.tile, owner: eye.player, variant: 'magic-eye', progress: Math.max(0, Math.min(1, (eye.until - tick) / denom)) })
    }
  }
  const pushSign = (sign: { tile: number, good: string | null, amount: number, elevation?: number }): void => {
    const x = sign.tile % width, y = (sign.tile - x) / width
    const view = toView(x, y, sign.elevation !== undefined ? sign.elevation : elevation[sign.tile]!)
    items.push({ kind: 'sign', ...surveyMarker(sign.good ?? undefined, sign.amount), view, depth: y, tile: sign.tile, entity: sign.tile, owner: options.player, ...(sign.good ? { good: sign.good } : {}), amount: sign.amount })
  }
  for (const sign of viewer.signs) if (sign.until > state.tick && (!viewer.memory || seen(sign.tile))) pushSign(sign)
  if (viewer.memory) for (const sign of viewer.memory.signs) pushSign(sign)
  // Static tile items and border items are already emitted in exact ascending
  // (depth, tile) scan order, so sort dynamic entities only if out of order and merge linearly.
  if (dynamicItems.length > 1) {
    let unsorted = false
    for (let i = 1; i < dynamicItems.length; i++) {
      if (compareSceneItems(dynamicItems[i - 1]!, dynamicItems[i]!) > 0) { unsorted = true; break }
    }
    if (unsorted) dynamicItems.sort(compareSceneItems)
  }
  const bLen = borderItems.length, sLen = staticItems.length, dLen = dynamicItems.length
  if (bLen === 0 && sLen === 0) return dynamicItems
  const merged = new Array<SceneItem>(bLen + sLen + dLen)
  let out = 0, si = 0, di = 0
  if (bLen > 0) {
    // Border depth is y - height * 10; when map height > 4 it precedes all shadows (y - 40) and static items.
    if (dLen === 0 || borderItems[bLen - 1]!.depth < dynamicItems[0]!.depth) {
      for (let bi = 0; bi < bLen; bi++) merged[out++] = borderItems[bi]!
    }
    else {
      // Tiny test maps (height <= 4): fold borders into dynamicItems so exact sort order holds.
      for (let bi = 0; bi < bLen; bi++) dynamicItems.push(borderItems[bi]!)
      dynamicItems.sort(compareSceneItems)
      const totalD = dynamicItems.length
      while (si < sLen && di < totalD) {
        merged[out++] = compareSceneItems(staticItems[si]!, dynamicItems[di]!) <= 0 ? staticItems[si++]! : dynamicItems[di++]!
      }
      while (si < sLen) merged[out++] = staticItems[si++]!
      while (di < totalD) merged[out++] = dynamicItems[di++]!
      if (!staticCacheKey) { borderItemsScratch.length = 0; staticItemsScratch.length = 0 }
      return merged
    }
  }
  while (si < sLen && di < dLen) {
    const s = staticItems[si]!, d = dynamicItems[di]!
    const diff = s.depth - d.depth || s.tile - d.tile || (d.kind === 'settler' ? -1 : s.entity - d.entity)
    merged[out++] = diff <= 0 ? staticItems[si++]! : dynamicItems[di++]!
  }
  while (si < sLen) merged[out++] = staticItems[si++]!
  while (di < dLen) merged[out++] = dynamicItems[di++]!
  if (!staticCacheKey) { borderItemsScratch.length = 0; staticItemsScratch.length = 0 }
  return merged
}

function compareSceneItems(a: SceneItem, b: SceneItem): number {
  const dd = a.depth - b.depth
  if (dd !== 0) return dd
  const dt = a.tile - b.tile
  if (dt !== 0) return dt
  const dk = (a.kind === 'settler' ? 1 : 0) - (b.kind === 'settler' ? 1 : 0)
  return dk !== 0 ? dk : a.entity - b.entity
}
