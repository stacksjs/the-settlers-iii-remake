import type { Context } from './context'
import type { Building, Job, Op, Settler, Stack } from './state'
import { available, changed, deleteStack, doorOf, emit, footprint, nextId, occupy, offsetTile, passable, pointAt, record, ruleOf, tileOf } from './context'
import { residenceCapacityFor } from './hardcore'
import { DIRECTIONS, distance, neighbours } from './geometry'
import { cancelJob, dropCargo, dropToGround, invalidateSortedBuildings } from './logistics'
import { changeProfession, effects, finishers, halt, spawn, start } from './settlers'
import { route } from './routing'

const SITE_CREW = { digger: 2, builder: 2 }

/** The same stable ordering used by staffing and competing deliveries. */
export function constructionQueue(ctx: Context, owner: number): Building[] {
  const sites: Building[] = []
  for (const b of ctx.state.buildings.values()) if (b.owner === owner && b.phase !== 'active') sites.push(b)
  if (sites.length > 1) sites.sort((a, b) => a.order - b.order || a.id - b.id)
  return sites
}

/** Rotate this player's existing site slots. Jobs and materials already
 * reserved for a different site stay with that site. */
export function prioritizeSite(ctx: Context, site: Building): string | null {
  const queue = constructionQueue(ctx, site.owner)
  const index = queue.indexOf(site)
  if (index < 0) return 'Choose an unfinished site.'
  if (index === 0) return null
  const slots = queue.map(b => b.order)
  const tied = slots.some((value, i) => i > 0 && value === slots[i - 1])
  queue.splice(index, 1)
  queue.unshift(site)
  // Imported ties already have a stable id ordering. Give just these
  // unfinished sites distinct positions if their old slots cannot express it.
  queue.forEach((item, i) => { item.order = tied ? i + 1 : slots[i]! })
  invalidateSortedBuildings(ctx)
  return null
}

export function population(ctx: Context, owner: number): Settler[] {
  const list: Settler[] = []
  for (const s of ctx.state.settlers.values()) if (s.owner === owner) list.push(s)
  return list
}
// A settler aboard a ferry is at sea: no work reaches him until he lands.
export const freeForWork = (s: Settler): boolean => !s.program && !s.workplace && !s.inside && !s.aboard && !s.cargo

/** Releases a settler from its workplace or site without losing anything it holds. */
export function release(ctx: Context, s: Settler, reason: string): void {
  delete s.plot
  const program = s.program
  if (program) {
    const job = program.kind === 'equip' || program.kind === 'enlist' || program.kind === 'deliver' ? ctx.state.jobs.get(program.ref) : undefined
    s.program = null
    if (job) cancelJob(ctx, job, reason)
  }
  const b = ctx.state.buildings.get(s.workplace)
  if (b) { if (b.worker === s.id) b.worker = 0; b.workers = b.workers.filter(id => id !== s.id) }
  s.workplace = 0
  if (s.inside) {
    // Leave by the door; if another settler stands there, step to the nearest free tile.
    const door = b ? doorOf(ctx, b) : tileOf(ctx, s)
    s.inside = 0
    const p = pointAt(ctx, ctx.index.settlerAt[door] === 0 ? door : (nearestFree(ctx, door) ?? door))
    s.x = p.x; s.y = p.y
    occupy(ctx, s, tileOf(ctx, s))
  }
  if (s.cargo) dropCargo(ctx, s)
  // Detach first so a cancelled work program cannot send this released
  // worker back to its old building. Its owner still releases resource
  // claims, doorstep reservations and any interrupted recruitment order.
  if (program) finishers.get(program.kind)?.(ctx, s, program, false, reason)
  halt(s); s.diagnostic = reason
}

function nearestFree(ctx: Context, tile: number): number | null {
  const { width, height } = ctx.state.map, x = tile % width, y = (tile - x) / width
  for (let i = 0; i < 6; i++) {
    const nx = x + DIRECTIONS[i]![0], ny = y + DIRECTIONS[i]![1]
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
    const n = ny * width + nx
    if (passable(ctx, n) && ctx.index.settlerAt[n] === 0) return n
  }
  return null
}

function toolOffers(ctx: Context, owner: number, tool: string): Stack[] {
  const list: Stack[] = []
  for (const s of ctx.state.stacks.values()) {
    if (s.owner === owner && s.good === tool && available(s) > 0 && (s.role === 'output' || s.role === 'storage' || s.role === 'ground')) list.push(s)
  }
  return list
}

/** A reserved tool commits its carrier to the new profession before pickup. */
export function assignedProfession(ctx: Context, s: Settler): string {
  const job = s.program && (s.program.kind === 'equip' || s.program.kind === 'enlist' || (ctx.rules.carrierReserve && s.program.kind === 'specialist')) ? ctx.state.jobs.get(s.program.ref) : undefined
  return job?.kind === 'equip' && job.settler === s.id ? job.profession : s.profession
}

export function carrierReserve(ctx: Context, owner: number, people?: readonly Settler[]) {
  const player = ctx.state.players[owner - 1]!
  let total = 0, remaining = 0
  if (people) {
    total = people.length
    for (let i = 0; i < total; i++) {
      const p = people[i]!
      if (p.profession === 'carrier' && (!p.program || assignedProfession(ctx, p) === 'carrier')) remaining++
    }
  }
  else {
    for (const person of ctx.state.settlers.values()) {
      if (person.owner !== owner) continue
      total++
      if (person.profession === 'carrier' && (!person.program || assignedProfession(ctx, person) === 'carrier')) remaining++
    }
  }
  const minimum = Math.ceil(total * player.settings.carrierRatio / 100)
  // Highest whole percentage that frees one assignment while keeping
  // at least one carrier. Manual settings still allow a zero minimum.
  const ratio = total ? Math.floor((remaining - 1) * 100 / total) : 0
  return { remaining, minimum, releaseRatio: remaining <= minimum && ratio > 0 ? ratio : null }
}

export function carriersToSpare(ctx: Context, owner: number, people?: readonly Settler[]): number {
  const { remaining, minimum } = carrierReserve(ctx, owner, people)
  return remaining - minimum
}

/** Travelling carriers still count toward the reserve, but cannot be reassigned.
 * Historical specialist orders reserved their full quota out of idle carriers. */
export function specialistCandidates(ctx: Context, owner: number, people: Settler[]): Settler[] {
  const idle = people.filter(s => s.profession === 'carrier' && freeForWork(s))
  const { remaining, minimum } = carrierReserve(ctx, owner, people)
  return (ctx.rules.carrierReserve ? remaining : idle.length) > minimum ? idle : []
}

/**
 * Staffs a workplace or construction site with a settler of the profession.
 * Prefers an unemployed settler who already has the profession, then equips a
 * carrier with the required tool. Returns a shortage description when neither
 * is possible, so no phantom worker is ever assigned.
 */
export function recruit(ctx: Context, b: Building, profession: string, steps: (s: Settler) => Op[], kind: string): string | null {
  const owner = b.owner, at = pointAt(ctx, doorOf(ctx, b))
  const byDistance = (a: Settler, c: Settler): number => distance(a, at) - distance(c, at) || a.id - c.id
  const routing = ctx.rules.staffingRouting === 'reachable'
  const reaches = (from: number, to: number, adjacent = false): boolean => route(ctx, from, to, { territory: owner, adjacent }).ok
  // Commutes and site work both begin with the ordinary go operation. Inspect
  // its actual destination rather than assuming every building uses its door.
  const reachesWork = (s: Settler, from = tileOf(ctx, s)): boolean => {
    const first = steps(s)[0]
    return first?.op !== 'go' || reaches(from, first.tile, first.adjacent)
  }
  const people = population(ctx, owner)
  let skilled: Settler | undefined
  if (!routing) {
    let bestDist = Infinity
    for (let i = 0; i < people.length; i++) {
      const s = people[i]!
      if (s.profession !== profession || !freeForWork(s)) continue
      const d = distance(s, at)
      if (d < bestDist || (d === bestDist && (!skilled || s.id < skilled.id))) { bestDist = d; skilled = s }
    }
  }
  else {
    const skilledList: Settler[] = []
    for (let i = 0; i < people.length; i++) {
      const s = people[i]!
      if (s.profession === profession && freeForWork(s)) skilledList.push(s)
    }
    if (skilledList.length > 1) skilledList.sort(byDistance)
    for (let i = 0; i < skilledList.length; i++) {
      if (reachesWork(skilledList[i]!)) { skilled = skilledList[i]!; break }
    }
  }
  if (skilled) { assign(b, skilled, profession); start(ctx, skilled, kind, b.id, steps(skilled)); return null }
  if (routing && (profession === 'builder' || profession === 'digger')) {
    const player = ctx.state.players[owner - 1]!
    const limit = profession === 'builder' ? player.settings.builderLimit : player.settings.diggerLimit
    let assignedCount = 0
    for (let i = 0; i < people.length; i++) if (assignedProfession(ctx, people[i]!) === profession) assignedCount++
    if (assignedCount >= limit) return 'crew-limit'
  }
  if (carriersToSpare(ctx, owner, people) < 1) return 'carriers'
  const tool = ctx.profession.get(profession)!.tool
  const carriers: Settler[] = []
  for (let i = 0; i < people.length; i++) {
    const s = people[i]!
    if (s.profession === 'carrier' && freeForWork(s)) carriers.push(s)
  }
  if (!carriers.length) return 'settlers'
  if (tool === null) {
    let carrier: Settler | undefined
    if (!routing) {
      let bestDist = Infinity
      for (let i = 0; i < carriers.length; i++) {
        const s = carriers[i]!
        const d = distance(s, at)
        if (d < bestDist || (d === bestDist && (!carrier || s.id < carrier.id))) { bestDist = d; carrier = s }
      }
    }
    else {
      if (carriers.length > 1) carriers.sort(byDistance)
      for (let i = 0; i < carriers.length; i++) {
        if (reachesWork(carriers[i]!)) { carrier = carriers[i]!; break }
      }
    }
    if (!carrier) return 'unreachable'
    changeProfession(ctx, carrier, profession)
    assign(b, carrier, profession)
    start(ctx, carrier, kind, b.id, steps(carrier))
    return null
  }
  const offers = toolOffers(ctx, owner, tool)
  if (offers.length > 1) offers.sort((a, c) => distance(pointAt(ctx, a.tile), at) - distance(pointAt(ctx, c.tile), at) || a.id - c.id)
  const canEquip = (s: Settler, source: Stack): boolean => !routing || (reaches(tileOf(ctx, s), source.tile) && reachesWork(s, source.tile))
  const source = offers.find(o => !ctx.state.cooldowns.has(`equip:${o.id}:${b.id}`) && carriers.some(s => canEquip(s, o)))
  if (!source) return `tool:${tool}`
  const from = pointAt(ctx, source.tile)
  let carrier: Settler | undefined
  if (!routing) {
    let bestDist = Infinity
    for (let i = 0; i < carriers.length; i++) {
      const s = carriers[i]!
      const d = distance(s, from)
      if (d < bestDist || (d === bestDist && (!carrier || s.id < carrier.id))) { bestDist = d; carrier = s }
    }
  }
  else {
    if (carriers.length > 1) carriers.sort((a, c) => distance(a, from) - distance(c, from) || a.id - c.id)
    for (let i = 0; i < carriers.length; i++) {
      if (canEquip(carriers[i]!, source)) { carrier = carriers[i]!; break }
    }
  }
  const job: Job = { id: nextId(ctx), kind: 'equip', owner, tool, source: source.id, settler: carrier!.id, profession, building: b.id, picked: false }
  ctx.state.jobs.set(job.id, job)
  source.reservedOut++
  assign(b, carrier!, profession)
  start(ctx, carrier!, 'equip', job.id, [{ op: 'go', tile: source.tile }, { op: 'do', effect: 'pickup', args: { job: job.id } }, { op: 'do', effect: 'equip', args: { job: job.id, kind } }])
  return null
}

function assign(b: Building, s: Settler, profession: string): void {
  s.workplace = b.id
  if (profession === 'digger' || profession === 'builder') b.workers.push(s.id)
  else b.worker = s.id
}

effects.set('equip', (ctx, s, args) => {
  const job = ctx.state.jobs.get(Number(args.job))
  if (!job || job.kind !== 'equip' || !job.picked || s.cargo !== job.tool) return false
  // The tool leaves goods accounting and becomes the person's equipment.
  s.cargo = null; s.tool = job.tool
  record(ctx, s.owner, 'equipped', job.tool!, 1)
  changeProfession(ctx, s, job.profession)
  ctx.state.jobs.delete(job.id)
  const b = ctx.state.buildings.get(job.building)
  if (!b) { release(ctx, s, 'workplace gone'); return true }
  // Continue straight into the work program the recruiter asked for.
  const kind = String(args.kind)
  const steps = kind === 'commute' ? commute(ctx, b) : siteSteps(ctx, b, s)
  s.program = { kind, ref: b.id, steps, pc: 0 }
  return true
})

finishers.set('equip', (ctx, s, program, ok, reason) => {
  const job = ctx.state.jobs.get(program.ref)
  if (job) { cancelJob(ctx, job, reason ?? 'interrupted'); if (s.cargo) dropCargo(ctx, s) }
  if (!ok) release(ctx, s, reason ?? 'equip failed')
})

export const commute = (ctx: Context, b: Building): Op[] => [{ op: 'go', tile: doorOf(ctx, b) }, { op: 'enter', building: b.id }]

finishers.set('commute', (ctx, s, _program, ok, reason) => {
  if (!ok) { ctx.state.cooldowns.set(`staff:${s.workplace}`, ctx.state.tick + 200); release(ctx, s, reason ?? 'could not reach workplace') }
})

const workSpotTilesScratch = new Set<number>()
const workSpotOutScratch = new Set<number>()

/** Work spots around a site: free passable tiles bordering the footprint, in stable order. */
export function workSpots(ctx: Context, b: Building): number[] {
  const rule = ruleOf(ctx, b), owners = ctx.state.map.owner
  const defined: number[] = []
  for (let i = 0; i < rule.builders.length; i++) {
    const t = offsetTile(ctx, b, rule.builders[i]!)
    if (passable(ctx, t) && owners[t] === b.owner) defined.push(t)
  }
  if (defined.length) return defined
  const fp = footprint(rule, b)
  const tiles = workSpotTilesScratch
  tiles.clear()
  for (let i = 0; i < fp.length; i++) tiles.add(tileOf(ctx, fp[i]!))
  const spots = workSpotOutScratch
  spots.clear()
  for (const t of tiles) {
    const around = neighbours(ctx.state.map, t)
    for (let i = 0; i < around.length; i++) {
      const n = around[i]!
      if (!tiles.has(n) && passable(ctx, n) && owners[n] === b.owner) spots.add(n)
    }
  }
  return [...spots].sort((a, c) => a - c)
}

function siteSteps(ctx: Context, b: Building, s: Settler): Op[] {
  const spots = workSpots(ctx, b)
  let spot = doorOf(ctx, b)
  for (let i = 0; i < spots.length; i++) {
    const candidate = spots[i]!
    let taken = false
    for (let j = 0; j < b.workers.length; j++) {
      const id = b.workers[j]!
      if (id === s.id) continue
      const op = ctx.state.settlers.get(id)?.program?.steps[0]
      if (op?.op === 'go' && op.tile === candidate) { taken = true; break }
    }
    if (!taken) { spot = candidate; break }
  }
  const rule = ruleOf(ctx, b)
  return s.profession === 'digger'
    ? [{ op: 'go', tile: spot }, { op: 'work', ticks: rule.levelWork }, { op: 'do', effect: 'level', args: { building: b.id } }]
    : [{ op: 'go', tile: spot }, { op: 'work', ticks: rule.buildWork }, { op: 'do', effect: 'build', args: { building: b.id } }]
}

function siteLoop(ctx: Context, s: Settler, b: Building | undefined): void {
  if (!b || b.phase === 'active' || !b.workers.includes(s.id)) { release(ctx, s, 'site finished'); return }
  if (b.suspended) { start(ctx, s, 'site', b.id, [{ op: 'work', ticks: 20 }]); return }
  if (s.profession === 'digger' && b.phase !== 'leveling') { release(ctx, s, 'levelled'); return }
  if (s.profession === 'builder' && b.phase !== 'building') { start(ctx, s, 'site', b.id, [{ op: 'work', ticks: 20 }]); return }
  if (s.profession === 'builder' && !materials(ctx, b) && ctx.rules.constructionWaiting === 'release-idle') { release(ctx, s, 'waiting for construction materials'); return }
  if (s.profession === 'builder' && !materials(ctx, b)) { start(ctx, s, 'site', b.id, [{ op: 'work', ticks: 20 }]); return }
  start(ctx, s, 'site', b.id, siteSteps(ctx, b, s))
}

finishers.set('site', (ctx, s, program, ok, reason) => {
  if (!ok) { release(ctx, s, reason ?? 'site work failed'); return }
  siteLoop(ctx, s, ctx.state.buildings.get(program.ref))
})

const materials = (ctx: Context, b: Building): Stack | undefined => {
  const list = ctx.index.buildingStacks.get(b.id)
  if (!list) return undefined
  let best: Stack | undefined
  for (let i = 0; i < list.length; i++) {
    const s = list[i]!
    if (s.role === 'construction' && s.amount > 0) {
      if (!best || s.good < best.good) best = s
    }
  }
  return best
}

effects.set('level', (ctx, _s, args) => {
  const b = ctx.state.buildings.get(Number(args.building))
  if (!b || b.phase !== 'leveling') return true
  const map = ctx.state.map
  let worst = -1, gap = 0
  for (const p of footprint(ruleOf(ctx, b), b)) { const t = tileOf(ctx, p), d = Math.abs(map.elevation[t]! - b.target); if (d > gap) { gap = d; worst = t } }
  if (worst >= 0) { map.elevation[worst] = map.elevation[worst]! + (map.elevation[worst]! > b.target ? -1 : 1); changed(ctx, worst); ctx.state.navigation++ }
  b.levelRemaining = Math.max(0, b.levelRemaining - 1)
  if (b.levelRemaining === 0) { b.phase = 'building'; emit(ctx, { player: b.owner, type: 'site-levelled', text: `${ruleOf(ctx, b).name} site levelled`, entity: b.id }) }
  return true
})

effects.set('build', (ctx, s, args) => {
  const b = ctx.state.buildings.get(Number(args.building))
  if (!b || b.phase !== 'building') return true
  const stack = materials(ctx, b)
  if (!stack) return true
  stack.amount--
  b.used[stack.good] = (b.used[stack.good] ?? 0) + 1
  record(ctx, s.owner, 'consumed', stack.good, 1)
  b.workRemaining--
  if (b.workRemaining <= 0) complete(ctx, b)
  return true
})

/** Systems that react to a completed building, such as territory claims. */
export const completions: ((ctx: Context, b: Building) => void)[] = []

export function complete(ctx: Context, b: Building): void {
  b.phase = 'active'
  for (const id of [...b.workers]) { const s = ctx.state.settlers.get(id); if (s) release(ctx, s, 'construction complete') }
  b.workers = []
  const bStacks = ctx.index.buildingStacks.get(b.id)
  if (bStacks) for (const s of [...bStacks]) if (s.role === 'construction' && s.amount === 0 && s.reservedIn === 0) deleteStack(ctx, s)
  emit(ctx, { player: b.owner, type: 'building-complete', text: `${ruleOf(ctx, b).name} completed`, entity: b.id, tile: doorOf(ctx, b) })
  for (const hook of completions) hook(ctx, b)
}

const reassignByOwnerPool = new Map<number, { builder: Settler[], digger: Settler[] }>()
const reassignIdleScratch: Settler[] = []
const staffPendingScratch: Building[] = []

/** Return only surplus unassigned crew, newest first, leaving ongoing work intact. */
function reassignConstruction(ctx: Context): void {
  if (ctx.rules.constructionReassignment !== 'surplus-idle') return
  for (const bucket of reassignByOwnerPool.values()) { bucket.builder.length = 0; bucket.digger.length = 0 }
  let anyCrew = false
  for (const s of ctx.state.settlers.values()) {
    if (s.profession !== 'builder' && s.profession !== 'digger') continue
    let bucket = reassignByOwnerPool.get(s.owner)
    if (!bucket) { bucket = { builder: [], digger: [] }; reassignByOwnerPool.set(s.owner, bucket) }
    bucket[s.profession].push(s)
    anyCrew = true
  }
  if (!anyCrew) return
  for (const player of ctx.state.players) {
    const bucket = reassignByOwnerPool.get(player.id)
    if (!bucket) continue
    for (const profession of ['builder', 'digger'] as const) {
      const crew = bucket[profession]
      const limit = profession === 'builder' ? player.settings.builderLimit : player.settings.diggerLimit
      let surplus = crew.length - limit
      if (surplus <= 0) continue
      const idle = reassignIdleScratch
      idle.length = 0
      for (let ci = 0; ci < crew.length; ci++) {
        const s = crew[ci]!
        if (freeForWork(s) && s.action !== 'walking' && s.next < 0) idle.push(s)
      }
      if (idle.length > 1) idle.sort((a, b) => b.id - a.id)
      for (let ii = 0; ii < idle.length; ii++) {
        const s = idle[ii]!
        if (surplus <= 0) break
        if (s.tool) {
          const tool = s.tool
          if (dropToGround(ctx, player.id, tileOf(ctx, s), tool, 1)) continue
          record(ctx, player.id, 'recovered', tool, 1)
          s.tool = null
        }
        changeProfession(ctx, s, 'carrier')
        s.diagnostic = null
        surplus--
      }
    }
  }
}

let staffDiggerTotal = new Int32Array(0)
let staffBuilderTotal = new Int32Array(0)
let staffDiggerFree = new Uint8Array(0)
let staffBuilderFree = new Uint8Array(0)

/** Staffing pass: idle surplus returns, residences grow, sites and workplaces get workers. */
export function staff(ctx: Context): void {
  const { state } = ctx
  reassignConstruction(ctx)
  const hasCooldowns = state.cooldowns.size > 0
  staffPendingScratch.length = 0
  const pending = staffPendingScratch
  let hasSites = false
  for (const b of state.buildings.values()) {
    const rule = ruleOf(ctx, b)
    const needsBirth = b.phase === 'active' && !!rule.residents && (!b.suspended || ctx.rules.residenceSuspension !== 'pause-arrivals') && b.residents < residenceCapacityFor(ctx, b.owner, rule.residents.count) && state.tick >= b.nextResident
    const needsStaff = !b.suspended && (!hasCooldowns || !state.cooldowns.has(`staff:${b.id}`)) && (b.phase !== 'active' || (!!rule.worker && !b.worker))
    if (needsBirth || needsStaff) {
      pending.push(b)
      if (b.phase !== 'active') hasSites = true
    }
  }
  if (!pending.length) return
  if (pending.length > 1) pending.sort((a, c) => a.order - c.order || a.id - c.id)
  let crewCountsDirty = true
  const refreshCrewCounts = (): void => {
    const n = state.players.length + 1
    if (staffDiggerTotal.length < n) {
      staffDiggerTotal = new Int32Array(n); staffBuilderTotal = new Int32Array(n)
      staffDiggerFree = new Uint8Array(n); staffBuilderFree = new Uint8Array(n)
    }
    else {
      staffDiggerTotal.fill(0, 0, n); staffBuilderTotal.fill(0, 0, n)
      staffDiggerFree.fill(0, 0, n); staffBuilderFree.fill(0, 0, n)
    }
    for (const s of state.settlers.values()) {
      const assigned = assignedProfession(ctx, s)
      if (assigned === 'digger') staffDiggerTotal[s.owner] = staffDiggerTotal[s.owner]! + 1
      else if (assigned === 'builder') staffBuilderTotal[s.owner] = staffBuilderTotal[s.owner]! + 1
      if (s.profession === 'digger' && freeForWork(s)) staffDiggerFree[s.owner] = 1
      else if (s.profession === 'builder' && freeForWork(s)) staffBuilderFree[s.owner] = 1
    }
    crewCountsDirty = false
  }
  for (const b of pending) {
    const rule = ruleOf(ctx, b)
    if (b.phase === 'active' && rule.residents && (!b.suspended || ctx.rules.residenceSuspension !== 'pause-arrivals') && b.residents < residenceCapacityFor(ctx, b.owner, rule.residents.count) && state.tick >= b.nextResident) {
      if (spawn(ctx, b.owner, 'carrier', doorOf(ctx, b), 'birth')) { b.residents++; b.nextResident = state.tick + rule.residents.interval }
    }
    if (b.suspended || ((hasCooldowns || state.cooldowns.size > 0) && state.cooldowns.has(`staff:${b.id}`))) continue
    if (b.phase !== 'active') {
      const profession = b.phase === 'leveling' ? 'digger' : 'builder'
      if (profession === 'builder' && !materials(ctx, b)) continue
      let crew = 0
      for (let i = 0; i < b.workers.length; i++) {
        const person = state.settlers.get(b.workers[i]!)
        if (person && assignedProfession(ctx, person) === profession) crew++
      }
      if (hasSites && crewCountsDirty) refreshCrewCounts()
      const total = profession === 'digger' ? staffDiggerTotal[b.owner]! : staffBuilderTotal[b.owner]!
      const hasFree = (profession === 'digger' ? staffDiggerFree[b.owner]! : staffBuilderFree[b.owner]!) === 1
      const player = state.players[b.owner - 1]!
      const limit = profession === 'digger' ? player.settings.diggerLimit : player.settings.builderLimit
      // Surplus crew unable to put down a tool must not start fresh work above
      // the reduced cap. Existing work programs continue independently.
      if (ctx.rules.constructionReassignment === 'surplus-idle' && total > limit) continue
      if (crew < SITE_CREW[profession] && (total < limit || hasFree)) {
        const shortage = recruit(ctx, b, profession, s => siteSteps(ctx, b, s), 'site')
        b.shortage = shortage
        if (shortage) state.cooldowns.set(`staff:${b.id}`, state.tick + 40)
        else crewCountsDirty = true
      }
      continue
    }
    if (rule.worker && !b.worker) {
      const shortage = recruit(ctx, b, rule.worker, () => commute(ctx, b), 'commute')
      if (shortage !== b.shortage && shortage) emit(ctx, { player: b.owner, type: 'shortage', text: `${rule.name} has no ${rule.worker}: missing ${shortage.replace('tool:', '')}`, entity: b.id })
      b.shortage = shortage
      if (shortage) state.cooldowns.set(`staff:${b.id}`, state.tick + 40)
    }
  }
}
