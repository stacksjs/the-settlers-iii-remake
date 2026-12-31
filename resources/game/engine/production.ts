import type { Context } from './context'
import type { Goods, RulesProfile, Workflow } from './rules'
import type { Building, Settler, Stack } from './state'
import { changed, doorOf, emit, footprint, objectAt, passable, record, room, ruleOf, terrainAt } from './context'
import { workTicksFor } from './hardcore'
import { holdsResource, suppliesWater, terrainIs } from './landscapes'
import { DIRECTIONS, inside } from './geometry'
import { dropCargo, groundStackAt, slot } from './logistics'
import { randomInt } from './random'
import { enterable, reachableTiles, route } from './routing'
import type { RoutingSurface } from './routing'
import { perceivedRouting } from './perception'
import { effects, finishers, start } from './settlers'
import { commute, release } from './workforce'

const output = (ctx: Context, b: Building, good: string): Stack => slot(ctx, b, 'output', good, ruleOf(ctx, b).outputs[good]!)
const input = (ctx: Context, b: Building, good: string): Stack => slot(ctx, b, 'input', good, ruleOf(ctx, b).inputs[good]!)
function has(ctx: Context, b: Building, goods: Goods): boolean {
  for (const g in goods) if (input(ctx, b, g).amount < goods[g]!) return false
  return true
}
function fits(ctx: Context, b: Building, goods: Goods): boolean {
  for (const g in goods) if (room(output(ctx, b, g)) < goods[g]!) return false
  return true
}

function consume(ctx: Context, b: Building, goods: Goods): void {
  for (const g in goods) { const n = goods[g]!; input(ctx, b, g).amount -= n; record(ctx, b.owner, 'consumed', g, n) }
}
function produce(ctx: Context, b: Building, goods: Goods): void {
  for (const g in goods) { const n = goods[g]!; output(ctx, b, g).amount += n; record(ctx, b.owner, 'produced', g, n) }
}

const growthPercentCache = new WeakMap<RulesProfile, number>()
function growthPercentOf(rules: RulesProfile): number {
  let pct = growthPercentCache.get(rules)
  if (pct === undefined) {
    pct = rules.religion?.interventions?.find(i => i.id === 'gorgeous-growth')?.percent ?? 100
    growthPercentCache.set(rules, pct)
  }
  return pct
}

const workKeyCache = new Map<number, string>()
function workCooldownKey(id: number): string {
  let k = workKeyCache.get(id)
  if (!k) { k = `work:${id}`; if (workKeyCache.size < 4096) workKeyCache.set(id, k) }
  return k
}

const craftResultScratch: { good: string, urgentIdx: number, nextCursor: number } = { good: '', urgentIdx: -1, nextCursor: -1 }

/**
 * Chooses the next crafted good: urgent orders first, then a weighted rotation, skipping full doorsteps.
 * Returns a reusable scratch descriptor so idle craft ticks allocate zero closures or objects.
 */
function pickCraftChoice(ctx: Context, b: Building, choices: string[]): typeof craftResultScratch | null {
  const player = ctx.state.players[b.owner - 1]!
  const urgentList = player.settings.urgentTools
  for (let i = 0; i < urgentList.length; i++) {
    const t = urgentList[i]!
    if (choices.includes(t) && room(output(ctx, b, t)) > 0) {
      craftResultScratch.good = t
      craftResultScratch.urgentIdx = i
      craftResultScratch.nextCursor = -1
      return craftResultScratch
    }
  }
  const weights = player.settings.toolWeights
  let totalWeight = 0
  for (let i = 0; i < choices.length; i++) {
    const raw = weights[choices[i]!] ?? 1
    totalWeight += raw < 0 ? 0 : raw > 10 ? 10 : raw
  }
  if (totalWeight === 0) return null
  const independent = ctx.rules.craftRotation === 'by-workshop'
  const cursor = independent ? player.craftCursors?.[b.type] ?? 0 : player.craftCursor
  for (let step = 0; step < totalWeight; step++) {
    let slotIdx = (cursor + step) % totalWeight
    let choice = choices[0]!
    for (let ci = 0; ci < choices.length; ci++) {
      const c = choices[ci]!
      const raw = weights[c] ?? 1
      const w = raw < 0 ? 0 : raw > 10 ? 10 : raw
      if (slotIdx < w) { choice = c; break }
      slotIdx -= w
    }
    if (room(output(ctx, b, choice)) > 0) {
      craftResultScratch.good = choice
      craftResultScratch.urgentIdx = -1
      craftResultScratch.nextCursor = (cursor + step + 1) % totalWeight
      return craftResultScratch
    }
  }
  return null
}

function commitCraftChoice(ctx: Context, b: Building, choice: typeof craftResultScratch): void {
  const player = ctx.state.players[b.owner - 1]!
  if (choice.urgentIdx >= 0) {
    player.settings.urgentTools.splice(choice.urgentIdx, 1)
  }
  else if (choice.nextCursor >= 0) {
    if (ctx.rules.craftRotation === 'by-workshop') (player.craftCursors ??= {})[b.type] = choice.nextCursor
    else player.craftCursor = choice.nextCursor
  }
}

/** Visits tiles within hex `radius` of `b.workArea` in exact ascending `(dist, tile)` order with early stop. */
function visitWithin(ctx: Context, b: Building, radius: number, visit: (tile: number) => boolean): void {
  const { width, height } = ctx.state.map, wx = b.workArea.x, wy = b.workArea.y
  if (wx >= 0 && wx < width && wy >= 0 && wy < height) {
    if (visit(wy * width + wx)) return
  }
  for (let d = 1; d <= radius; d++) {
    // Top edge: dy = -d, dx in [-d..0]
    const yTop = wy - d
    if (yTop >= 0 && yTop < height) {
      const row = yTop * width
      const x0 = wx - d < 0 ? 0 : wx - d
      const x1 = wx >= width ? width - 1 : wx
      for (let x = x0; x <= x1; x++) if (visit(row + x)) return
    }
    // Upper side edges: -d < dy < 0 -> dx = -d, then dx = d + dy
    const yUpStart = wy - d + 1 < 0 ? 0 : wy - d + 1
    const yUpEnd = wy - 1 >= height ? height - 1 : wy - 1
    for (let y = yUpStart; y <= yUpEnd; y++) {
      const dy = y - wy, row = y * width
      const lx = wx - d, rx = wx + d + dy
      if (lx >= 0 && lx < width && visit(row + lx)) return
      if (rx >= 0 && rx < width && visit(row + rx)) return
    }
    // Middle row: dy = 0 -> dx = -d, then dx = +d
    if (wy >= 0 && wy < height) {
      const row = wy * width
      const lx = wx - d, rx = wx + d
      if (lx >= 0 && lx < width && visit(row + lx)) return
      if (rx >= 0 && rx < width && visit(row + rx)) return
    }
    // Lower side edges: 0 < dy < d -> dx = dy - d, then dx = +d
    const yLoStart = wy + 1 < 0 ? 0 : wy + 1
    const yLoEnd = wy + d - 1 >= height ? height - 1 : wy + d - 1
    for (let y = yLoStart; y <= yLoEnd; y++) {
      const dy = y - wy, row = y * width
      const lx = wx + dy - d, rx = wx + d
      if (lx >= 0 && lx < width && visit(row + lx)) return
      if (rx >= 0 && rx < width && visit(row + rx)) return
    }
    // Bottom edge: dy = +d, dx in [0..d]
    const yBot = wy + d
    if (yBot >= 0 && yBot < height) {
      const row = yBot * width
      const x0 = wx < 0 ? 0 : wx
      const x1 = wx + d >= width ? width - 1 : wx + d
      for (let x = x0; x <= x1; x++) if (visit(row + x)) return
    }
  }
}

function reachable(ctx: Context, s: Settler, from: number, tile: number, adjacent: boolean, comp?: ReadonlySet<number>): boolean {
  if (comp) {
    if (!adjacent) {
      if (!comp.has(tile)) return false
      if (comp.size <= 4000) return true
    }
    else {
      const { width, height } = ctx.state.map
      const x = tile % width, y = (tile - x) / width
      let touches = false
      for (let d = 0; d < 6; d++) {
        const nx = x + DIRECTIONS[d]![0], ny = y + DIRECTIONS[d]![1]
        if (nx >= 0 && ny >= 0 && nx < width && ny < height && comp.has(ny * width + nx)) { touches = true; break }
      }
      if (!touches) return false
      if (comp.size <= 4000) return true
    }
  }
  return route(ctx, from, tile, { adjacent, territory: s.owner, limit: 4000 }).ok
}

let harvestSiteStamp = new Uint32Array(0)
let harvestSiteGen = 0

/** A read-only forecast for a legal proposed site, using the worker's router and only explored land. */
export function harvestableSite(ctx: Context, owner: number, type: string, x: number, y: number, explored: (tile: number) => boolean, surface: RoutingSurface | undefined = perceivedRouting(ctx, ctx.state.players[owner - 1]!)): boolean {
  const rule = ctx.buildingRecord[type], map = ctx.state.map, work = rule?.workflow
  if (!rule || work?.kind !== 'harvest') return false
  const { width, height } = map, size = width * height
  const doorX = x + rule.door[0], doorY = y + rule.door[1]
  if (doorX < 0 || doorY < 0 || doorX >= width || doorY >= height) return false
  const from = doorY * width + doorX
  if (map.owner[from] !== owner || !explored(from)) return false
  if (harvestSiteStamp.length < size) { harvestSiteStamp = new Uint32Array(size); harvestSiteGen = 0 }
  if (++harvestSiteGen === 0xFFFFFFFF) { harvestSiteStamp.fill(0); harvestSiteGen = 1 }
  const gen = harvestSiteGen, stamp = harvestSiteStamp
  const fp = rule.footprint
  for (let i = 0; i < fp.length; i++) {
    const px = x + fp[i]![0], py = y + fp[i]![1]
    if (px < 0 || py < 0 || px >= width || py >= height) return false
    const t = py * width + px
    if (!explored(t)) return false
    stamp[t] = gen
  }
  const objId = ctx.objectIndex.get(work.object) ?? 0
  if (!objId) return false
  const ownerArr = map.owner, mapObj = map.object, raw = surface?.raw
  const rawVis = raw?.visible, rawExp = raw?.explored, rawMemObj = raw?.memObject, rawMemTerr = raw?.memTerrain, rawBld = raw?.buildings
  const stepCosts = ctx.terrainStepCost, objBlocks = ctx.objectBlocks, bldArr = ctx.index.buildingAt, terrArr = map.terrain
  const allowed = (tile: number): boolean => stamp[tile] !== gen && explored(tile)
  const radius = work.radius
  const y0 = Math.max(0, y - radius), y1 = Math.min(height - 1, y + radius)
  for (let ty = y0; ty <= y1; ty++) {
    const dy = ty - y
    const x0 = Math.max(0, x + (dy >= 0 ? dy - radius : -radius))
    const x1 = Math.min(width - 1, x + (dy >= 0 ? radius : radius + dy))
    const row = ty * width
    for (let tx = x0; tx <= x1; tx++) {
      const tile = row + tx
      const to = ownerArr[tile]
      if (to !== owner && to !== 0) continue
      if (!explored(tile)) continue
      if (raw) {
        const curObj = (rawExp![tile] === 1 && rawVis![tile] === 0) ? rawMemObj![tile]! : mapObj[tile]!
        if (curObj !== objId) continue
      }
      else if (surface) {
        if (surface.object(tile)?.id !== work.object) continue
      }
      else if (mapObj[tile] !== objId) {
        continue
      }
      let hasEnterableAdj = false
      for (let d = 0; d < 6; d++) {
        const nx = tx + DIRECTIONS[d]![0], ny = ty + DIRECTIONS[d]![1]
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
        const next = ny * width + nx
        if (stamp[next] === gen || ownerArr[next] !== owner || !explored(next)) continue
        if (raw) {
          if (rawBld![next] !== 0) continue
          const useMem = rawExp![next] === 1 && rawVis![next] === 0
          if (stepCosts[useMem ? rawMemTerr![next]! : terrArr[next]!]! === 0) continue
          if (objBlocks[useMem ? rawMemObj![next]! : mapObj[next]!]! !== 0) continue
          hasEnterableAdj = true; break
        }
        else if (surface) {
          if (enterable(ctx, next, owner, next, surface)) { hasEnterableAdj = true; break }
        }
        else {
          if (bldArr[next] === 0 && stepCosts[terrArr[next]!]! > 0 && objBlocks[mapObj[next]!] === 0) { hasEnterableAdj = true; break }
        }
      }
      if (!hasEnterableAdj) continue
      if (route(ctx, from, tile, { adjacent: true, territory: owner, limit: 4000, allowed, surface }).ok) return true
    }
  }
  return false
}

function plantable(ctx: Context, tile: number, owner: number, allowNonBuildable = false): boolean {
  // Buildings keep their protected ring, door and pile tiles free of new growth.
  return passable(ctx, tile) && (allowNonBuildable || terrainAt(ctx, tile).buildable) && !ctx.state.map.object[tile] && ctx.state.map.owner[tile] === owner && !ctx.state.claims.has(tile) && ctx.index.settlerAt[tile] === 0 && ctx.index.protectedAt[tile] === 0 && !groundStackAt(ctx, tile)
}

const sowGroundMaskCache = new WeakMap<RulesProfile, WeakMap<readonly string[], Uint8Array>>()
function sowGroundMaskOf(rules: RulesProfile, ground: readonly string[]): Uint8Array {
  let byGround = sowGroundMaskCache.get(rules)
  if (!byGround) { byGround = new WeakMap(); sowGroundMaskCache.set(rules, byGround) }
  let mask = byGround.get(ground)
  if (!mask) {
    mask = new Uint8Array(rules.terrain.length)
    for (let i = 0; i < rules.terrain.length; i++) if (ground.includes(rules.terrain[i]!.id)) mask[i] = 1
    byGround.set(ground, mask)
  }
  return mask
}

/**
 * Where a crop may be sown: its tile and neighbours on the required ground, and
 * for sloped crops a neighbour at least the required height away, with no
 * planting on that neighbour or the one opposite (reference isWinePlantable).
 */
function sowable(ctx: Context, tile: number, w: Extract<Workflow, { kind: 'cultivate' }>): boolean {
  const map = ctx.state.map, { width, height, terrain: mapTerrain } = map, x = tile % width, y = (tile - x) / width
  if (w.ground) {
    const mask = sowGroundMaskOf(ctx.rules, w.ground)
    if (w.groundRadius) {
      const r = w.groundRadius
      const y0 = y - r > 0 ? y - r : 0, y1 = y + r < height - 1 ? y + r : height - 1
      for (let yy = y0; yy <= y1; yy++) {
        const dy = yy - y
        const x0 = Math.max(0, x + (dy >= 0 ? dy - r : -r))
        const x1 = Math.min(width - 1, x + (dy >= 0 ? r : r + dy))
        const row = yy * width
        for (let xx = x0; xx <= x1; xx++) if (mask[mapTerrain[row + xx]!] !== 1) return false
      }
    }
    else {
      if (mask[mapTerrain[tile]!] !== 1) return false
      for (let d = 0; d < 6; d++) {
        const nx = x + DIRECTIONS[d]![0], ny = y + DIRECTIONS[d]![1]
        if (nx >= 0 && ny >= 0 && nx < width && ny < height && mask[mapTerrain[ny * width + nx]!] !== 1) return false
      }
    }
  }
  if (!w.slope) return true
  const plant = w.plant, ripe = w.ripe
  const isCrop = (t: number): boolean => { const id = objectAt(ctx, t)?.id; return id === plant || id === ripe }
  const elev = map.elevation[tile]!
  for (let d = 0; d < 6; d++) {
    const nx = x + DIRECTIONS[d]![0], ny = y + DIRECTIONS[d]![1]
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
    const n = ny * width + nx
    if (Math.abs(map.elevation[n]! - elev) >= w.slope) {
      if (isCrop(n)) return false
      const od = (d + 3) % 6, ox = x + DIRECTIONS[od]![0], oy = y + DIRECTIONS[od]![1]
      if (ox >= 0 && oy >= 0 && ox < width && oy < height && isCrop(oy * width + ox)) return false
      return true
    }
  }
  return false
}

/** Starts one trip outside the building, claiming the target so two workers never share it. */
function trip(ctx: Context, b: Building, s: Settler, tile: number, adjacent: boolean, work: number, effect: string, args: Record<string, number | string>): void {
  ctx.state.claims.set(tile, s.id)
  start(ctx, s, 'work', b.id, [{ op: 'leave' }, { op: 'go', tile, adjacent }, { op: 'work', ticks: work }, { op: 'do', effect, args: { tile, building: b.id, ...args } }, { op: 'go', tile: doorOf(ctx, b) }, { op: 'do', effect: 'store', args: { building: b.id } }, { op: 'enter', building: b.id }])
}

function outdoor(ctx: Context, b: Building, s: Settler, w: Workflow): string | null {
  const door = doorOf(ctx, b)
  let comp: ReadonlySet<number> | undefined
  const getComp = () => (comp ??= reachableTiles(ctx, door, { territory: s.owner }))
  if (w.kind === 'harvest' || (w.kind === 'cultivate')) {
    const object = w.kind === 'harvest' ? w.object : w.ripe
    if (room(output(ctx, b, w.output)) < 1) return 'output-full'
    const objId = ctx.objectIndex.get(object) ?? 0
    const mapOwner = ctx.state.map.owner, mapObj = ctx.state.map.object, claims = ctx.state.claims
    const isHarvest = w.kind === 'harvest'
    let target: number | undefined
    visitWithin(ctx, b, w.radius, (t) => {
      if (mapObj[t] !== objId) return false
      const tileOwner = mapOwner[t]
      if (tileOwner !== b.owner && !(isHarvest && tileOwner === 0)) return false
      if (claims.has(t)) return false
      if (reachable(ctx, s, door, t, true, getComp())) { target = t; return true }
      return false
    })
    if (target !== undefined) { output(ctx, b, w.output).reservedIn++; trip(ctx, b, s, target, true, w.work, 'harvest', { output: w.output }); return null }
    if (w.kind === 'harvest') return 'no-resources'
  }
  if (w.kind === 'plant' || w.kind === 'cultivate') {
    const object = w.kind === 'plant' ? w.object : w.plant
    const routed = ctx.rules.plantingRouting === 'reachable', candidates: number[] = []
    const isCultivate = w.kind === 'cultivate'
    const needGround = isCultivate && !!w.ground
    visitWithin(ctx, b, w.radius, (tile) => {
      if (!plantable(ctx, tile, b.owner, needGround) || !(isCultivate ? sowable(ctx, tile, w) : !terrainAt(ctx, tile).landscape || terrainIs(terrainAt(ctx, tile), 'grass'))) return false
      if (routed && !reachable(ctx, s, door, tile, false, getComp())) return false
      candidates.push(tile)
      return candidates.length === 8
    })
    // Choose among the nearest free tiles so plantings spread out rather than filling one line.
    while (candidates.length) {
      const pick = candidates.splice(randomInt(ctx.state.random, candidates.length), 1)[0]!
      if (routed || reachable(ctx, s, door, pick, false, getComp())) { ctx.state.claims.set(pick, s.id); start(ctx, s, 'work', b.id, [{ op: 'leave' }, { op: 'go', tile: pick }, { op: 'work', ticks: w.work }, { op: 'do', effect: 'plant', args: { tile: pick, object } }, { op: 'go', tile: door }, { op: 'enter', building: b.id }]); return null }
    }
    return 'no-space'
  }
  if (w.kind === 'extract' && !w.food) {
    if (room(output(ctx, b, w.output)) < 1) return 'output-full'
    const map = ctx.state.map, resource = ctx.goodIndex.get(w.resource) ?? 0
    const isWater = w.resource === 'water'
    const claims = ctx.state.claims
    let target: number | undefined
    visitWithin(ctx, b, w.radius, (t) => {
      const terr = terrainAt(ctx, t)
      if (!(isWater ? suppliesWater(terr) : terr.water && map.resource[t] === resource && map.resourceAmount[t]! > 0)) return false
      if (claims.has(t)) return false
      if (reachable(ctx, s, door, t, true, getComp())) { target = t; return true }
      return false
    })
    if (target === undefined) return 'no-resources'
    output(ctx, b, w.output).reservedIn++
    trip(ctx, b, s, target, true, w.work, 'extract', { resource: w.resource, output: w.output })
    return null
  }
  return null
}

/** Inside work: processing, crafting and mining advance a cycle while the worker stays in the building. */
function indoor(ctx: Context, b: Building, w: Workflow): string | null {
  if (w.kind === 'process' || w.kind === 'craft') {
    if (b.cycle === 0) {
      const choice = w.kind === 'craft' ? pickCraftChoice(ctx, b, w.choices) : null
      if (w.kind === 'craft' && !choice) {
        if (ctx.rules.craftRotation) {
          const settings = ctx.state.players[b.owner - 1]!.settings
          let allOff = true
          for (let i = 0; i < w.choices.length; i++) {
            const key = w.choices[i]!
            if (settings.toolWeights[key] !== 0 || settings.urgentTools.includes(key)) { allOff = false; break }
          }
          if (allOff) return 'weights-off'
        }
        return 'output-full'
      }
      if (w.kind === 'process') {
        if (!fits(ctx, b, w.outputs)) return 'output-full'
        if (!has(ctx, b, w.inputs)) return 'inputs'
        consume(ctx, b, w.inputs)
        b.cycleGoods = w.outputs
        for (const g in w.outputs) output(ctx, b, g).reservedIn += w.outputs[g]!
      }
      else {
        const pickedGood = choice!.good
        if (room(output(ctx, b, pickedGood)) < 1) return 'output-full'
        if (!has(ctx, b, w.inputs)) return 'inputs'
        commitCraftChoice(ctx, b, choice!)
        consume(ctx, b, w.inputs)
        b.cycleGoods = { [pickedGood]: 1 }
        output(ctx, b, pickedGood).reservedIn++
      }
    }
    if (++b.cycle < workTicksFor(ctx, b.owner, w.work)) return null
    for (const g in b.cycleGoods) output(ctx, b, g).reservedIn -= b.cycleGoods[g]!
    produce(ctx, b, b.cycleGoods)
    b.cycle = 0; b.cycleGoods = {}
    return null
  }
  if (w.kind === 'extract' && w.food) {
    if (b.cycle === 0) {
      if (room(output(ctx, b, w.output)) < 1) return 'output-full'
      const map = ctx.state.map, { width, height, owner: mapOwner, resource: mapRes, resourceAmount: mapResAmt, terrain: mapTerr } = map
      const terrList = ctx.terrain
      const resource = ctx.goodIndex.get(w.resource)!
      const shifted = !!ctx.rules.mineOperations && (b.workArea.x !== b.x || b.workArea.y !== b.y)
      const cx = shifted ? b.workArea.x : b.x, cy = shifted ? b.workArea.y : b.y, radius = w.radius
      const y0 = Math.max(0, cy - radius), y1 = Math.min(height - 1, cy + radius)
      let deposit = -1, bestAmt = 0
      for (let y = y0; y <= y1; y++) {
        const dy = y - cy, row = y * width
        const x0 = Math.max(0, cx + (dy >= 0 ? dy - radius : -radius))
        const x1 = Math.min(width - 1, cx + (dy >= 0 ? radius : radius + dy))
        for (let x = x0; x <= x1; x++) {
          const t = row + x
          if (mapRes[t] !== resource) continue
          const amt = mapResAmt[t]!
          if (amt <= 0 || amt < bestAmt || (amt === bestAmt && deposit >= 0 && t >= deposit)) continue
          if (shifted && mapOwner[t] !== b.owner) continue
          const terr = terrList[mapTerr[t]!]!
          if (terr.landscape && !holdsResource(terr, w.resource)) continue
          bestAmt = amt; deposit = t
        }
      }
      if (deposit < 0) { if (b.shortage !== 'exhausted') emit(ctx, { player: b.owner, type: 'exhausted', text: `${ruleOf(ctx, b).name} has exhausted its deposit`, entity: b.id }); return 'exhausted' }
      if (b.meals === 0) {
        let food: string | undefined
        if (input(ctx, b, w.food.preferred).amount > 0) food = w.food.preferred
        else {
          for (let i = 0; i < w.food.accepted.length; i++) {
            const candidate = w.food.accepted[i]!
            if (input(ctx, b, candidate).amount > 0) { food = candidate; break }
          }
        }
        if (!food) return 'food'
        consume(ctx, b, { [food]: 1 })
        b.meals = food === w.food.preferred ? w.food.preferredCycles : w.food.otherCycles
      }
      b.meals--
      if (ctx.state.depletion !== 'infinite') {
        mapResAmt[deposit] = mapResAmt[deposit]! - 1
        if (mapResAmt[deposit] === 0) mapRes[deposit] = 0
      }
      // The owner watched their own mine dig the last of it: their sign on that tile no longer promises ore.
      const miner = ctx.rules.spentSigns === 'cleared-by-own-mine' ? ctx.state.players[b.owner - 1] : undefined
      if (miner && mapResAmt[deposit] === 0) for (const sign of miner.signs) if (sign.tile === deposit) sign.amount = 0
      changed(ctx, deposit)
      // The ore is now in the worker's hands inside the mine until the cycle ends.
      b.cycleGoods = { [w.output]: 1 }
      output(ctx, b, w.output).reservedIn++
    }
    if (++b.cycle < workTicksFor(ctx, b.owner, w.work)) return null
    output(ctx, b, w.output).reservedIn--
    produce(ctx, b, b.cycleGoods)
    b.cycle = 0; b.cycleGoods = {}
    return null
  }
  return null
}

/** Production pass for staffed, active, unsuspended buildings. */
export function work(ctx: Context): void {
  const { buildings, settlers, cooldowns } = ctx.state
  for (const b of buildings.values()) {
    if (b.phase !== 'active' || !b.worker) continue
    const s = settlers.get(b.worker)
    const w = ruleOf(ctx, b).workflow
    if (!s || s.inside !== b.id || s.program || w.kind === 'none') continue
    if (b.suspended) { if (b.shortage !== 'suspended') b.shortage = 'suspended'; continue }
    const indoorKinds = w.kind === 'process' || w.kind === 'craft' || (w.kind === 'extract' && !!w.food)
    if (!indoorKinds && b.shortage && cooldowns.has(workCooldownKey(b.id))) continue
    const shortage = indoorKinds ? indoor(ctx, b, w) : outdoor(ctx, b, s, w)
    b.shortage = shortage
    if (shortage && !indoorKinds) cooldowns.set(workCooldownKey(b.id), ctx.state.tick + 40)
  }
}

export function scheduleGrowth(ctx: Context, tile: number, ticks: number): void {
  const due = ctx.state.tick + ticks, list = ctx.state.growth
  let lo = 0, hi = list.length
  while (lo < hi) { const mid = (lo + hi) >> 1; const [t, i] = list[mid]!; if (t < due || (t === due && i < tile)) lo = mid + 1; else hi = mid }
  list.splice(lo, 0, [due, tile])
}

export function grow(ctx: Context): void {
  const map = ctx.state.map, list = ctx.state.growth
  while (list.length && list[0]![0] <= ctx.state.tick) {
    const [, tile] = list.shift()!
    const rule = objectAt(ctx, tile)
    if (!rule?.grows) continue
    const into = ctx.objectIndex.get(rule.grows.into)!
    const blocking = ctx.objects[into - 1]!.blocks
    if (blocking && ctx.index.settlerAt[tile]) { scheduleGrowth(ctx, tile, 20); continue }
    map.object[tile] = into; map.objectAmount[tile] = ctx.objects[into - 1]!.amount; map.objectSince[tile] = ctx.state.tick
    changed(ctx, tile)
    if (ctx.objects[into - 1]!.grows) scheduleGrowth(ctx, tile, ctx.objects[into - 1]!.grows!.ticks)
    if (blocking !== rule.blocks) ctx.state.navigation++
  }
}

effects.set('harvest', (ctx, s, args) => {
  const tile = Number(args.tile), map = ctx.state.map, rule = objectAt(ctx, tile)
  ctx.state.claims.delete(tile)
  if (!rule || map.objectAmount[tile]! < 1) return false
  map.objectAmount[tile] = map.objectAmount[tile]! - 1
  if (map.objectAmount[tile] === 0) { map.object[tile] = 0; map.objectSince[tile] = ctx.state.tick; if (rule.blocks) ctx.state.navigation++ }
  changed(ctx, tile)
  s.cargo = String(args.output)
  record(ctx, s.owner, 'produced', s.cargo, 1)
  return true
})

effects.set('extract', (ctx, s, args) => {
  const tile = Number(args.tile), map = ctx.state.map
  ctx.state.claims.delete(tile)
  if (args.resource !== 'water') {
    const resource = ctx.goodIndex.get(String(args.resource))!
    if (map.resource[tile] !== resource || map.resourceAmount[tile]! < 1) return false
    if (ctx.state.depletion !== 'infinite') {
      map.resourceAmount[tile] = map.resourceAmount[tile]! - 1
      if (map.resourceAmount[tile] === 0) map.resource[tile] = 0
    }
    changed(ctx, tile)
  }
  s.cargo = String(args.output)
  record(ctx, s.owner, 'produced', s.cargo, 1)
  return true
})

// eslint-disable-next-line pickier/no-unused-vars
effects.set('plant', (ctx, s, args) => {
  const tile = Number(args.tile), map = ctx.state.map
  ctx.state.claims.delete(tile)
  if (map.object[tile] || ctx.index.buildingAt[tile]) return false
  const id = ctx.objectIndex.get(String(args.object))!, rule = ctx.objects[id - 1]!
  map.object[tile] = id; map.objectAmount[tile] = rule.amount; map.objectSince[tile] = ctx.state.tick
  changed(ctx, tile)
  // Gorgeous Growth shortens what its planter sows while it lasts.
  const growth = s.effects?.some(e => e.kind === 'growth' && e.until > ctx.state.tick) ? growthPercentOf(ctx.rules) : 100
  if (rule.grows) scheduleGrowth(ctx, tile, Math.max(1, Math.floor(rule.grows.ticks * growth / 100)))
  if (rule.blocks) ctx.state.navigation++
  return true
})

effects.set('store', (ctx, s, args) => {
  const b = ctx.state.buildings.get(Number(args.building))
  if (!b || !s.cargo) return false
  const stack = output(ctx, b, s.cargo)
  if (stack.reservedIn > 0) stack.reservedIn--
  if (stack.amount >= stack.capacity) return false
  stack.amount++; s.cargo = null
  return true
})

finishers.set('work', (ctx, s, program, ok, reason) => {
  if (ok) return
  for (const [tile, id] of ctx.state.claims) if (id === s.id) ctx.state.claims.delete(tile)
  const b = ctx.state.buildings.get(program.ref)
  if (b) {
    const step = program.steps.find(op => op.op === 'do' && (op.effect === 'harvest' || op.effect === 'extract'))
    // Release the doorstep space reserved for this trip unless the store already used it.
    if (step && step.op === 'do' && program.steps.slice(program.pc).some(op => op.op === 'do' && op.effect === 'store')) { const st = output(ctx, b, String(step.args!.output)); if (st.reservedIn > 0) st.reservedIn-- }
  }
  if (s.cargo) dropCargo(ctx, s)
  s.diagnostic = reason
  if (b && b.worker === s.id && !s.inside) { ctx.state.cooldowns.set(`work:${b.id}`, ctx.state.tick + 40); start(ctx, s, 'commute', b.id, commute(ctx, b)) }
  else if (!b) release(ctx, s, reason ?? 'workplace gone')
})
