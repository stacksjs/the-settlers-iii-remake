import type { Context } from './context'
import type { Building, Job, Op, Settler } from './state'
import { available, changed, emit, nextId, pointAt, record, ruleOf, terrainAt, tileOf } from './context'
import { terrainIs } from './landscapes'
import { area, distance, neighbours } from './geometry'
import { allied } from './diplomacy'
import { cancelJob, dropCargo, dropToGround } from './logistics'
import { changeProfession, effects, finishers, start } from './settlers'
import { completions, population } from './workforce'
import { enterable, route } from './routing'
import { rememberWorld } from './perception'

/** Claims land for a military building. Tiles already owned by another player are never taken here; capture belongs to combat. */
export function claim(ctx: Context, b: Building): void {
  if (!ruleOf(ctx, b).territory) return
  const map = ctx.state.map
  let claimed = 0
  for (const t of held(ctx, b)) if (map.owner[t] === 0) { map.owner[t] = b.owner; changed(ctx, t); claimed++ }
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
  if (rule.territoryReach === undefined) return area(map, b, rule.territory)
  // A disc of squared reach q spans at most sqrt(4q/3) rows and columns either way.
  const bound = Math.ceil(Math.sqrt(rule.territoryReach * 4 / 3)), tiles: number[] = []
  for (let y = Math.max(0, b.y - bound); y <= Math.min(map.height - 1, b.y + bound); y++) for (let x = Math.max(0, b.x - bound); x <= Math.min(map.width - 1, b.x + bound); x++) if (holds(rule, b, { x, y })) tiles.push(y * map.width + x)
  return tiles
}

/** A tile is part of the player's land when owned and connected to it; pioneers extend only from owned border tiles. */
export const borders = (ctx: Context, owner: number, tile: number): boolean => ctx.state.map.owner[tile] === 0 && neighbours(ctx.state.map, tile).some(t => ctx.state.map.owner[t] === owner)

/**
 * Dispatches specialists: carriers equipped with the specialist's tool walk to
 * the target without territory restriction and start their duty program.
 */
export function dispatch(ctx: Context, owner: number, profession: 'geologist' | 'pioneer', target: number, count: number): number {
  const rule = ctx.profession.get(profession)!
  let sent = 0
  const goal = pointAt(ctx, target)
  const routing = ctx.rules.specialistDispatch === 'reachable'
  const reachesDuty = (from: number): boolean => !routing || route(ctx, from, target).ok
  const ready = population(ctx, owner).filter(s => s.profession === profession && !s.program && !s.inside && !s.aboard && !s.workplace && reachesDuty(tileOf(ctx, s))).sort((a, b) => distance(a, goal) - distance(b, goal) || a.id - b.id)
  for (const s of ready.slice(0, count)) { start(ctx, s, 'duty', target, duty(ctx, s, target)); sent++ }
  if (sent >= count) return sent
  const people = population(ctx, owner), player = ctx.state.players.find(p => p.id === owner)!
  for (let i = sent; i < count; i++) {
    const carriers = people.filter(s => s.profession === 'carrier' && !s.program && !s.inside && !s.aboard && !s.cargo && !s.workplace)
    if (carriers.length - 1 < Math.ceil(people.length * player.settings.carrierRatio / 100)) break
    if (rule.tool === null) {
      const s = carriers.sort((a, b) => distance(a, goal) - distance(b, goal) || a.id - b.id).find(s => reachesDuty(tileOf(ctx, s)))
      if (!s) break
      changeProfession(ctx, s, profession); start(ctx, s, 'duty', target, duty(ctx, s, target)); sent++; continue
    }
    const canEquip = (s: Settler, tile: number): boolean => !routing || route(ctx, tileOf(ctx, s), tile, { territory: owner }).ok
    const source = [...ctx.state.stacks.values()].filter(s => s.owner === owner && s.good === rule.tool && available(s) > 0 && s.role !== 'input' && s.role !== 'construction').sort((a, b) => distance(pointAt(ctx, a.tile), goal) - distance(pointAt(ctx, b.tile), goal) || a.id - b.id)
      .find(source => reachesDuty(source.tile) && carriers.some(s => canEquip(s, source.tile)))
    if (!source) { emit(ctx, { player: owner, type: 'shortage', text: `No ${rule.tool} available for a ${profession}` }); break }
    const from = pointAt(ctx, source.tile), s = carriers.sort((a, b) => distance(a, from) - distance(b, from) || a.id - b.id).find(s => canEquip(s, source.tile))!
    const job: Job = { id: nextId(ctx), kind: 'equip', owner, tool: rule.tool, source: source.id, settler: s.id, profession, building: 0, picked: false }
    ctx.state.jobs.set(job.id, job); source.reservedOut++
    start(ctx, s, 'specialist', job.id, [{ op: 'go', tile: source.tile }, { op: 'do', effect: 'pickup', args: { job: job.id } }, { op: 'do', effect: 'arm', args: { job: job.id, target } }])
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
export function dismiss(ctx: Context, owner: number, profession: string, count: number): number {
  const idle = population(ctx, owner).filter(s => s.profession === profession && !s.inside && !s.aboard && !s.cargo && s.action !== 'walking' && (!s.program || s.diagnostic === 'duty complete')).sort((a, b) => a.id - b.id)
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

effects.set('arm', (ctx, s, args) => {
  const job = ctx.state.jobs.get(Number(args.job))
  if (!job || job.kind !== 'equip' || s.cargo !== job.tool) return false
  s.cargo = null; s.tool = job.tool
  record(ctx, s.owner, 'equipped', job.tool!, 1)
  changeProfession(ctx, s, job.profession)
  ctx.state.jobs.delete(job.id)
  const target = Number(args.target)
  s.program = { kind: 'duty', ref: target, steps: duty(ctx, s, target), pc: 0 }
  return true
})

finishers.set('specialist', (ctx, s, program, _ok, reason) => {
  const job = ctx.state.jobs.get(program.ref)
  if (job) cancelJob(ctx, job, reason ?? 'interrupted')
  if (s.cargo) dropCargo(ctx, s)
})

/** Geologists survey the tile they stand on, leaving a sign with the player's knowledge of the deposit. */
effects.set('survey', (ctx, s) => {
  const tile = tileOf(ctx, s), map = ctx.state.map, player = ctx.state.players.find(p => p.id === s.owner)!
  if (!terrainIs(terrainAt(ctx, tile), 'mountain')) return true
  const good = map.resource[tile] ? ctx.rules.goods[map.resource[tile]! - 1]! : null
  player.signs = player.signs.filter(sign => sign.tile !== tile && sign.until > ctx.state.tick)
  player.signs.push({ tile, good, amount: good ? map.resourceAmount[tile]! : 0, until: ctx.state.tick + ctx.rules.survey.signTicks })
  if (player.signs.length > 512) player.signs.splice(0, player.signs.length - 512)
  return true
})

/** True when a pioneer stands on unowned land separated from the player's existing land (founding a new island colony). */
function canFoundColony(ctx: Context, owner: number, tile: number): boolean {
  if (ctx.state.map.owner[tile] !== 0 || !ctx.rules.buildings.some(b => b.shipyard)) return false
  if (area(ctx.state.map, pointAt(ctx, tile), 8).some(t => ctx.state.map.owner[t] === owner)) return false
  // Check whether any existing building of this player is reachable on foot; if not, this is a separate landmass.
  const anyOwn = [...ctx.state.buildings.values()].find(b => b.owner === owner)
  if (!anyOwn) return true
  return !route(ctx, tile, tileOf(ctx, anyOwn), { adjacent: true, limit: 8000 }).ok
}

effects.set('pioneer', (ctx, s) => {
  const tile = tileOf(ctx, s)
  if (borders(ctx, s.owner, tile) || canFoundColony(ctx, s.owner, tile)) {
    ctx.state.map.owner[tile] = s.owner
    changed(ctx, tile)
    emit(ctx, { player: s.owner, type: 'territory', text: 'A pioneer claimed new land', tile })
  }
  return true
})

/** Specialists keep working around their assignment until recalled, moving to the next unsurveyed or unclaimed tile. */
finishers.set('duty', (ctx, s, program, ok) => {
  if (!ok) return
  const center = pointAt(ctx, program.ref), map = ctx.state.map
  const radius = s.profession === 'geologist' ? ctx.rules.survey.radius : ctx.rules.territory.pioneerRadius + 2
  const player = ctx.state.players.find(p => p.id === s.owner)!
  const surveyed = new Set(player.signs.filter(sign => sign.until > ctx.state.tick).map(sign => sign.tile))
  const next = area(map, center, radius).filter(t => s.profession === 'geologist' ? terrainIs(terrainAt(ctx, t), 'mountain') && !surveyed.has(t) : borders(ctx, s.owner, t))
    .sort((a, b) => distance(pointAt(ctx, a), s) - distance(pointAt(ctx, b), s) || a - b)
    .find(t => ctx.rules.specialistRouting !== 'reachable' || (enterable(ctx, t, 0, t) && route(ctx, tileOf(ctx, s), t).ok))
  if (next === undefined) { s.diagnostic = 'duty complete'; return }
  start(ctx, s, 'duty', program.ref, [{ op: 'go', tile: next }, { op: 'work', ticks: s.profession === 'geologist' ? ctx.rules.survey.work : ctx.rules.territory.pioneerWork }, { op: 'do', effect: s.profession === 'geologist' ? 'survey' : 'pioneer', args: { center: program.ref } }])
})

/** Recomputes what each player can currently see and permanently records what it has explored. */
export function updateVisibility(ctx: Context): void {
  const map = ctx.state.map
  for (const player of ctx.state.players) {
    // Sight is rebuilt from scratch, then only tiles whose fog actually changed mark their chunk.
    const visible = new Uint8Array(player.visible.length)
    const mark = (center: { x: number, y: number }, radius: number): void => { for (const t of area(map, center, radius)) visible[t] = 1 }
    for (const s of ctx.state.settlers.values()) if (allied(ctx.state, player.id, s.owner) && !s.aboard) mark(s, ctx.rules.visibility.settler)
    for (const eng of ctx.state.siege ?? []) if (allied(ctx.state, player.id, eng.owner)) mark(eng, ctx.rules.visibility.settler)
    for (const ship of ctx.state.ships ?? []) if (allied(ctx.state, player.id, ship.owner)) mark(ship, ctx.rules.visibility.settler + 2)
    for (const d of ctx.state.donkeys ?? []) if (allied(ctx.state, player.id, d.owner)) mark(d, ctx.rules.visibility.settler)
    for (const b of ctx.state.buildings.values()) if (allied(ctx.state, player.id, b.owner)) mark(b, ruleOf(ctx, b).vision)
    // A Magic Eye (or Amazon Disperse Fog) keeps its land in sight until it closes.
    for (const eye of ctx.state.eyes ?? []) {
      if (eye.player !== player.id || eye.until <= ctx.state.tick) continue
      if (eye.radius >= Math.max(map.width, map.height)) visible.fill(1)
      else mark(pointAt(ctx, eye.tile), eye.radius)
    }
    if (player.controller === 'observer') visible.fill(1)
    rememberWorld(ctx, player, visible)
    for (let t = 0; t < visible.length; t++) {
      if (visible[t] === player.visible[t] && (!visible[t] || player.explored[t])) continue
      player.visible[t] = visible[t]!
      if (visible[t]) player.explored[t] = 1
      changed(ctx, t)
    }
  }
}

