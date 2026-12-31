import type { Point } from './geometry'
import type { RulesProfile, Workflow } from './rules'
import type { PlayerView, Session } from './session'
import type { State } from './state'
import { inside } from './geometry'
import { harvestableSite } from './production'

const workflowCache = new WeakMap<RulesProfile, Map<string, Workflow>>()
function workflowOf(rules: RulesProfile, type: string): Workflow | undefined {
  let map = workflowCache.get(rules)
  if (!map) {
    map = new Map()
    for (let i = 0; i < rules.buildings.length; i++) {
      const b = rules.buildings[i]!
      map.set(b.id, b.workflow)
    }
    workflowCache.set(rules, map)
  }
  return map.get(type)
}

interface OwnerBoundsCache {
  tick: number
  navigation: number
  buildings: number
  /** Flat [minX, maxX, minY, maxY] per 1-indexed player slot (stride 4). */
  bounds: Int32Array
}
const ownerBoundsCache = new WeakMap<State, OwnerBoundsCache>()
const ownerWordsCache = new WeakMap<Uint8Array, Uint32Array | null>()

function ownerWordsOf(owner: Uint8Array): Uint32Array | null {
  let hit = ownerWordsCache.get(owner)
  if (hit === undefined) {
    hit = (owner.byteOffset & 3) === 0 && (owner.byteLength & 3) === 0
      ? new Uint32Array(owner.buffer, owner.byteOffset, owner.byteLength >>> 2)
      : null
    ownerWordsCache.set(owner, hit)
  }
  return hit
}

function ownerBoundsFor(state: State): Int32Array {
  const { map, tick, navigation, buildings, players } = state
  const needLen = (players.length + 1) * 4
  let entry = ownerBoundsCache.get(state)
  if (entry && entry.tick === tick && entry.navigation === navigation && entry.buildings === buildings.size && entry.bounds.length >= needLen) {
    return entry.bounds
  }
  const bounds = entry && entry.bounds.length >= needLen ? entry.bounds : new Int32Array(needLen)
  const { width, height, owner } = map
  for (let p = 0; p <= players.length; p++) {
    const o = p * 4
    bounds[o] = width
    bounds[o + 1] = -1
    bounds[o + 2] = height
    bounds[o + 3] = -1
  }
  const words = (width & 3) === 0 ? ownerWordsOf(owner) : null
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      if (words && (x & 3) === 0) {
        const wi = (row + x) >>> 2
        if (words[wi] === 0) { x += 3; continue }
      }
      const p = owner[row + x]!
      if (p === 0 || p > players.length) continue
      const o = p * 4
      if (x < bounds[o]!) bounds[o] = x
      if (x > bounds[o + 1]!) bounds[o + 1] = x
      if (y < bounds[o + 2]!) bounds[o + 2] = y
      if (y > bounds[o + 3]!) bounds[o + 3] = y
    }
  }
  if (!entry) {
    entry = { tick, navigation, buildings: buildings.size, bounds }
    ownerBoundsCache.set(state, entry)
  }
  else {
    entry.tick = tick
    entry.navigation = navigation
    entry.buildings = buildings.size
    entry.bounds = bounds
  }
  return bounds
}

interface WalkedStampCache {
  tick: number
  settlersSize: number
  nextId: number
  epoch: number
  hasAny: boolean
  stamps: Uint32Array
}
const walkedStampCache = new WeakMap<State, WalkedStampCache>()

function walkedStampsFor(state: State): WalkedStampCache {
  const { map, tick, settlers, nextId } = state
  const size = map.width * map.height
  let entry = walkedStampCache.get(state)
  if (entry && entry.tick === tick && entry.settlersSize === settlers.size && entry.nextId === nextId && entry.stamps.length >= size) {
    return entry
  }
  const stamps = entry && entry.stamps.length >= size ? entry.stamps : new Uint32Array(size)
  let epoch = entry ? entry.epoch + 1 : 1
  if (epoch === 0xFFFFFFFF) { stamps.fill(0); epoch = 1 }
  let hasAny = false
  const width = map.width
  for (const settler of settlers.values()) {
    if (settler.inside || (settler.next < 0 && !settler.path.length)) continue
    hasAny = true
    stamps[settler.y * width + settler.x] = epoch
    if (settler.next >= 0) stamps[settler.next] = epoch
    const path = settler.path
    for (let i = 0; i < path.length; i++) stamps[path[i]!] = epoch
  }
  if (!entry) {
    entry = { tick, settlersSize: settlers.size, nextId, epoch, hasAny, stamps }
    walkedStampCache.set(state, entry)
  }
  else {
    entry.tick = tick
    entry.settlersSize = settlers.size
    entry.nextId = nextId
    entry.epoch = epoch
    entry.hasAny = hasAny
    entry.stamps = stamps
  }
  return entry
}

/** A mine's fixed extraction radius, forecast from this player's live survey signs only. */
export function surveyedMineForecast(view: Pick<PlayerView, 'player' | 'width' | 'height' | 'tick' | 'signs' | 'owner' | 'explored'>, rules: RulesProfile, type: string): (site: Point) => boolean {
  const work = workflowOf(rules, type)
  if (work?.kind !== 'extract' || !work.food) return () => false
  // Capture matching knowledge once per search, rather than scanning all signs
  // again for every candidate in a large or densely surveyed settlement.
  const deposits = new Set<number>()
  for (let i = 0; i < view.signs.length; i++) {
    const sign = view.signs[i]!
    if (sign.good === work.resource && sign.amount > 0 && sign.until > view.tick
      && view.owner[sign.tile] === view.player && view.explored[sign.tile] === 1) deposits.add(sign.tile)
  }
  if (!deposits.size) return () => false
  const { width, height } = view, radius = work.radius
  return site => {
    if (!inside(view, site.x, site.y)) return false
    const cx = site.x, cy = site.y
    const y0 = Math.max(0, cy - radius), y1 = Math.min(height - 1, cy + radius)
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy, row = y * width
      const x0 = Math.max(0, cx + (dy >= 0 ? dy - radius : -radius))
      const x1 = Math.min(width - 1, cx + (dy >= 0 ? radius : radius + dy))
      for (let x = x0; x <= x1; x++) if (deposits.has(row + x)) return true
    }
    return false
  }
}

/**
 * Prefer known resources, then legal ground, in the keyboard control's nearest-ring order.
 * A site on the way of a settler who is already walking is passed over while a clear one
 * exists: it is legal now, but an order placed there is refused once he steps onto it,
 * which an online match decides a turn or two after the player chose.
 */
export function findBuildingSite(session: Session, player: number, type: string, origin: Point, prefer?: (site: Point) => boolean): Point | null {
  const map = session.state.map, { width, height } = map
  const rule = session.context.building.get(type)
  if (!Number.isInteger(origin.x) || !Number.isInteger(origin.y) || !inside(map, origin.x, origin.y) || !rule) return null
  const bounds = ownerBoundsFor(session.state)
  const bo = player * 4
  const minX = bounds[bo]!, maxX = bounds[bo + 1]!, minY = bounds[bo + 2]!, maxY = bounds[bo + 3]!
  if (minX > maxX || minY > maxY) return null
  const playerState = session.state.players[player - 1]
  const known = playerState?.explored
  const mine = rule.workflow.kind === 'extract' && !!rule.workflow.food
  const forecast = mine && known && playerState
    ? surveyedMineForecast({ player, width, height, tick: session.state.tick, signs: playerState.signs, owner: map.owner, explored: known }, session.rules, type)
    : null
  // Every tile a walking settler stands on, is entering or still has ahead of him (cached per tick).
  const walked = walkedStampsFor(session.state)
  const walkedStamps = walked.stamps, walkedEpoch = walked.epoch, hasWalked = walked.hasAny
  const fp = rule.footprint
  const clear = (x: number, y: number): boolean => {
    if (!hasWalked) return true
    for (let i = 0; i < fp.length; i++) if (walkedStamps[(y + fp[i]![1]) * width + x + fp[i]![0]] === walkedEpoch) return false
    return true
  }
  const ownerArr = map.owner
  const buildingAt = session.context.index.buildingAt
  let fallback: Point | null = null, crossed: Point | null = null, clearFallback: Point | null = null
  let nearby: Point | null = null
  const isHarvest = rule.workflow.kind === 'harvest'
  const knownTile = known ? (tile: number) => known[tile] === 1 : null
  const probe: Point = { x: 0, y: 0 }
  const preferred = (x: number, y: number): boolean => {
    if (x < minX || y < minY || x > maxX || y > maxY) return false
    const t = y * width + x
    if (ownerArr[t] !== player || buildingAt[t] !== 0 || session.placement(player, type, x, y)) return false
    const open = clear(x, y)
    fallback ??= { x, y }
    if (open) clearFallback ??= { x, y }
    probe.x = x; probe.y = y
    const wanted = mine ? forecast?.(probe) ?? false : !isHarvest || (!!knownTile && harvestableSite(session.context, player, type, x, y, knownTile))
    if (wanted && !open) crossed ??= { x, y }
    if (!wanted || !open) return false
    nearby ??= { x, y }
    return !prefer || prefer(probe)
  }
  const ox = origin.x, oy = origin.y
  const limit = Math.max(ox - minX, maxX - ox, oy - minY, maxY - oy)
  for (let radius = 0; radius <= limit; radius++) {
    const y0 = Math.max(minY, oy - radius), y1 = Math.min(maxY, oy + radius)
    const lx = ox - radius, rx = ox + radius
    const hasL = lx >= minX && lx <= maxX, hasR = rx >= minX && rx <= maxX
    for (let y = y0; y <= y1; y++) {
      if (Math.abs(y - oy) === radius) {
        const x0 = Math.max(minX, lx), x1 = Math.min(maxX, rx)
        for (let x = x0; x <= x1; x++) {
          if (preferred(x, y)) return { x, y }
        }
      }
      else {
        if (hasL && preferred(lx, y)) return { x: lx, y }
        if (hasR && preferred(rx, y)) return { x: rx, y }
      }
    }
  }
  // Preserve the nearest productive suggestion if the optional preference cannot be met.
  return nearby ?? crossed ?? clearFallback ?? fallback
}
