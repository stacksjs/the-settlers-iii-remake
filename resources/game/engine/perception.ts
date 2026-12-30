import type { Context } from './context'
import type { MapState, Player, WorldMemory } from './state'
import type { RoutingSurface } from './routing'

export function createWorldMemory(size: number): WorldMemory {
  return { terrain: new Uint8Array(size), elevation: new Uint8Array(size), object: new Uint8Array(size), amount: new Uint16Array(size), age: new Uint32Array(size), buildings: [], stacks: [], signs: [] }
}
/** Dense memory belongs to chunk hashes and layer encoding, never entity text. */
// eslint-disable-next-line pickier/no-unused-vars
export function playerEntities({ explored, visible, memory, ...player }: Player) {
  return { ...player, ...(memory ? { memory: { buildings: memory.buildings, stacks: memory.stacks, signs: memory.signs } } : {}) }
}
/** The same bytes read four at a time, or null when the layer is not aligned for it. A tail shorter than a word is left out. */
export function wordsOf(layer: Uint8Array): Uint32Array | null {
  if (layer.byteOffset & 3) return null
  let words = layerWords.get(layer)
  if (!words) { words = new Uint32Array(layer.buffer, layer.byteOffset, layer.length >> 2); layerWords.set(layer, words) }
  return words
}
const layerWords = new WeakMap<Uint8Array, Uint32Array>()
/** Capture at an actual sight transition or explicit mission exploration grant. */
export function recordObservation(ctx: Context, player: Player, tile: number): void {
  const memory = player.memory, { map } = ctx.state
  if (!memory) return
  memory.terrain[tile] = map.terrain[tile]!
  memory.elevation[tile] = map.elevation[tile]!
  memory.object[tile] = map.object[tile]!
  memory.amount[tile] = map.objectAmount[tile]!
  memory.age[tile] = map.object[tile] ? Math.max(0, ctx.state.tick - map.objectSince[tile]!) : 0
}
export const remembers = (player: Player, tile: number): boolean => !!player.memory && player.explored[tile] === 1 && player.visible[tile] === 0
export const perceivedTerrain = (map: MapState, player: Player, tile: number): number => remembers(player, tile) ? player.memory!.terrain[tile]! : map.terrain[tile]!
export const perceivedHeight = (map: MapState, player: Player, tile: number): number => remembers(player, tile) ? player.memory!.elevation[tile]! : map.elevation[tile]!
export const perceivedObject = (map: MapState, player: Player, tile: number): number => remembers(player, tile) ? player.memory!.object[tile]! : map.object[tile]!
export const perceivedAmount = (map: MapState, player: Player, tile: number): number => remembers(player, tile) ? player.memory!.amount[tile]! : map.objectAmount[tile]!
export const perceivedAge = (map: MapState, player: Player, tile: number, tick: number): number => remembers(player, tile) ? player.memory!.age[tile]! : Math.max(0, tick - map.objectSince[tile]!)

/** The same router can answer a player query without consulting unseen changes. */
export function perceivedRouting(ctx: Context, player: Player): RoutingSurface | undefined {
  if (!player.memory) return undefined
  const { map } = ctx.state, width = map.width, vis = player.visible, buildings = new Set<number>()
  for (const b of ctx.state.buildings.values()) {
    const fp = ctx.building.get(b.type)!.footprint
    if (b.owner !== player.id) {
      let seen = false
      for (let i = 0; i < fp.length; i++) if (vis[(b.y + fp[i]![1]) * width + b.x + fp[i]![0]]) { seen = true; break }
      if (!seen) continue
    }
    for (let i = 0; i < fp.length; i++) buildings.add((b.y + fp[i]![1]) * width + b.x + fp[i]![0])
  }
  const memBuildings = player.memory.buildings
  for (let i = 0; i < memBuildings.length; i++) {
    const b = memBuildings[i]!, fp = ctx.building.get(b.type)!.footprint
    for (let j = 0; j < fp.length; j++) buildings.add((b.y + fp[j]![1]) * width + b.x + fp[j]![0])
  }
  return {
    height: tile => perceivedHeight(map, player, tile), terrain: tile => ctx.terrain[perceivedTerrain(map, player, tile)]!,
    object: tile => ctx.objects[perceivedObject(map, player, tile) - 1] ?? null, building: tile => buildings.has(tile),
  }
}

/**
 * FogOfWar.recordHidden and HiddenMapObject freeze persistent map objects when
 * sight leaves. A renderer, first observation or load must never create history.
 * Buildings retain the existing any-footprint sight policy of this engine.
 */
export function rememberWorld(ctx: Context, player: Player, visible: Uint8Array): void {
  const memory = player.memory
  if (!memory) return
  const { map } = ctx.state, width = map.width, prev = player.visible, { terrain, elevation, object, amount, age } = memory
  const tick = ctx.state.tick
  let lost = false, gained = false
  const prevWords = wordsOf(prev), nowWords = wordsOf(visible)
  for (let t = 0, len = visible.length; t < len; t++) {
    // Skip four unchanged tiles at once; most of the map keeps its sight between passes.
    if (prevWords && nowWords && (t & 3) === 0) {
      while (t + 4 <= len && prevWords[t >> 2] === nowWords[t >> 2]) t += 4
      if (t >= len) break
    }
    const was = prev[t]!, now = visible[t]!
    if (was === now) continue
    if (was === 1) {
      lost = true
      terrain[t] = map.terrain[t]!
      elevation[t] = map.elevation[t]!
      const obj = map.object[t]!
      object[t] = obj
      amount[t] = map.objectAmount[t]!
      age[t] = obj ? Math.max(0, tick - map.objectSince[t]!) : 0
    }
    else {
      gained = true
      terrain[t] = elevation[t] = object[t] = amount[t] = age[t] = 0
    }
  }
  if (!lost && !gained) return
  const seenBuilding = (b: { type: string, x: number, y: number }, sight: Uint8Array): boolean => {
    const fp = ctx.building.get(b.type)!.footprint
    for (let i = 0; i < fp.length; i++) if (sight[(b.y + fp[i]![1]) * width + b.x + fp[i]![0]] === 1) return true
    return false
  }
  if (gained) {
    if (memory.buildings.length > 0) {
      let w = 0
      for (let i = 0; i < memory.buildings.length; i++) {
        const b = memory.buildings[i]!
        if (!seenBuilding(b, visible)) memory.buildings[w++] = b
      }
      memory.buildings.length = w
    }
    if (memory.stacks.length > 0) {
      let w = 0
      for (let i = 0; i < memory.stacks.length; i++) {
        const s = memory.stacks[i]!
        if (!visible[s.tile]) memory.stacks[w++] = s
      }
      memory.stacks.length = w
    }
    if (memory.signs.length > 0) {
      let w = 0
      for (let i = 0; i < memory.signs.length; i++) {
        const sign = memory.signs[i]!
        if (!visible[sign.tile]) memory.signs[w++] = sign
      }
      memory.signs.length = w
    }
  }
  if (!lost) return
  for (const b of ctx.state.buildings.values()) {
    if (!seenBuilding(b, prev) || seenBuilding(b, visible)) continue
    memory.buildings.push({ id: b.id, owner: b.owner, type: b.type, x: b.x, y: b.y, phase: b.phase, workRemaining: b.workRemaining, elevation: map.elevation[b.y * width + b.x]! })
  }
  for (const s of ctx.state.stacks.values()) {
    if (s.amount < 1 || !prev[s.tile] || visible[s.tile]) continue
    memory.stacks.push({ id: s.id, owner: s.owner, tile: s.tile, good: s.good, amount: s.amount, elevation: map.elevation[s.tile]! })
  }
  for (const sign of player.signs) {
    if (sign.until <= tick || !prev[sign.tile] || visible[sign.tile]) continue
    memory.signs.push({ tile: sign.tile, good: sign.good, amount: sign.amount, elevation: map.elevation[sign.tile]! })
  }
}
