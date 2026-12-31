import type { Context } from './context'
import type { Building, Job, Op, Settler } from './state'
import { available, changed, doorOf, emit, nextId, pointAt, record, ruleOf, terrainAt, tileOf, transferGoods } from './context'
import { terrainIs } from './landscapes'
import { area, distance } from './geometry'
import { allied } from './diplomacy'
import { cancelJob, dropCargo, dropToGround } from './logistics'
import { changeProfession, effects, finish, finishers, start } from './settlers'
import { completions, population, specialistCandidates } from './workforce'
import { canReach, enterable, route } from './routing'
import { applyVisibility } from './perception'

/** Resolve previously unclaimed ground goods once after a border change.
 * Player-owned piles retain their owner, even when the border later moves. */
export function claimSupplies(ctx: Context): void {
  if (!ctx.state.ledger[0]) return
  for (const pile of ctx.state.stacks.values()) {
    if (pile.owner !== 0 || pile.role !== 'ground') continue
    const owner = ctx.state.map.owner[pile.tile]!
    if (!owner) continue
    transferGoods(ctx, 0, owner, pile.good, pile.amount)
    pile.owner = owner
    emit(ctx, { player: owner, type: 'territory', tile: pile.tile, text: `Claimed ${pile.amount} ${pile.good} on new land` })
  }
}

/** Claims land for a military building. Tiles already owned by another player are never taken here; capture belongs to combat. */
export function claim(ctx: Context, b: Building): void {
  if (!ruleOf(ctx, b).territory) return
  const map = ctx.state.map
  let claimed = 0
  for (const t of held(ctx, b)) if (map.owner[t] === 0) { map.owner[t] = b.owner; changed(ctx, t); claimed++ }
  if (claimed) {
    delete ctx.landPaths
    claimSupplies(ctx)
  }
  if (claimed) emit(ctx, { player: b.owner, type: 'territory', text: `${ruleOf(ctx, b).name} claimed ${claimed} tiles`, entity: b.id })
}
completions.push(claim)

/** How far a tile is from a building in the terms its rule holds land by: squared lattice distance for a reach, steps otherwise. */
export function landDistance(rule: { territoryReach?: number }, from: { x: number, y: number }, to: { x: number, y: number }): number {
  if (rule.territoryReach === undefined) return distance(from, to)
  const dx = to.x - from.x, dy = to.y - from.y
  return dx * dx - dx * dy + dy * dy
}
/** Whether a building's rule gives it the land at a tile. */
export const holds = (rule: { territory?: number, territoryReach?: number }, from: { x: number, y: number }, to: { x: number, y: number }): boolean => !!rule.territory && landDistance(rule, from, to) <= (rule.territoryReach ?? rule.territory)
/** Every tile a building's rule gives it: a disc on the lattice where the rule has a reach, the six-sided area of earlier profiles otherwise. */
export function held(ctx: Context, b: Building): number[] {
  const rule = ruleOf(ctx, b), map = ctx.state.map
  if (!rule.territory) return []
  const reach = rule.territoryReach
  if (reach === undefined) return area(map, b, rule.territory)
  // A disc of squared reach q spans at most sqrt(4q/3) rows and columns either way.
  const bound = Math.ceil(Math.sqrt(reach * 4 / 3)), tiles: number[] = []
  const { width, height } = map, bx = b.x, by = b.y
  const y0 = Math.max(0, by - bound), y1 = Math.min(height - 1, by + bound)
  const x0 = Math.max(0, bx - bound), x1 = Math.min(width - 1, bx + bound)
  for (let y = y0; y <= y1; y++) {
    const dy = y - by, row = y * width
    for (let x = x0; x <= x1; x++) {
      const dx = x - bx
      if (dx * dx - dx * dy + dy * dy <= reach) tiles.push(row + x)
    }
  }
  return tiles
}

/** A tile is part of the player's land when owned and connected to it; pioneers extend only from owned border tiles. */
export function borders(ctx: Context, owner: number, tile: number): boolean {
  const map = ctx.state.map, mapOwner = map.owner
  if (mapOwner[tile] !== 0) return false
  const { width, height } = map
  const x = tile % width, y = Math.floor(tile / width)
  return (y > 0 && mapOwner[tile - width] === owner)
    || (x + 1 < width && mapOwner[tile + 1] === owner)
    || (x + 1 < width && y + 1 < height && mapOwner[tile + width + 1] === owner)
    || (y + 1 < height && mapOwner[tile + width] === owner)
    || (x > 0 && mapOwner[tile - 1] === owner)
    || (x > 0 && y > 0 && mapOwner[tile - width - 1] === owner)
}

/**
 * Dispatches specialists: carriers equipped with the specialist's tool walk to
 * the target without territory restriction and start their duty program.
 */
export function dispatch(ctx: Context, owner: number, profession: 'geologist' | 'pioneer', target: number, count: number, settler?: number, muster = false): number {
  const rule = ctx.profession.get(profession)!
  let sent = 0
  const goal = pointAt(ctx, target)
  const routing = ctx.rules.specialistDispatch === 'reachable'
  const reachesDuty = (from: number): boolean => !routing || canReach(ctx, from, target, 0, false)
  const ready: Settler[] = []
  const people = population(ctx, owner)
  for (let i = 0; i < people.length; i++) {
    const s = people[i]!
    if ((settler === undefined || s.id === settler) && s.profession === profession && !s.program && !s.inside && !s.aboard && !s.workplace && reachesDuty(tileOf(ctx, s))) ready.push(s)
  }
  if (ready.length > 1) ready.sort((a, b) => distance(a, goal) - distance(b, goal) || a.id - b.id)
  const assign = (s: Settler): void => {
    if (muster) start(ctx, s, 'muster', target, [{ op: 'go', tile: target }])
    else start(ctx, s, 'duty', target, duty(ctx, s, target))
    sent++
  }
  for (let i = 0, n = Math.min(count, ready.length); i < n; i++) assign(ready[i]!)
  if (sent >= count || settler !== undefined) return sent
  for (let i = sent; i < count; i++) {
    const carriers = specialistCandidates(ctx, owner, people)
    if (!carriers.length) break
    if (rule.tool === null) {
      let bestCarrier: Settler | undefined, bestDist = Infinity
      for (let ci = 0; ci < carriers.length; ci++) {
        const c = carriers[ci]!
        const d = distance(c, goal)
        if (d > bestDist || (d === bestDist && bestCarrier && c.id >= bestCarrier.id)) continue
        if (reachesDuty(tileOf(ctx, c))) { bestDist = d; bestCarrier = c }
      }
      if (!bestCarrier) break
      changeProfession(ctx, bestCarrier, profession); assign(bestCarrier); continue
    }
    const canEquip = (s: Settler, tile: number): boolean => !routing || canReach(ctx, tileOf(ctx, s), tile, owner, false)
    const toolSources: typeof ctx.state.stacks extends Map<number, infer V> ? V[] : never = []
    for (const st of ctx.state.stacks.values()) {
      if (st.owner === owner && st.good === rule.tool && available(st) > 0 && st.role !== 'input' && st.role !== 'construction') toolSources.push(st)
    }
    if (toolSources.length > 1) toolSources.sort((a, b) => distance(pointAt(ctx, a.tile), goal) - distance(pointAt(ctx, b.tile), goal) || a.id - b.id)
    let source: typeof toolSources[number] | undefined
    for (let si = 0; si < toolSources.length; si++) {
      const cand = toolSources[si]!
      if (reachesDuty(cand.tile) && carriers.some(s => canEquip(s, cand.tile))) { source = cand; break }
    }
    if (!source) { emit(ctx, { player: owner, type: 'shortage', text: `No ${rule.tool} available for a ${profession}` }); break }
    const from = pointAt(ctx, source.tile)
    let s: Settler | undefined, sDist = Infinity
    for (let ci = 0; ci < carriers.length; ci++) {
      const c = carriers[ci]!
      const d = distance(c, from)
      if (d > sDist || (d === sDist && s && c.id >= s.id)) continue
      if (canEquip(c, source.tile)) { sDist = d; s = c }
    }
    const chosen = s!
    const job: Job = { id: nextId(ctx), kind: 'equip', owner, tool: rule.tool, source: source.id, settler: chosen.id, profession, building: 0, picked: false }
    ctx.state.jobs.set(job.id, job); source.reservedOut++
    start(ctx, chosen, 'specialist', job.id, [{ op: 'go', tile: source.tile }, { op: 'do', effect: 'pickup', args: { job: job.id } }, { op: 'do', effect: 'arm', args: { job: job.id, target, ...(muster ? { muster: 1 } : {}) } }])
    sent++
  }
  return sent
}

/**
 * Turns idle specialists back into carriers (manual: Occupations, "changes
 * pioneers back to carriers"). A specialist on duty, walking or carrying keeps
 * working; the tool he was given is set down beside him as a good again.
 * Returns how many were turned back.
 */
export function dismiss(ctx: Context, owner: number, profession: string, count: number, settler?: number): number {
  const idle = population(ctx, owner).filter(s => (settler === undefined || s.id === settler)
    && (!ctx.rules.ferryCrews || s.profession !== 'pioneer' || ctx.state.map.owner[tileOf(ctx, s)] === owner)
    && (!ctx.rules.geologistOrders || s.profession !== 'geologist' || ctx.state.map.owner[tileOf(ctx, s)] === owner)
    && (!ctx.rules.thiefOrders || !s.thief || ctx.state.map.owner[tileOf(ctx, s)] === owner)
    && s.profession === profession && !s.inside && !s.aboard && !s.cargo && s.action !== 'walking' && (!s.program || s.diagnostic === 'duty complete')).sort((a, b) => a.id - b.id)
  let done = 0
  for (const s of idle.slice(0, count)) {
    s.program = null
    if (s.tool) {
      const tool = s.tool, left = dropToGround(ctx, owner, tileOf(ctx, s), tool, 1)
      // With no ground nearby the tool stays in his hands, still equipment.
      if (left) continue
      record(ctx, owner, 'recovered', tool, 1)
      s.tool = null
    }
    delete s.thief
    changeProfession(ctx, s, 'carrier')
    s.diagnostic = null
    done++
  }
  return done
}

const duty = (ctx: Context, s: Settler, target: number): Op[] =>
  s.profession === 'geologist'
    ? [{ op: 'go', tile: target }, { op: 'work', ticks: ctx.rules.survey.work }, { op: 'do', effect: 'survey', args: { center: target } }]
    : [{ op: 'go', tile: target }, { op: 'work', ticks: ctx.rules.territory.pioneerWork }, { op: 'do', effect: 'pioneer', args: { center: target } }]

/** Release the original hammer reservation only while its carrier is still on the way. */
export function cancelSurvey(ctx: Context, owner: number, settler: number, jobId: number): boolean {
  const s = ctx.state.settlers.get(settler), job = ctx.state.jobs.get(jobId)
  if (!s || s.owner !== owner || s.profession !== 'carrier' || s.cargo || s.program?.kind !== 'specialist'
    || s.program.ref !== jobId || job?.kind !== 'equip' || job.owner !== owner || job.settler !== settler
    || job.profession !== 'geologist' || job.picked) return false
  finish(ctx, s, true, null)
  return true
}

/** Keep the current assignment until the new destination is reachable.
 * A walking specialist always completes the step already in progress. */
export function orderGeologist(ctx: Context, owner: number, settler: number, target: number | null): string | null {
  const s = ctx.state.settlers.get(settler)
  if (!s || s.owner !== owner || s.profession !== 'geologist' || s.inside || s.aboard || s.workplace || s.cargo)
    return 'Choose one of your geologists on land.'
  if (s.program && !['duty', 'survey-home', 'settle'].includes(s.program.kind)) return 'This geologist is busy.'
  const from = s.next >= 0 ? s.next : tileOf(ctx, s)
  if (target === null) {
    if (!returnGeologist(ctx, s, from)) return 'No land route home. The survey order is unchanged.'
    return null
  }
  const plan = route(ctx, from, target)
  if (!plan.ok) return 'The geologist cannot reach that survey area.'
  start(ctx, s, 'duty', target, duty(ctx, s, target))
  s.path = plan.path
  return null
}

function returnGeologist(ctx: Context, s: Settler, from: number): boolean {
  const plan = route(ctx, from, from, { destinationOwner: s.owner })
  const path = plan.ok ? plan.path : plan.reason === 'search-limit' ? routeToStronghold(ctx, s.owner, from) : null
  if (!path) return false
  const home = path.at(-1) ?? from
  start(ctx, s, 'survey-home', home, [{ op: 'go', tile: home }])
  s.path = path
  return true
}

// On a large map the radial search can run out of tiles before reaching
// any border. Aim bounded searches at up to three nearby strongholds.
function routeToStronghold(ctx: Context, owner: number, from: number): number[] | null {
  const origin = pointAt(ctx, from)
  const forts = [...ctx.state.buildings.values()]
    .filter(b => b.owner === owner && b.phase === 'active' && ruleOf(ctx, b).territory)
    .sort((a, b) => distance(origin, a) - distance(origin, b) || a.id - b.id)
  for (const fort of forts.slice(0, 3)) {
    const plan = route(ctx, from, doorOf(ctx, fort))
    if (!plan.ok) continue
    const border = plan.path.findIndex(tile => ctx.state.map.owner[tile] === owner)
    if (border >= 0) return plan.path.slice(0, border + 1)
  }
  return null
}

finishers.set('survey-home', (ctx, s, _program, ok) => {
  const tile = tileOf(ctx, s)
  if (ok && ctx.state.map.owner[tile] === s.owner) return
  // A fort may have fallen or the route may have closed during the return.
  if (returnGeologist(ctx, s, tile)) return
  s.diagnostic = 'no route home'
  emit(ctx, { player: s.owner, type: 'survey-stranded', entity: s.id, tile, text: 'A geologist cannot reach home.' })
})

effects.set('arm', (ctx, s, args) => {
  const job = ctx.state.jobs.get(Number(args.job))
  if (!job || job.kind !== 'equip' || s.cargo !== job.tool) return false
  s.cargo = null; s.tool = job.tool
  record(ctx, s.owner, 'equipped', job.tool!, 1)
  changeProfession(ctx, s, job.profession)
  ctx.state.jobs.delete(job.id)
  const target = Number(args.target)
  s.program = ctx.rules.ferryCrews && args.muster === 1 && s.profession === 'pioneer'
    ? { kind: 'muster', ref: target, steps: [{ op: 'go', tile: target }], pc: 0 }
    : { kind: 'duty', ref: target, steps: duty(ctx, s, target), pc: 0 }
  return true
})

finishers.set('specialist', (ctx, s, program, _ok, reason) => {
  const job = ctx.state.jobs.get(program.ref)
  if (job) cancelJob(ctx, job, reason ?? 'interrupted')
  if (s.cargo) dropCargo(ctx, s)
})

/** Geologists survey the tile they stand on, leaving a sign with the player's knowledge of the deposit. */
effects.set('survey', (ctx, s) => {
  const tile = tileOf(ctx, s), map = ctx.state.map, player = ctx.state.players[s.owner - 1]!
  if (!terrainIs(terrainAt(ctx, tile), 'mountain')) return true
  const good = map.resource[tile] ? ctx.rules.goods[map.resource[tile]! - 1]! : null
  player.signs = player.signs.filter(sign => sign.tile !== tile && sign.until > ctx.state.tick)
  player.signs.push({ tile, good, amount: good ? map.resourceAmount[tile]! : 0, until: ctx.state.tick + ctx.rules.survey.signTicks })
  if (player.signs.length > 512) player.signs.splice(0, player.signs.length - 512)
  return true
})

/** True when a pioneer stands on unowned land separated from the player's existing land (founding a new island colony). */
function canFoundColony(ctx: Context, owner: number, tile: number): boolean {
  const map = ctx.state.map, mapOwner = map.owner
  if (mapOwner[tile] !== 0 || !ctx.rules.buildings.some(b => b.shipyard)) return false
  const { width, height } = map, cx = tile % width, cy = Math.floor(tile / width)
  const y0 = Math.max(0, cy - 8), y1 = Math.min(height - 1, cy + 8)
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy, row = y * width
    const x0 = Math.max(0, cx + (dy >= 0 ? dy - 8 : -8))
    const x1 = Math.min(width - 1, cx + (dy >= 0 ? 8 : 8 + dy))
    for (let x = x0; x <= x1; x++) if (mapOwner[row + x] === owner) return false
  }
  // Check whether any existing building of this player is reachable on foot; if not, this is a separate landmass.
  let anyOwn: Building | undefined
  for (const b of ctx.state.buildings.values()) { if (b.owner === owner) { anyOwn = b; break } }
  if (!anyOwn) return true
  return !route(ctx, tile, tileOf(ctx, anyOwn), { adjacent: true, limit: 8000 }).ok
}

effects.set('pioneer', (ctx, s) => {
  const tile = tileOf(ctx, s)
  const surveying = s.program?.kind === 'claim-site'
  if (surveying && (!s.plot || s.profession !== 'pioneer' || !ctx.rules.pioneerSites)) return false
  if (borders(ctx, s.owner, tile) || (!surveying && canFoundColony(ctx, s.owner, tile))) {
    ctx.state.map.owner[tile] = s.owner
    claimSupplies(ctx)
    delete ctx.landPaths
    changed(ctx, tile)
    emit(ctx, { player: s.owner, type: 'territory', text: 'A pioneer claimed new land', tile })
  }
  return true
})

let dutyCandTiles = new Int32Array(256)
let dutyCandDists = new Int32Array(256)

/** Specialists keep working around their assignment until recalled, moving to the next unsurveyed or unclaimed tile. */
finishers.set('duty', (ctx, s, program, ok) => {
  if (!ok) return
  const map = ctx.state.map, { width, height } = map
  const ref = program.ref, cy = (ref / width) | 0, cx = ref - cy * width
  const isGeo = s.profession === 'geologist'
  const radius = isGeo ? ctx.rules.survey.radius : ctx.rules.territory.pioneerRadius + 2
  let surveyed: Set<number> | null = null
  if (isGeo) {
    const player = ctx.state.players[s.owner - 1]!, tick = ctx.state.tick
    surveyed = new Set<number>()
    for (let i = 0; i < player.signs.length; i++) {
      const sign = player.signs[i]!
      if (sign.until > tick) surveyed.add(sign.tile)
    }
  }
  const sx = s.x, sy = s.y, owner = s.owner, terrainArr = map.terrain, terrains = ctx.terrain
  const y0 = cy - radius > 0 ? cy - radius : 0
  const y1 = cy + radius < height - 1 ? cy + radius : height - 1
  let count = 0
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy
    const rx0 = cx + (dy >= 0 ? dy - radius : -radius)
    const rx1 = cx + (dy >= 0 ? radius : radius + dy)
    const x0 = rx0 > 0 ? rx0 : 0
    const x1 = rx1 < width - 1 ? rx1 : width - 1
    const row = y * width
    for (let x = x0; x <= x1; x++) {
      const t = row + x
      if (isGeo ? (!terrainIs(terrains[terrainArr[t]!]!, 'mountain') || surveyed!.has(t)) : !borders(ctx, owner, t)) continue
      const dx = x - sx, sdy = y - sy
      const dist = (dx >= 0) === (sdy >= 0)
        ? (dx < 0 ? (-dx > -sdy ? -dx : -sdy) : (dx > sdy ? dx : sdy))
        : (dx < 0 ? -dx : dx) + (sdy < 0 ? -sdy : sdy)
      if (count === dutyCandTiles.length) {
        const cap = dutyCandTiles.length * 2
        const nt = new Int32Array(cap), nd = new Int32Array(cap)
        nt.set(dutyCandTiles); nd.set(dutyCandDists)
        dutyCandTiles = nt; dutyCandDists = nd
      }
      // Insertion-sort in exact (dist, tile) ascending order as tiles arrive in ascending tile order.
      let pos = count++
      while (pos > 0 && (dist < dutyCandDists[pos - 1]! || (dist === dutyCandDists[pos - 1]! && t < dutyCandTiles[pos - 1]!))) {
        dutyCandDists[pos] = dutyCandDists[pos - 1]!
        dutyCandTiles[pos] = dutyCandTiles[pos - 1]!
        pos--
      }
      dutyCandDists[pos] = dist
      dutyCandTiles[pos] = t
    }
  }
  const checkReach = ctx.rules.specialistRouting === 'reachable'
  const fromTile = sy * width + sx
  let next: number | undefined
  for (let i = 0; i < count; i++) {
    const t = dutyCandTiles[i]!
    if (!checkReach || (enterable(ctx, t, 0, t) && canReach(ctx, fromTile, t, 0, false))) { next = t; break }
  }
  if (next === undefined) { s.diagnostic = 'duty complete'; return }
  start(ctx, s, 'duty', program.ref, [{ op: 'go', tile: next }, { op: 'work', ticks: isGeo ? ctx.rules.survey.work : ctx.rules.territory.pioneerWork }, { op: 'do', effect: isGeo ? 'survey' : 'pioneer', args: { center: program.ref } }])
})

let visibilityScratch = new Uint8Array(0)
let visionOriginStamp = new Uint32Array(0)
let visionOriginGen = 0

interface StaticBuildingVisionEntry {
  allyMask: number
  sig: number
  version: number
  mask: Uint8Array
  covered: Uint8Array
  minY: number
  maxY: number
}
interface StaticBuildingVisionCache {
  size: number
  layers: Map<number, StaticBuildingVisionEntry>
}
interface PlayerVisionMemo {
  minY: number
  maxY: number
  entry: StaticBuildingVisionEntry | null
  entryVersion: number
  allyMask: number
  fullReveal: boolean
  dynCount: number
  dynX: Int32Array
  dynY: Int32Array
  dynR: Int32Array
}
const buildingVisionCache = new WeakMap<Context, StaticBuildingVisionCache>()
const playerVisionRows = new WeakMap<Context, Map<number, PlayerVisionMemo>>()
const visBuildingsByOwner = new Map<number, Building[]>()
const visSettlersByOwner = new Map<number, Settler[]>()

let dynamicVisionX = new Int32Array(256)
let dynamicVisionY = new Int32Array(256)
let dynamicVisionR = new Int32Array(256)

/** Recomputes what each player can currently see and permanently records what it has explored. */
export function updateVisibility(ctx: Context): void {
  const map = ctx.state.map, { width, height } = map, size = width * height
  if (visibilityScratch.length < size) {
    visibilityScratch = new Uint8Array(size)
    visionOriginStamp = new Uint32Array(size)
    visionOriginGen = 0
  }
  const visible = visibilityScratch.subarray(0, size)
  const settlerVision = ctx.rules.visibility.settler
  const maxDim = Math.max(width, height)
  const markInto = (dst: Uint8Array, cx: number, cy: number, radius: number): void => {
    const y0 = Math.max(0, cy - radius), y1 = Math.min(height - 1, cy + radius)
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy
      const x0 = Math.max(0, cx + (dy >= 0 ? dy - radius : -radius))
      const x1 = Math.min(width - 1, cx + (dy >= 0 ? radius : radius + dy))
      if (x0 <= x1) dst.fill(1, y * width + x0, y * width + x1 + 1)
    }
  }
  let cache = buildingVisionCache.get(ctx)
  if (!cache || cache.size !== size) {
    cache = { size, layers: new Map() }
    buildingVisionCache.set(ctx, cache)
  }
  let prevRowsMap = playerVisionRows.get(ctx)
  if (!prevRowsMap) { prevRowsMap = new Map(); playerVisionRows.set(ctx, prevRowsMap) }

  // Bucket buildings and settlers by owner once instead of scanning all entities per player.
  for (const list of visBuildingsByOwner.values()) list.length = 0
  for (const b of ctx.state.buildings.values()) {
    let list = visBuildingsByOwner.get(b.owner)
    if (!list) { list = []; visBuildingsByOwner.set(b.owner, list) }
    list.push(b)
  }
  for (const list of visSettlersByOwner.values()) list.length = 0
  for (const s of ctx.state.settlers.values()) {
    if (s.aboard) continue
    let list = visSettlersByOwner.get(s.owner)
    if (!list) { list = []; visSettlersByOwner.set(s.owner, list) }
    list.push(s)
  }

  for (const player of ctx.state.players) {
    if (player.controller === 'observer') {
      const prevObs = prevRowsMap.get(player.id)
      if (!prevObs || !prevObs.fullReveal || prevObs.entry !== null) {
        visible.fill(1)
        prevRowsMap.set(player.id, { minY: 0, maxY: height - 1, entry: null, entryVersion: 0, allyMask: 0, fullReveal: true, dynCount: 0, dynX: new Int32Array(0), dynY: new Int32Array(0), dynR: new Int32Array(0) })
        applyVisibility(ctx, player, visible)
      }
      continue
    }
    if (++visionOriginGen === 0xFFFFFFFF) { visionOriginStamp.fill(0); visionOriginGen = 1 }
    const gen = visionOriginGen
    let allyMask = 1 << player.id
    for (const other of ctx.state.players) if (other.id !== player.id && allied(ctx.state, player.id, other.id)) allyMask |= 1 << other.id

    // Per-player building vision signature (phase transitions do not alter rule.vision).
    let sig = 0x811C9DC5 | 0
    for (let pi = 0; pi < ctx.state.players.length; pi++) {
      const oid = ctx.state.players[pi]!.id
      if ((allyMask & (1 << oid)) === 0) continue
      const bList = visBuildingsByOwner.get(oid)
      if (!bList) continue
      for (let bi = 0; bi < bList.length; bi++) {
        const b = bList[bi]!
        sig = Math.imul(sig ^ b.id, 0x01000193)
        sig = Math.imul(sig ^ ((b.x << 16) ^ (b.y << 6) ^ ruleOf(ctx, b).vision), 0x01000193)
      }
    }

    let entry = cache.layers.get(player.id)
    if (!entry) {
      entry = { allyMask: -1, sig: sig ^ 1, version: 0, mask: new Uint8Array(size), covered: new Uint8Array(size), minY: height, maxY: -1 }
      cache.layers.set(player.id, entry)
    }
    if (entry.allyMask !== allyMask || entry.sig !== sig) {
      entry.mask.fill(0)
      entry.covered.fill(0)
      let bMinY = height, bMaxY = -1
      for (let pi = 0; pi < ctx.state.players.length; pi++) {
        const oid = ctx.state.players[pi]!.id
        if ((allyMask & (1 << oid)) === 0) continue
        const bList = visBuildingsByOwner.get(oid)
        if (!bList) continue
        for (let bi = 0; bi < bList.length; bi++) {
          const b = bList[bi]!
          const v = ruleOf(ctx, b).vision
          const y0 = Math.max(0, b.y - v), y1 = Math.min(height - 1, b.y + v)
          if (y0 < bMinY) bMinY = y0
          if (y1 > bMaxY) bMaxY = y1
          markInto(entry.mask, b.x, b.y, v)
          // Any settler standing within (v - settlerVision) of a building has its entire
          // vision disk contained inside `mask` by the hex triangle inequality.
          if (v >= settlerVision) markInto(entry.covered, b.x, b.y, v - settlerVision)
        }
      }
      entry.allyMask = allyMask
      entry.sig = sig
      entry.minY = bMinY
      entry.maxY = bMaxY
      entry.version++
    }

    // Collect uncovered dynamic vision sources first so we know the exact active row span
    // before copying `entry.mask` or scanning `applyVisibility`.
    let curMinY = entry.minY, curMaxY = entry.maxY
    let dynCount = 0
    let fullReveal = false
    const pushDyn = (x: number, y: number, r: number): void => {
      if (dynCount >= dynamicVisionX.length) {
        const nextLen = dynamicVisionX.length * 2
        const nx = new Int32Array(nextLen); nx.set(dynamicVisionX); dynamicVisionX = nx
        const ny = new Int32Array(nextLen); ny.set(dynamicVisionY); dynamicVisionY = ny
        const nr = new Int32Array(nextLen); nr.set(dynamicVisionR); dynamicVisionR = nr
      }
      dynamicVisionX[dynCount] = x
      dynamicVisionY[dynCount] = y
      dynamicVisionR[dynCount] = r
      dynCount++
      const y0 = y - r < 0 ? 0 : y - r
      const y1 = y + r >= height ? height - 1 : y + r
      if (y0 < curMinY) curMinY = y0
      if (y1 > curMaxY) curMaxY = y1
    }

    const covered = entry.covered
    for (let pi = 0; pi < ctx.state.players.length; pi++) {
      const oid = ctx.state.players[pi]!.id
      if ((allyMask & (1 << oid)) === 0) continue
      const sList = visSettlersByOwner.get(oid)
      if (!sList) continue
      for (let si = 0; si < sList.length; si++) {
        const s = sList[si]!
        const t = s.y * width + s.x
        if (covered[t] === 1) continue
        if (visionOriginStamp[t] === gen) continue
        visionOriginStamp[t] = gen
        pushDyn(s.x, s.y, settlerVision)
      }
    }
    const siegeList = ctx.state.siege
    if (siegeList) {
      for (let i = 0; i < siegeList.length; i++) {
        const eng = siegeList[i]!
        if ((allyMask & (1 << eng.owner)) === 0) continue
        const t = eng.y * width + eng.x
        if (covered[t] === 1 || visionOriginStamp[t] === gen) continue
        visionOriginStamp[t] = gen
        pushDyn(eng.x, eng.y, settlerVision)
      }
    }
    const shipList = ctx.state.ships
    if (shipList) {
      const shipR = settlerVision + 2
      for (let i = 0; i < shipList.length; i++) {
        const ship = shipList[i]!
        if ((allyMask & (1 << ship.owner)) !== 0) pushDyn(ship.x, ship.y, shipR)
      }
    }
    const donkeyList = ctx.state.donkeys
    if (donkeyList) {
      for (let i = 0; i < donkeyList.length; i++) {
        const d = donkeyList[i]!
        if ((allyMask & (1 << d.owner)) === 0) continue
        const t = d.y * width + d.x
        if (covered[t] === 1 || visionOriginStamp[t] === gen) continue
        visionOriginStamp[t] = gen
        pushDyn(d.x, d.y, settlerVision)
      }
    }
    // A Magic Eye (or Amazon Disperse Fog) keeps its land in sight for the caster and allied teammates until it closes.
    const eyeList = ctx.state.eyes
    if (eyeList) {
      const tick = ctx.state.tick
      for (let i = 0; i < eyeList.length; i++) {
        const eye = eyeList[i]!
        if ((allyMask & (1 << eye.player)) === 0 || eye.until <= tick) continue
        if (eye.radius >= maxDim) { fullReveal = true; curMinY = 0; curMaxY = height - 1 }
        else {
          const ex = eye.tile % width
          pushDyn(ex, (eye.tile - ex) / width, eye.radius)
        }
      }
    }

    const prevRange = prevRowsMap.get(player.id)
    if (prevRange && prevRange.entry === entry && prevRange.entryVersion === entry.version && prevRange.allyMask === allyMask && prevRange.fullReveal === fullReveal && prevRange.dynCount === dynCount) {
      let same = true
      if (!fullReveal && dynCount > 0) {
        const px = prevRange.dynX, py = prevRange.dynY, pr = prevRange.dynR
        for (let i = 0; i < dynCount; i++) {
          if (px[i] !== dynamicVisionX[i] || py[i] !== dynamicVisionY[i] || pr[i] !== dynamicVisionR[i]) { same = false; break }
        }
      }
      if (same) continue
    }

    const spanMinY = prevRange ? (prevRange.minY < curMinY ? prevRange.minY : curMinY) : 0
    const spanMaxY = prevRange ? (prevRange.maxY > curMaxY ? prevRange.maxY : curMaxY) : height - 1
    if (prevRange) {
      prevRange.minY = curMinY
      prevRange.maxY = curMaxY
      prevRange.entry = entry
      prevRange.entryVersion = entry.version
      prevRange.allyMask = allyMask
      prevRange.fullReveal = fullReveal
      prevRange.dynCount = dynCount
      if (!fullReveal && dynCount > 0) {
        if (prevRange.dynX.length < dynCount) {
          const cap = Math.max(dynCount, 16)
          prevRange.dynX = new Int32Array(cap)
          prevRange.dynY = new Int32Array(cap)
          prevRange.dynR = new Int32Array(cap)
        }
        prevRange.dynX.set(dynamicVisionX.subarray(0, dynCount))
        prevRange.dynY.set(dynamicVisionY.subarray(0, dynCount))
        prevRange.dynR.set(dynamicVisionR.subarray(0, dynCount))
      }
    }
    else {
      const cap = !fullReveal && dynCount > 0 ? Math.max(dynCount, 16) : 0
      const dynX = new Int32Array(cap), dynY = new Int32Array(cap), dynR = new Int32Array(cap)
      if (!fullReveal && dynCount > 0) {
        dynX.set(dynamicVisionX.subarray(0, dynCount))
        dynY.set(dynamicVisionY.subarray(0, dynCount))
        dynR.set(dynamicVisionR.subarray(0, dynCount))
      }
      prevRowsMap.set(player.id, { minY: curMinY, maxY: curMaxY, entry, entryVersion: entry.version, allyMask, fullReveal, dynCount, dynX, dynY, dynR })
    }

    if (spanMinY > spanMaxY) continue
    const startTile = spanMinY * width
    const endTile = (spanMaxY + 1) * width
    if (fullReveal) {
      visible.fill(1, startTile, endTile)
      applyVisibility(ctx, player, visible, startTile, endTile)
    }
    else if (dynCount === 0) {
      applyVisibility(ctx, player, entry.mask, startTile, endTile)
    }
    else {
      visible.set(entry.mask.subarray(startTile, endTile), startTile)
      for (let i = 0; i < dynCount; i++) {
        markInto(visible, dynamicVisionX[i]!, dynamicVisionY[i]!, dynamicVisionR[i]!)
      }
      applyVisibility(ctx, player, visible, startTile, endTile)
    }
  }
}
