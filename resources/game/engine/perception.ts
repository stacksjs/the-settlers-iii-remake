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

const perceivedBuildingBuffers = new WeakMap<Player, Uint8Array>()

/** The same router can answer a player query without consulting unseen changes. */
export function perceivedRouting(ctx: Context, player: Player): RoutingSurface | undefined {
  if (!player.memory) return undefined
  const { map } = ctx.state, width = map.width, size = width * map.height, vis = player.visible
  let buildings = perceivedBuildingBuffers.get(player)
  if (!buildings || buildings.length !== size) {
    buildings = new Uint8Array(size)
    perceivedBuildingBuffers.set(player, buildings)
  }
  else {
    buildings.fill(0)
  }
  const bRec = ctx.buildingRecord
  for (const b of ctx.state.buildings.values()) {
    const fp = bRec[b.type]!.footprint
    if (b.owner !== player.id) {
      let seen = false
      for (let i = 0; i < fp.length; i++) if (vis[(b.y + fp[i]![1]) * width + b.x + fp[i]![0]]) { seen = true; break }
      if (!seen) continue
    }
    for (let i = 0; i < fp.length; i++) buildings[(b.y + fp[i]![1]) * width + b.x + fp[i]![0]] = 1
  }
  const memBuildings = player.memory.buildings
  for (let i = 0; i < memBuildings.length; i++) {
    const b = memBuildings[i]!, fp = bRec[b.type]!.footprint
    for (let j = 0; j < fp.length; j++) buildings[(b.y + fp[j]![1]) * width + b.x + fp[j]![0]] = 1
  }
  const mem = player.memory
  return {
    height: tile => perceivedHeight(map, player, tile), terrain: tile => ctx.terrain[perceivedTerrain(map, player, tile)]!,
    object: tile => ctx.objects[perceivedObject(map, player, tile) - 1] ?? null, building: tile => buildings[tile] === 1,
    raw: {
      visible: vis,
      explored: player.explored,
      memTerrain: mem.terrain,
      memElevation: mem.elevation,
      memObject: mem.object,
      buildings,
    },
  }
}

/**
 * FogOfWar.recordHidden and HiddenMapObject freeze persistent map objects when
 * sight leaves. A renderer, first observation or load must never create history.
 * Buildings retain the existing any-footprint sight policy of this engine.
 */
/**
 * Fused single-pass visibility + world-memory update: freezes hidden tiles/entities
 * on loss of sight, clears them on renewed sight, updates player.visible/explored,
 * and marks only changed digest chunks — all in one word-wise scan.
 */
let changedTilesScratch = new Int32Array(0)

export function applyVisibility(ctx: Context, player: Player, visible: Uint8Array, startTile = 0, endTile = visible.length): void {
  const memory = player.memory
  const { map } = ctx.state, width = map.width, prev = player.visible, exp = player.explored, size = visible.length
  const lo = startTile > 0 ? startTile : 0
  const hi = endTile < size ? endTile : size
  if (lo >= hi) return
  const digest = ctx.digest, digestCols = digest.columns, digestDirty = digest.dirty
  const pow2Shift = (width & (width - 1)) === 0 ? 31 - Math.clz32(width) : -1
  const pow2Mask = width - 1
  const nowWords = wordsOf(visible), prevWords = wordsOf(prev), expWords = wordsOf(exp)
  const useWords = !!(nowWords && prevWords && expWords)
  const wStart = useWords ? (lo + 3) >> 2 : 0
  const wEnd = useWords ? hi >> 2 : 0
  const headEnd = useWords ? Math.min(hi, wStart << 2) : hi
  const tailStart = useWords ? Math.max(headEnd, wEnd << 2) : hi
  if (!memory) {
    let newlyExplored = false
    for (let t = lo; t < headEnd; t++) {
      const v = visible[t]!
      if (v === prev[t]! && (v === 0 || exp[t]! === 1)) continue
      prev[t] = v
      if (v && exp[t] === 0) { exp[t] = 1; newlyExplored = true }
      if (pow2Shift >= 0) digestDirty[((t >> pow2Shift) >> 5) * digestCols + ((t & pow2Mask) >> 5)] = 1
      else { const ty = (t / width) | 0; digestDirty[(ty >> 5) * digestCols + ((t - ty * width) >> 5)] = 1 }
    }
    for (let w = wStart; w < wEnd; w++) {
      const now = nowWords![w]!
      if (now === prevWords![w]! && (now & ~expWords![w]!) === 0) {
        if (w + 3 < wEnd) {
          const n1 = nowWords![w + 1]!, n2 = nowWords![w + 2]!, n3 = nowWords![w + 3]!
          if (n1 === prevWords![w + 1]! && (n1 & ~expWords![w + 1]!) === 0
            && n2 === prevWords![w + 2]! && (n2 & ~expWords![w + 2]!) === 0
            && n3 === prevWords![w + 3]! && (n3 & ~expWords![w + 3]!) === 0) { w += 3; continue }
        }
        if (w + 1 < wEnd) {
          const now2 = nowWords![w + 1]!
          if (now2 === prevWords![w + 1]! && (now2 & ~expWords![w + 1]!) === 0) w++
        }
        continue
      }
      for (let t = w << 2, end = t + 4; t < end; t++) {
        const v = visible[t]!
        if (v === prev[t]! && (v === 0 || exp[t]! === 1)) continue
        prev[t] = v
        if (v && exp[t] === 0) { exp[t] = 1; newlyExplored = true }
        if (pow2Shift >= 0) digestDirty[((t >> pow2Shift) >> 5) * digestCols + ((t & pow2Mask) >> 5)] = 1
        else { const ty = (t / width) | 0; digestDirty[(ty >> 5) * digestCols + ((t - ty * width) >> 5)] = 1 }
      }
    }
    for (let t = tailStart; t < hi; t++) {
      const v = visible[t]!
      if (v === prev[t]! && (v === 0 || exp[t]! === 1)) continue
      prev[t] = v
      if (v && exp[t] === 0) { exp[t] = 1; newlyExplored = true }
      if (pow2Shift >= 0) digestDirty[((t >> pow2Shift) >> 5) * digestCols + ((t & pow2Mask) >> 5)] = 1
      else { const ty = (t / width) | 0; digestDirty[(ty >> 5) * digestCols + ((t - ty * width) >> 5)] = 1 }
    }
    if (newlyExplored) {
      const vers = ctx.exploredVersion ??= new Uint32Array(ctx.state.players.length + 1)
      vers[player.id] = (vers[player.id]! + 1) >>> 0
    }
    return
  }
  const { terrain, elevation, object, amount, age } = memory
  const mapTerrain = map.terrain, mapElev = map.elevation, mapObj = map.object, mapObjAmt = map.objectAmount, mapObjSince = map.objectSince
  const tick = ctx.state.tick
  if (changedTilesScratch.length < size) changedTilesScratch = new Int32Array(size)
  const changedTiles = changedTilesScratch
  let changedCount = 0
  let lost = false, gained = false
  for (let t = lo; t < headEnd; t++) {
    const was = prev[t]!, nowT = visible[t]!
    if (was === nowT && (nowT === 0 || exp[t]! === 1)) continue
    if (was !== nowT) {
      if (was === 1) {
        lost = true
        terrain[t] = mapTerrain[t]!
        elevation[t] = mapElev[t]!
        const obj = mapObj[t]!
        object[t] = obj
        amount[t] = mapObjAmt[t]!
        age[t] = obj ? Math.max(0, tick - mapObjSince[t]!) : 0
      }
      else {
        gained = true
        terrain[t] = elevation[t] = object[t] = amount[t] = age[t] = 0
      }
    }
    changedTiles[changedCount++] = t
  }
  for (let w = wStart; w < wEnd; w++) {
    const now = nowWords![w]!
    if (now === prevWords![w]! && (now & ~expWords![w]!) === 0) {
      if (w + 3 < wEnd) {
        const n1 = nowWords![w + 1]!, n2 = nowWords![w + 2]!, n3 = nowWords![w + 3]!
        if (n1 === prevWords![w + 1]! && (n1 & ~expWords![w + 1]!) === 0
          && n2 === prevWords![w + 2]! && (n2 & ~expWords![w + 2]!) === 0
          && n3 === prevWords![w + 3]! && (n3 & ~expWords![w + 3]!) === 0) { w += 3; continue }
      }
      if (w + 1 < wEnd) {
        const now2 = nowWords![w + 1]!
        if (now2 === prevWords![w + 1]! && (now2 & ~expWords![w + 1]!) === 0) w++
      }
      continue
    }
    for (let t = w << 2, end = t + 4; t < end; t++) {
      const was = prev[t]!, nowT = visible[t]!
      if (was === nowT && (nowT === 0 || exp[t]! === 1)) continue
      if (was !== nowT) {
        if (was === 1) {
          lost = true
          terrain[t] = mapTerrain[t]!
          elevation[t] = mapElev[t]!
          const obj = mapObj[t]!
          object[t] = obj
          amount[t] = mapObjAmt[t]!
          age[t] = obj ? Math.max(0, tick - mapObjSince[t]!) : 0
        }
        else {
          gained = true
          terrain[t] = elevation[t] = object[t] = amount[t] = age[t] = 0
        }
      }
      changedTiles[changedCount++] = t
    }
  }
  for (let t = tailStart; t < hi; t++) {
    const was = prev[t]!, nowT = visible[t]!
    if (was === nowT && (nowT === 0 || exp[t]! === 1)) continue
    if (was !== nowT) {
      if (was === 1) {
        lost = true
        terrain[t] = mapTerrain[t]!
        elevation[t] = mapElev[t]!
        const obj = mapObj[t]!
        object[t] = obj
        amount[t] = mapObjAmt[t]!
        age[t] = obj ? Math.max(0, tick - mapObjSince[t]!) : 0
      }
      else {
        gained = true
        terrain[t] = elevation[t] = object[t] = amount[t] = age[t] = 0
      }
    }
    changedTiles[changedCount++] = t
  }
  if (changedCount === 0) return
  if (gained || lost) {
    // Compute changed-tile bounding box once (with 10-tile building footprint margin)
    // so seenBuilding skips buildings far outside the changed visibility strip.
    let cMinX = width, cMaxX = -1, cMinY = map.height, cMaxY = -1
    if (pow2Shift >= 0) {
      for (let i = 0; i < changedCount; i++) {
        const t = changedTiles[i]!
        const tx = t & pow2Mask, ty = t >> pow2Shift
        if (tx < cMinX) cMinX = tx
        if (tx > cMaxX) cMaxX = tx
        if (ty < cMinY) cMinY = ty
        if (ty > cMaxY) cMaxY = ty
      }
    }
    else {
      for (let i = 0; i < changedCount; i++) {
        const t = changedTiles[i]!
        const ty = (t / width) | 0, tx = t - ty * width
        if (tx < cMinX) cMinX = tx
        if (tx > cMaxX) cMaxX = tx
        if (ty < cMinY) cMinY = ty
        if (ty > cMaxY) cMaxY = ty
      }
    }
    const bx0 = cMinX - 10, bx1 = cMaxX + 10, by0 = cMinY - 10, by1 = cMaxY + 10
    const buildingRecord = ctx.buildingRecord
    const seenBuilding = (b: { type: string, x: number, y: number }, sight: Uint8Array, bounded: boolean): boolean => {
      const fp = buildingRecord[b.type]!.footprint
      for (let i = 0; i < fp.length; i++) {
        const t = (b.y + fp[i]![1]) * width + b.x + fp[i]![0]
        if ((!bounded || (t >= lo && t < hi)) && sight[t] === 1) return true
      }
      return false
    }
    if (gained) {
      if (memory.buildings.length > 0) {
        let w = 0
        for (let i = 0; i < memory.buildings.length; i++) {
          const b = memory.buildings[i]!
          if (b.x >= bx0 && b.x <= bx1 && b.y >= by0 && b.y <= by1 && seenBuilding(b, visible, true)) continue
          memory.buildings[w++] = b
        }
        memory.buildings.length = w
      }
      if (memory.stacks.length > 0) {
        let w = 0
        for (let i = 0; i < memory.stacks.length; i++) {
          const s = memory.stacks[i]!
          if (s.tile < lo || s.tile >= hi || !visible[s.tile]) memory.stacks[w++] = s
        }
        memory.stacks.length = w
      }
      if (memory.signs.length > 0) {
        let w = 0
        for (let i = 0; i < memory.signs.length; i++) {
          const sign = memory.signs[i]!
          if (sign.tile < lo || sign.tile >= hi || !visible[sign.tile]) memory.signs[w++] = sign
        }
        memory.signs.length = w
      }
    }
    if (lost) {
      for (const b of ctx.state.buildings.values()) {
        if (b.x < bx0 || b.x > bx1 || b.y < by0 || b.y > by1) continue
        if (!seenBuilding(b, prev, false) || seenBuilding(b, visible, true)) continue
        memory.buildings.push({ id: b.id, owner: b.owner, type: b.type, x: b.x, y: b.y, phase: b.phase, workRemaining: b.workRemaining, elevation: mapElev[b.y * width + b.x]! })
      }
      for (const s of ctx.state.stacks.values()) {
        if (s.amount < 1 || !prev[s.tile] || (s.tile >= lo && s.tile < hi && visible[s.tile])) continue
        memory.stacks.push({ id: s.id, owner: s.owner, tile: s.tile, good: s.good, amount: s.amount, elevation: mapElev[s.tile]! })
      }
      for (const sign of player.signs) {
        if (sign.until <= tick || !prev[sign.tile] || (sign.tile >= lo && sign.tile < hi && visible[sign.tile])) continue
        memory.signs.push({ tile: sign.tile, good: sign.good, amount: sign.amount, elevation: mapElev[sign.tile]! })
      }
    }
  }
  let newlyExplored = false
  if (pow2Shift >= 0) {
    for (let i = 0; i < changedCount; i++) {
      const t = changedTiles[i]!
      const v = visible[t]!
      prev[t] = v
      if (v && exp[t] === 0) { exp[t] = 1; newlyExplored = true }
      digestDirty[((t >> pow2Shift) >> 5) * digestCols + ((t & pow2Mask) >> 5)] = 1
    }
  }
  else {
    for (let i = 0; i < changedCount; i++) {
      const t = changedTiles[i]!
      const v = visible[t]!
      prev[t] = v
      if (v && exp[t] === 0) { exp[t] = 1; newlyExplored = true }
      const ty = (t / width) | 0
      digestDirty[(ty >> 5) * digestCols + ((t - ty * width) >> 5)] = 1
    }
  }
  if (newlyExplored) {
    const vers = ctx.exploredVersion ??= new Uint32Array(ctx.state.players.length + 1)
    vers[player.id] = (vers[player.id]! + 1) >>> 0
  }
}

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
