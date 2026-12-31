import type { Context } from './context'
import type { RulesProfile, SoldierRule } from './rules'
import type { Building, Donkey, Job, Projectile, Settler, Ship, SiegeEngine } from './state'
import { changed, doorOf, emit, ledger, markFootprint, nextId, occupy, offsetTile, passable, pointAt, record, ruleOf, specialBuildings, tileOf, transferGoods, vacate } from './context'
import { combatStrengthBonusFor, soldierMaxHealthFor } from './hardcore'
import type { Direction, Point } from './geometry'
import { DIRECTIONS, distance, indexOf, neighbours } from './geometry'
import { cachedReach, reachableTiles, route } from './routing'
import { hostile, inPeacetime } from './diplomacy'
import { sinkShip } from './naval'
import { removeDonkey } from './trade'
import { cancelJob, cancelJobsFor, dropCargo, moveStackGoodsToGround, slot } from './logistics'
import { changeProfession, effects, finishers, freeTileNear, start } from './settlers'
import { templeLost } from './religion'
import { claimSupplies, held, holds } from './territory'
import { carriersToSpare, release } from './workforce'

// Soldiers are settlers who took a weapon at a barracks. Swordsmen strike
// adjacent enemies, pikemen reach two steps, bowmen loose arrows that land a few
// ticks later. Military buildings hold garrisons; one whose last defender has
// fallen while an attacker stands at its door changes hands with its land.
// Engineering model built on reference-remake values (S3-051 to S3-054).

/** Order values besides a target tile: no order, or holding a position the player chose. */
export const NO_ORDER = -1, HOLDING = -2

export const soldierRule = (ctx: Context, s: Settler): SoldierRule | undefined => ctx.professionRecord[s.profession]?.soldier
const military = (ctx: Context) => ctx.rules.military!
const ranged = (ctx: Context, s: Settler): boolean => !!soldierRule(ctx, s)?.ranged

const recruitsCache = new WeakMap<RulesProfile, { profession: string, weapon: string }[]>()
const combatSpellPercentCache = new WeakMap<RulesProfile, Map<string, number>>()

function combatSpellPercent(rules: RulesProfile, id: string, fallback: number): number {
  let map = combatSpellPercentCache.get(rules)
  if (!map) {
    map = new Map()
    const list = rules.religion?.interventions
    if (list) {
      for (let i = 0; i < list.length; i++) {
        const item = list[i]!
        if (item.percent !== undefined && !map.has(item.id)) map.set(item.id, item.percent)
      }
    }
    combatSpellPercentCache.set(rules, map)
  }
  return map.get(id) ?? fallback
}

/** Professions recruited at a barracks, with the weapon each takes. */
export const recruits = (ctx: Context): { profession: string, weapon: string }[] => {
  let list = recruitsCache.get(ctx.rules)
  if (!list) {
    list = ctx.rules.professions.filter(p => p.soldier).map(p => ({ profession: p.id, weapon: p.soldier!.weapon }))
    recruitsCache.set(ctx.rules, list)
  }
  return list
}

/** Makes a settler a soldier of a rank. The weapon is equipment from now on, outside goods accounting. */
export function arm(ctx: Context, s: Settler, profession: string, rank: number): void {
  const rule = ctx.profession.get(profession)!.soldier!
  changeProfession(ctx, s, profession)
  s.tool = rule.weapon
  s.soldier = { rank, health: soldierMaxHealthFor(ctx, s.owner, rule.health[rank - 1]!), cooldown: 0, order: NO_ORDER, attack: 0, garrison: 0 }
}

/**
 * Picks which soldier profession is furthest below its target barracks mix ratio.
 * Returns null if all ratios are 0 or no candidates are eligible.
 */
export function nextRecruitClassForRatios(
  counts: Record<string, number>,
  ratios: Record<string, number>,
  candidates: readonly string[],
): string | null {
  let totalRatio = 0
  for (const c of candidates) totalRatio += Math.max(0, ratios[c] ?? 0)
  if (totalRatio <= 0) return null
  let totalArmy = 0
  for (const c of candidates) totalArmy += counts[c] ?? 0
  const denom = Math.max(1, totalArmy)
  let best: string | null = null
  let bestDeficit = -Infinity
  for (const c of candidates) {
    const share = Math.max(0, ratios[c] ?? 0)
    if (share <= 0) continue
    const targetFrac = share / totalRatio
    const actualFrac = (counts[c] ?? 0) / denom
    const deficit = targetFrac - actualFrac
    if (deficit > bestDeficit) {
      bestDeficit = deficit
      best = c
    }
  }
  return best
}

const enlistBarracksPool = new Map<number, Building[]>()
const enlistArmyCounts: Record<string, number> = Object.create(null)
const enlistSimCounts: Record<string, number> = Object.create(null)
const enlistRemaining: { profession: string, weapon: string }[] = []
const enlistRanked: { profession: string, weapon: string }[] = []
const enlistProfs: string[] = []

const enlistIdleCarriersScratch: Settler[] = []

/** Barracks turn carriers into soldiers with weapons delivered to them, by queue or automatically. */
function enlist(ctx: Context): void {
  const { state } = ctx
  let anyBarracks = false
  for (const list of enlistBarracksPool.values()) list.length = 0
  for (const b of state.buildings.values()) {
    if (b.type !== 'barracks' || b.phase !== 'active' || b.suspended) continue
    const player = state.players[b.owner - 1]
    if (!player?.settings.recruit || player.controller === 'observer') continue
    let list = enlistBarracksPool.get(b.owner)
    if (!list) { list = []; enlistBarracksPool.set(b.owner, list) }
    list.push(b)
    anyBarracks = true
  }
  if (!anyBarracks) return
  const recruitList = recruits(ctx)
  const maxRank = military(ctx).ranks
  for (const player of state.players) {
    const barracks = enlistBarracksPool.get(player.id)
    if (!barracks?.length) continue
    const orders = player.settings.recruit!
    if (barracks.length > 1) barracks.sort((a, c) => a.id - c.id)
    enlistIdleCarriersScratch.length = 0
    for (const s of state.settlers.values()) {
      if (s.owner !== player.id) continue
      if (s.profession === 'carrier' && !s.program && !s.inside && !s.aboard && !s.cargo && !s.workplace) enlistIdleCarriersScratch.push(s)
    }
    if (!enlistIdleCarriersScratch.length) continue
    let orderedRecruits = recruitList
    if (orders.automatic && orders.ratios) {
      for (const k in enlistArmyCounts) delete enlistArmyCounts[k]
      for (const k in enlistSimCounts) delete enlistSimCounts[k]
      for (const s of state.settlers.values()) {
        if (s.owner === player.id && s.soldier) enlistArmyCounts[s.profession] = (enlistArmyCounts[s.profession] ?? 0) + 1
      }
      for (const k in enlistArmyCounts) enlistSimCounts[k] = enlistArmyCounts[k]!
      enlistRemaining.length = 0
      enlistRanked.length = 0
      for (let i = 0; i < recruitList.length; i++) enlistRemaining.push(recruitList[i]!)
      while (enlistRemaining.length) {
        enlistProfs.length = 0
        for (let i = 0; i < enlistRemaining.length; i++) enlistProfs.push(enlistRemaining[i]!.profession)
        const pick = nextRecruitClassForRatios(enlistSimCounts, orders.ratios, enlistProfs)
        let idx = 0
        if (pick) {
          for (let i = 0; i < enlistRemaining.length; i++) {
            if (enlistRemaining[i]!.profession === pick) { idx = i; break }
          }
        }
        const chosen = enlistRemaining.splice(idx, 1)[0]!
        enlistRanked.push(chosen)
        enlistSimCounts[chosen.profession] = (enlistSimCounts[chosen.profession] ?? 0) + 1
      }
      orderedRecruits = enlistRanked
    }
    for (const b of barracks) {
      if (!enlistIdleCarriersScratch.length) break
      const inputs = ruleOf(ctx, b).inputs
      for (let ri = 0; ri < orderedRecruits.length; ri++) {
        if (!enlistIdleCarriersScratch.length) break
        const { profession, weapon } = orderedRecruits[ri]!
        if (orders.waitForRank3 && ctx.rules.religion) {
          const curRank = 1 + (player.religion?.levels[profession] ?? 0)
          if (curRank < maxRank) continue
        }
        if (orders.automatic && orders.ratios && (orders.ratios[profession] ?? 0) <= 0) continue
        const wanted = orders.automatic ? Infinity : orders.queue[profession] ?? 0
        const capacity = inputs[weapon]
        if (wanted < 1 || !capacity) continue
        const stack = slot(ctx, b, 'input', weapon, capacity)
        if (stack.amount - stack.reservedOut < 1) continue
        // Recruits come from idle carriers and keep the carrier ratio, like any other profession.
        if (carriersToSpare(ctx, player.id) < 1) continue
        const doorTile = doorOf(ctx, b), door = pointAt(ctx, doorTile)
        let carrierIdx = -1, bestDist = Infinity, bestId = Infinity
        for (let ci = 0; ci < enlistIdleCarriersScratch.length; ci++) {
          const s = enlistIdleCarriersScratch[ci]!
          const d = distance(s, door)
          if (d < bestDist || (d === bestDist && s.id < bestId)) { bestDist = d; bestId = s.id; carrierIdx = ci }
        }
        if (carrierIdx < 0) continue
        const carrier = enlistIdleCarriersScratch[carrierIdx]!
        const last = enlistIdleCarriersScratch.pop()!
        if (carrierIdx < enlistIdleCarriersScratch.length) enlistIdleCarriersScratch[carrierIdx] = last
        const job: Job = { id: nextId(ctx), kind: 'equip', owner: player.id, tool: weapon, source: stack.id, settler: carrier.id, profession, building: b.id, picked: false }
        state.jobs.set(job.id, job)
        stack.reservedOut++
        enlistArmyCounts[profession] = (enlistArmyCounts[profession] ?? 0) + 1
        if (!orders.automatic) { orders.queue[profession] = wanted - 1; if (!orders.queue[profession]) delete orders.queue[profession] }
        start(ctx, carrier, 'enlist', job.id, [{ op: 'go', tile: stack.tile }, { op: 'do', effect: 'pickup', args: { job: job.id } }, { op: 'go', tile: doorTile }, { op: 'work', ticks: military(ctx).recruitWork }, { op: 'do', effect: 'enlist', args: { job: job.id, profession } }])
      }
    }
  }
}

effects.set('enlist', (ctx, s, args) => {
  const job = ctx.state.jobs.get(Number(args.job))
  if (!job || job.kind !== 'equip' || !job.picked || s.cargo !== job.tool) return false
  const player = ctx.state.players[s.owner - 1]!
  // The rank is fixed at recruitment and never raised afterwards. With religion it comes from promotions bought with manna.
  const level = ctx.rules.religion ? 1 + (player.religion?.levels[job.profession] ?? 0) : player.settings.rank ?? 1
  const rank = Math.max(1, Math.min(military(ctx).ranks, level))
  s.cargo = null
  record(ctx, s.owner, 'equipped', job.tool!, 1)
  arm(ctx, s, job.profession, rank)
  const barracks = ctx.state.buildings.get(job.building)
  if (barracks?.rally && s.soldier) {
    s.soldier.order = indexOf(ctx.state.map, barracks.rally.x, barracks.rally.y)
  }
  ctx.state.jobs.delete(job.id)
  emit(ctx, { player: s.owner, type: 'recruit', text: `A ${job.profession} of rank ${rank} joined your army`, entity: s.id })
  return true
})

finishers.set('enlist', (ctx, s, program, ok, reason) => {
  const job = ctx.state.jobs.get(program.ref)
  if (job) cancelJob(ctx, job, reason ?? 'recruitment interrupted')
  if (s.cargo) dropCargo(ctx, s)
  if (ok) return
  // An interrupted recruitment returns to the queue, so a manual order is never silently lost.
  const step = program.steps.find(op => op.op === 'do' && op.effect === 'enlist')
  const profession = step?.op === 'do' ? String(step.args?.profession ?? '') : ''
  const orders = ctx.state.players[s.owner - 1]?.settings.recruit
  if (orders && !orders.automatic && ctx.profession.get(profession)?.soldier) orders.queue[profession] = Math.min(1000, (orders.queue[profession] ?? 0) + 1)
})

const garrisonOf = (ctx: Context, b: Building): Settler[] => {
  const list: Settler[] = []
  for (const s of ctx.state.settlers.values()) if (s.soldier?.garrison === b.id && s.inside === b.id) list.push(s)
  if (list.length > 1) list.sort((a, c) => a.id - c.id)
  return list
}
/** Soldiers assigned to a building, inside or on their way. */
const assigned = (ctx: Context, b: Building): Settler[] => {
  const list: Settler[] = []
  for (const s of ctx.state.settlers.values()) if (s.soldier?.garrison === b.id) list.push(s)
  return list
}

function sendGuard(ctx: Context, soldier: Settler, fort: Building): void {
  soldier.soldier!.garrison = fort.id
  start(ctx, soldier, 'garrison', fort.id, [{ op: 'go', tile: doorOf(ctx, fort) }, { op: 'enter', building: fort.id }])
}

/** A called soldier reserves one place, but cannot defend the walls until physically inside. */
export function orderGarrison(ctx: Context, player: number, value: Record<string, unknown>): string | null {
  if (!ctx.rules.garrisonOrders) return 'These rules do not support garrison orders.'
  const b = ctx.state.buildings.get(value.building as number)
  if (!b || b.owner !== player || b.phase !== 'active') return 'Choose your own completed castle or guard tower.'
  const places = ruleOf(ctx, b).garrison
  if (!places) return 'Choose your own completed castle or guard tower.'
  const guards = assigned(ctx, b)
  if (value.action === 'release' || value.action === 'cancel') {
    const guard = guards.find(s => s.id === value.soldier && s.owner === player && !s.aboard)
    if (!guard || (value.action === 'release' ? guard.inside !== b.id : guard.inside || guard.program?.kind !== 'garrison'))
      return 'This guard is no longer on that duty.'
    if (!leave(ctx, guard)) return 'Each garrison keeps its last soldier.'
    guard.program = null
    guard.path = []
    stand(guard.soldier!, HOLDING)
    return null
  }
  const role = value.role
  if (value.action !== 'call' || (role !== 'infantry' && role !== 'bowmen')) return 'Choose infantry or bowmen.'
  const bow = role === 'bowmen'
  if (guards.filter(s => ranged(ctx, s) === bow).length >= places[role]) return 'All places for those soldiers are taken.'
  const defenders = new Map<number, number>()
  for (const s of ctx.state.settlers.values()) {
    if (s.owner === player && s.inside && s.soldier?.garrison === s.inside) defenders.set(s.inside, (defenders.get(s.inside) ?? 0) + 1)
  }
  // Prefer ready field troops. Patrols, attacks, passengers and guards who went
  // out to fight keep their orders. Never empty a fort to reinforce another.
  const door = doorOf(ctx, b), target = pointAt(ctx, door)
  const candidates = [...ctx.state.settlers.values()].filter(s => {
    const duty = s.soldier
    if (s.owner !== player || !duty || s.aboard || s.program || duty.attack || duty.treatment || duty.order >= 0 || ranged(ctx, s) !== bow) return false
    if (s.effects?.some(e => e.kind === 'frozen' && e.until > ctx.state.tick)) return false
    if (s.inside) return s.inside !== b.id && duty.garrison === s.inside && (defenders.get(s.inside) ?? 0) > 1
    // Cancelling a call leaves the current stride intact. While paused the
    // same guard can be recalled before that stride has finished.
    const available = s.action === 'idle' || (s.action === 'walking' && duty.order === HOLDING)
    return !duty.garrison && available && !duty.cooldown
  }).sort((a, c) => Number(!!a.inside) - Number(!!c.inside) || distance(a, target) - distance(c, target) || a.id - c.id)
  if (!candidates.length) return 'No spare soldiers of that kind. Recruit more at a barracks.'
  // A single connectivity check skips all candidates on the wrong island.
  let connected: ReadonlySet<number> | undefined
  for (const s of candidates) {
    const source = s.inside ? ctx.state.buildings.get(s.inside) : null
    const from = source ? doorOf(ctx, source) : s.next >= 0 ? s.next : tileOf(ctx, s)
    if (connected && !connected.has(from)) continue
    if (!route(ctx, from, door).ok) {
      connected ??= reachableTiles(ctx, door)
      continue
    }
    if (!leave(ctx, s)) continue
    stand(s.soldier!, NO_ORDER)
    sendGuard(ctx, s, b)
    return null
  }
  return 'No spare soldier can reach this garrison by land.'
}

const stationFortsScratch: Building[] = []
const stationAssignedByFortPool = new Map<number, Settler[]>()
const stationFreeByOwnerPool = new Map<number, Settler[]>()
const stationEnemyDistScratch = new Map<number, number>()
const autoRetreatBusyHutsScratch = new Set<number>()
const stationFreeScratch: Settler[] = []

/** Soldiers without orders walk to their own military buildings with free places, infantry and bowmen separately. */
function station(ctx: Context): void {
  const { state } = ctx
  stationFortsScratch.length = 0
  const forts = stationFortsScratch
  for (const b of state.buildings.values()) if (b.phase === 'active' && ruleOf(ctx, b).garrison) forts.push(b)
  if (!forts.length) return
  if (forts.length > 1) forts.sort((a, c) => a.id - c.id)
  for (const list of stationAssignedByFortPool.values()) list.length = 0
  for (const list of stationFreeByOwnerPool.values()) list.length = 0
  let anyFree = false
  for (const s of state.settlers.values()) {
    const soldier = s.soldier
    if (!soldier) continue
    if (soldier.garrison) {
      let list = stationAssignedByFortPool.get(soldier.garrison)
      if (!list) { list = []; stationAssignedByFortPool.set(soldier.garrison, list) }
      list.push(s)
    }
    else if (!s.inside && !s.aboard && !s.program && soldier.order === NO_ORDER && !soldier.attack) {
      let list = stationFreeByOwnerPool.get(s.owner)
      if (!list) { list = []; stationFreeByOwnerPool.set(s.owner, list) }
      list.push(s)
      anyFree = true
    }
  }
  if (!anyFree) return
  // Use the navigation cache without a territorial restriction. A soldier
  // may cross a border but must not reserve a place across open water.
  const reaches = ctx.rules.garrisonOrders ? cachedReach(ctx, 0) : null
  let anyBorderFirst = false
  for (let i = 0; i < forts.length; i++) {
    if (ctx.state.players[forts[i]!.owner - 1]?.settings.garrisonPolicy === 'border-first') { anyBorderFirst = true; break }
  }
  const orderedForts = forts
  if (anyBorderFirst) {
    stationEnemyDistScratch.clear()
    const enemyDist = (fort: Building): number => {
      const cached = stationEnemyDistScratch.get(fort.id)
      if (cached !== undefined) return cached
      let best = Infinity
      for (const other of ctx.state.buildings.values()) {
        if (other.owner !== fort.owner && other.phase === 'active' && hostile(ctx.state, fort.owner, other.owner)) {
          const d = distance(fort, other)
          if (d < best) best = d
        }
      }
      stationEnemyDistScratch.set(fort.id, best)
      return best
    }
    orderedForts.sort((a, c) => {
      if (a.owner !== c.owner) return a.id - c.id
      if (ctx.state.players[a.owner - 1]?.settings.garrisonPolicy !== 'border-first') return a.id - c.id
      return enemyDist(a) - enemyDist(c) || a.id - c.id
    })
  }
  const free = stationFreeScratch
  for (let fi = 0; fi < orderedForts.length; fi++) {
    const b = orderedForts[fi]!
    if (ctx.state.players[b.owner - 1]?.settings.garrisonPolicy === 'manual') continue
    const candidates = stationFreeByOwnerPool.get(b.owner)
    if (!candidates?.length) continue
    const places = ruleOf(ctx, b).garrison!, there = stationAssignedByFortPool.get(b.id)
    const doorTile = doorOf(ctx, b), door = pointAt(ctx, doorTile)
    free.length = 0
    for (let i = 0; i < candidates.length; i++) {
      const s = candidates[i]!
      if (!s.soldier!.garrison) free.push(s)
    }
    if (!free.length) continue
    if (free.length > 1) free.sort((a, c) => distance(a, door) - distance(c, door) || a.id - c.id)
    for (let r = 0; r < 2; r++) {
      const bow = r === 1
      let taken = 0
      if (there) for (let i = 0; i < there.length; i++) if (ranged(ctx, there[i]!) === bow) taken++
      let open = (bow ? places.bowmen : places.infantry) - taken
      if (open <= 0) continue
      for (let i = 0; i < free.length; i++) {
        const s = free[i]!
        if (ranged(ctx, s) !== bow) continue
        if (open <= 0) break
        if (reaches && !reaches(s.next >= 0 ? s.next : tileOf(ctx, s), doorTile)) continue
        open--
        sendGuard(ctx, s, b)
      }
    }
  }
}

finishers.set('garrison', (_ctx, s, _program, ok) => { if (!ok && s.soldier && !s.inside) s.soldier.garrison = 0 })
finishers.set('march', (ctx, s, _program, ok) => {
  const soldier = s.soldier
  if (!soldier) return
  if (!ok) { soldier.attack = 0; if (soldier.order >= 0) stand(soldier, NO_ORDER); return }
  if (soldier.order < 0) return
  // Keep the reservation until the healer is ready, even if the last step
  // completes during the previous patient's cooldown.
  if (ctx.rules.healerOrders && soldier.treatment) return
  // Arrived: walk on to the next waypoint, turn around on patrol, or hold the position.
  if (soldier.route?.length) { soldier.order = soldier.route.shift()!; if (!soldier.route.length) delete soldier.route }
  else if (soldier.patrol) soldier.order = soldier.order === soldier.patrol[1] ? soldier.patrol[0] : soldier.patrol[1]
  else stand(soldier, HOLDING)
})

/** Ends every movement order: no route, patrol or forced march remains. */
function stand(soldier: NonNullable<Settler['soldier']>, order: number): void {
  soldier.order = order
  delete soldier.route; delete soldier.patrol; delete soldier.forced; delete soldier.treatment
}

export function healerStaffed(ctx: Context, b: Building): boolean {
  return b.phase === 'active' && !b.suspended && !!b.worker && ctx.state.settlers.get(b.worker)?.inside === b.id
}

export function fieldSoldier(s: Settler): boolean {
  return !!s.soldier && !s.inside && !s.aboard && !s.soldier.garrison && (!s.program || ['march', 'chase', 'settle'].includes(s.program.kind))
}

export function endTreatment(s: Settler): void {
  if (s.program?.kind === 'march') { s.program = null; s.path = [] }
  stand(s.soldier!, HOLDING)
}

/** A hut has a single patient. Keep a stride already in progress when changing orders. */
function dispatchPatient(ctx: Context, s: Settler, b: Building, spot: number): boolean {
  let target = spot
  if (ctx.rules.healerOrders) {
    const reaches = cachedReach(ctx, 0)
    const from = s.next >= 0 ? s.next : tileOf(ctx, s)
    const tile = [spot, ...neighbours(ctx.state.map, spot)].find(t => passable(ctx, t) && reaches(from, t))
    if (tile === undefined) return false
    target = tile
  }
  leave(ctx, s)
  s.program = null; s.path = []
  stand(s.soldier!, target)
  s.soldier!.forced = true; s.soldier!.attack = 0; s.soldier!.treatment = b.id
  return true
}

export function autoRetreatWounded(ctx: Context): number {
  const { state } = ctx
  let anyEnabled = false
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i]!
    if ((p.settings.autoRetreatPercent ?? 0) > 0 && p.controller !== 'observer') { anyEnabled = true; break }
  }
  if (!anyEnabled) return 0
  let retreated = 0
  const busyHuts = autoRetreatBusyHutsScratch
  busyHuts.clear()
  for (const p of state.settlers.values()) {
    if (p.soldier?.treatment) busyHuts.add(p.soldier.treatment)
  }
  for (const player of state.players) {
    const threshold = player.settings.autoRetreatPercent ?? 0
    if (threshold <= 0 || player.controller === 'observer') continue
    const huts: Building[] = []
    const forts: Building[] = []
    for (const b of state.buildings.values()) {
      if (b.owner !== player.id || b.phase !== 'active') continue
      const rule = ruleOf(ctx, b)
      if (rule.heal && healerStaffed(ctx, b)) huts.push(b)
      else if (rule.garrison) forts.push(b)
    }
    if (!huts.length && !forts.length) continue
    const wounded: Settler[] = []
    for (const s of state.settlers.values()) {
      if (s.owner !== player.id || !fieldSoldier(s) || s.soldier!.treatment) continue
      const rule = soldierRule(ctx, s)
      if (!rule) continue
      const maxHp = soldierMaxHealthFor(ctx, s.owner, rule.health[s.soldier!.rank - 1]!)
      if (s.soldier!.health * 100 <= maxHp * threshold) wounded.push(s)
    }
    if (!wounded.length) continue
    wounded.sort((a, b) => a.id - b.id)
    for (const s of wounded) {
      let freeHut: Building | undefined
      let bestHutDist = Infinity
      for (let i = 0; i < huts.length; i++) {
        const h = huts[i]!
        if (busyHuts.has(h.id)) continue
        const d = distance(s, h)
        if (d < bestHutDist || (d === bestHutDist && (!freeHut || h.id < freeHut.id))) { bestHutDist = d; freeHut = h }
      }
      if (freeHut && dispatchPatient(ctx, s, freeHut, offsetTile(ctx, freeHut, ruleOf(ctx, freeHut).heal!.spot))) {
        busyHuts.add(freeHut.id)
        retreated++
        continue
      }
      if (forts.length && !s.soldier!.forced) {
        const reach = cachedReach(ctx, 0)
        const origin = s.next >= 0 ? s.next : tileOf(ctx, s)
        let safeFort: Building | undefined
        let bestFortDist = Infinity
        for (let i = 0; i < forts.length; i++) {
          const f = forts[i]!
          if (!reach(origin, doorOf(ctx, f))) continue
          const d = distance(s, f)
          if (d < bestFortDist || (d === bestFortDist && (!safeFort || f.id < safeFort.id))) { bestFortDist = d; safeFort = f }
        }
        if (safeFort && bestFortDist > 5) {
          s.program = null; s.path = []
          stand(s.soldier!, doorOf(ctx, safeFort))
          s.soldier!.forced = true
          s.soldier!.attack = 0
          retreated++
        }
      }
    }
  }
  return retreated
}

export function seekHealing(ctx: Context, player: number, value: Record<string, unknown>): string | null {
  if (!ctx.rules.healerOrders) return 'These rules only support automatic treatment.'
  const s = ctx.state.settlers.get(value.soldier as number)
  if (!s || s.owner !== player || !s.soldier) return 'Choose one of your own soldiers.'
  if (!fieldSoldier(s)) return 'Choose a soldier in the field, off guard and ferry duty.'
  if (s.soldier.health >= soldierMaxHealthFor(ctx, s.owner, soldierRule(ctx, s)!.health[s.soldier.rank - 1]!)) return 'This soldier is at full health.'
  if (s.soldier.treatment) return 'This soldier already has a healer.'
  const huts: Building[] = []
  for (const b of ctx.state.buildings.values()) {
    if (b.owner === player && ruleOf(ctx, b).heal && healerStaffed(ctx, b)) huts.push(b)
  }
  if (!huts.length) return 'Build a healer’s hut and keep it staffed.'
  if (huts.length > 1) huts.sort((a, b) => distance(s, a) - distance(s, b) || a.id - b.id)
  const busy = new Set<number>()
  for (const p of ctx.state.settlers.values()) {
    const tr = p.soldier?.treatment
    if (tr) busy.add(tr)
  }
  const available = huts.filter(b => !busy.has(b.id))
  if (!available.length) return 'All staffed huts have a patient on the way.'
  for (const b of available) {
    if (dispatchPatient(ctx, s, b, offsetTile(ctx, b, ruleOf(ctx, b).heal!.spot))) return null
  }
  return 'No available healer can be reached by land.'
}

/**
 * Healers' huts: a wounded soldier of the hut's player standing on or beside the
 * heal spot is restored to full health, one treatment per heal time; otherwise
 * the most wounded soldier within reach of the work area is called there.
 */
function treat(ctx: Context, soldiers: readonly Settler[], anyTreatment: boolean): void {
  const { state } = ctx
  const allHealers = specialBuildings(ctx).healers
  let huts: Building[] | null = null
  const hasAnyHealBuilding = allHealers.length > 0
  for (let i = 0; i < allHealers.length; i++) {
    const b = allHealers[i]!
    if (healerStaffed(ctx, b)) {
      huts ??= []
      huts.push(b)
    }
  }
  const healerOrders = !!ctx.rules.healerOrders
  if (!huts) {
    if (!anyTreatment) return
    // Clean up any dangling treatment pointers if a hut was destroyed or unstaffed.
    for (let i = 0; i < soldiers.length; i++) {
      const s = soldiers[i]!
      const soldier = s.soldier
      if (!soldier?.treatment) continue
      if (healerOrders) endTreatment(s)
      else if (!hasAnyHealBuilding || !state.buildings.has(soldier.treatment)) delete soldier.treatment
    }
    return
  }
  const full = (s: Settler): number => soldierMaxHealthFor(ctx, s.owner, soldierRule(ctx, s)!.health[s.soldier!.rank - 1]!)
  let woundedByOwner: Map<number, Settler[]> | null = null
  for (let i = 0; i < soldiers.length; i++) {
    const s = soldiers[i]!
    const soldier = s.soldier
    if (!soldier) continue
    if (soldier.treatment) {
      const b = state.buildings.get(soldier.treatment)
      if (healerOrders && (!b || b.owner !== s.owner || !ruleOf(ctx, b).heal || !healerStaffed(ctx, b))) {
        endTreatment(s)
      }
      else if (!b || b.owner !== s.owner || !ruleOf(ctx, b).heal) {
        delete soldier.treatment
      }
    }
    if (!s.inside && !s.aboard && soldier.health < full(s)) {
      woundedByOwner ??= new Map()
      let list = woundedByOwner.get(s.owner)
      if (!list) { list = []; woundedByOwner.set(s.owner, list) }
      list.push(s)
    }
  }
  if (huts.length > 1) huts.sort((a, c) => a.id - c.id)
  if (woundedByOwner) for (const list of woundedByOwner.values()) if (list.length > 1) list.sort((a, c) => a.id - c.id)
  for (const b of huts) {
    const heal = ruleOf(ctx, b).heal!
    if (b.cycle > 0) { b.cycle--; continue }
    const own = woundedByOwner?.get(b.owner)
    if (!own?.length) continue
    const spot = offsetTile(ctx, b, heal.spot), spotPoint = pointAt(ctx, spot)
    const reserved = healerOrders ? own.find(s => s.soldier!.treatment === b.id && s.soldier!.health < full(s)) : undefined
    let patient: Settler | undefined
    if (reserved) {
      if (reserved.action !== 'walking' && distance(reserved, spotPoint) <= 1) patient = reserved
    }
    else {
      for (let i = 0; i < own.length; i++) {
        const s = own[i]!
        if (s.soldier!.health >= full(s) || s.action === 'walking' || distance(s, spotPoint) > 1) continue
        if (!healerOrders || (!s.soldier!.treatment && fieldSoldier(s) && !s.program && s.soldier!.order < 0 && !s.soldier!.attack)) {
          patient = s; break
        }
      }
    }
    if (patient) {
      patient.soldier!.health = full(patient)
      if (reserved) endTreatment(patient)
      else if (patient.soldier!.treatment) stand(patient.soldier!, HOLDING)
      b.cycle = heal.ticks
      emit(ctx, { player: b.owner, type: 'healed', text: `A ${patient.profession} was healed`, entity: patient.id })
      continue
    }
    if (own.some(s => s.soldier!.treatment === b.id && s.soldier!.health < full(s))) continue
    // Soldiers the player has sent somewhere keep their orders; only those standing idle are called.
    const candidates: Settler[] = []
    for (let i = 0; i < own.length; i++) {
      const s = own[i]!, sol = s.soldier!
      if (sol.health >= full(s) || sol.treatment || sol.order >= 0 || sol.attack) continue
      if (healerOrders && (!fieldSoldier(s) || s.program || s.action !== 'idle' || sol.cooldown)) continue
      if (distance(s, b.workArea) <= heal.radius) candidates.push(s)
    }
    if (candidates.length > 1) candidates.sort((a, c) => a.soldier!.health - c.soldier!.health || a.id - c.id)
    for (let i = 0; i < candidates.length; i++) if (dispatchPatient(ctx, candidates[i]!, b, spot)) break
  }
}
finishers.set('chase', () => {})

/** Takes a soldier out of its building onto the door or the nearest free tile. A garrison keeps its last soldier. */
export function leave(ctx: Context, s: Settler): boolean {
  if (!s.inside) { s.soldier!.garrison = 0; return true }
  const b = ctx.state.buildings.get(s.inside)
  if (b && garrisonOf(ctx, b).length <= 1) return false
  const door = b ? doorOf(ctx, b) : tileOf(ctx, s)
  const p = pointAt(ctx, freeTileNear(ctx, door) ?? door)
  s.inside = 0; s.x = p.x; s.y = p.y; s.action = 'idle'; s.program = null; s.soldier!.garrison = 0
  occupy(ctx, s, tileOf(ctx, s))
  return true
}

// Zero-allocation 8×8 spatial combatant grid used during wage() when battles grow large (>=24 combatants).
const COMBAT_CELL_SHIFT = 3
let combatGridActive = false
let combatGridCols = 0
let combatGridRows = 0
let combatGridHead = new Int32Array(0)
let combatGridNext = new Int32Array(0)
let combatGridCount = 0

function resetCombatGrid(width: number, height: number, combatants: readonly Settler[]): void {
  const cols = (width + 7) >> COMBAT_CELL_SHIFT
  const rows = (height + 7) >> COMBAT_CELL_SHIFT
  const cells = cols * rows
  combatGridCols = cols
  combatGridRows = rows
  if (combatGridHead.length < cells) combatGridHead = new Int32Array(cells)
  combatGridHead.fill(-1, 0, cells)
  const cap = Math.max(64, combatants.length + 32)
  if (combatGridNext.length < cap) combatGridNext = new Int32Array(cap)
  combatGridCount = 0
  for (let i = 0; i < combatants.length; i++) {
    const c = combatants[i]!
    const cell = (c.y >> COMBAT_CELL_SHIFT) * cols + (c.x >> COMBAT_CELL_SHIFT)
    combatGridNext[i] = combatGridHead[cell]!
    combatGridHead[cell] = i
  }
  combatGridCount = combatants.length
  combatGridActive = true
}

function addCombatantToGrid(index: number, s: Settler): void {
  if (!combatGridActive) return
  if (index >= combatGridNext.length) {
    const next = new Int32Array(Math.max(index + 32, combatGridNext.length * 2))
    next.set(combatGridNext)
    combatGridNext = next
  }
  const cell = (s.y >> COMBAT_CELL_SHIFT) * combatGridCols + (s.x >> COMBAT_CELL_SHIFT)
  combatGridNext[index] = combatGridHead[cell]!
  combatGridHead[cell] = index
  combatGridCount = index + 1
}

// Per-wage() cached wealth totals so combat strikes never rescan all stacks repeatedly.
let strengthCacheActive = false
let strengthCacheInWage = false
let strengthCacheCtx: Context | null = null
let strengthCacheTick = -1
let strengthGoldByOwner = new Int32Array(32)
let strengthGemByOwner = new Int32Array(32)

function buildStrengthCache(ctx: Context): void {
  const wealth = ctx.rules.military?.wealth
  if (!wealth) { strengthCacheActive = false; return }
  const maxPlayers = ctx.state.players.length + 1
  if (strengthGoldByOwner.length < maxPlayers) {
    strengthGoldByOwner = new Int32Array(maxPlayers)
    strengthGemByOwner = new Int32Array(maxPlayers)
  }
  strengthGoldByOwner.fill(0, 0, maxPlayers)
  strengthGemByOwner.fill(0, 0, maxPlayers)
  const good = wealth.good
  const gemWealth = !!ctx.state.combatRules?.gemWealth
  for (const st of ctx.state.stacks.values()) {
    if (st.role === 'input' || st.role === 'construction') continue
    const o = st.owner
    if (o <= 0 || o >= maxPlayers) continue
    if (st.good === good) strengthGoldByOwner[o] = strengthGoldByOwner[o]! + (st.amount - st.reservedOut)
    else if (gemWealth && st.good === 'gems') strengthGemByOwner[o] = strengthGemByOwner[o]! + (st.amount - st.reservedOut)
  }
  strengthCacheCtx = ctx
  strengthCacheTick = ctx.state.tick
  strengthCacheActive = true
}

function invalidateStrengthCache(): void {
  strengthCacheActive = false
  strengthCacheCtx = null
  strengthCacheTick = -1
}

function nearestEnemy(ctx: Context, s: Settler, from: { x: number, y: number }, radius: number, pool?: readonly Settler[]): Settler | undefined {
  if (inPeacetime(ctx.state)) return undefined
  const player = ctx.state.players[s.owner - 1]!
  const visible = player.visible, width = ctx.state.map.width
  const fx = from.x, fy = from.y, owner = s.owner
  const settlers = ctx.state.settlers
  let best: Settler | undefined, bestDist = radius + 1, bestId = Infinity
  if (pool) {
    if (combatGridActive && pool === wageCombatants && pool.length === combatGridCount) {
      const minCX = Math.max(0, (fx - radius) >> COMBAT_CELL_SHIFT)
      const maxCX = Math.min(combatGridCols - 1, (fx + radius) >> COMBAT_CELL_SHIFT)
      const minCY = Math.max(0, (fy - radius) >> COMBAT_CELL_SHIFT)
      const maxCY = Math.min(combatGridRows - 1, (fy + radius) >> COMBAT_CELL_SHIFT)
      for (let cy = minCY; cy <= maxCY; cy++) {
        const rowOff = cy * combatGridCols
        for (let cx = minCX; cx <= maxCX; cx++) {
          let idx = combatGridHead[rowOff + cx]!
          while (idx >= 0) {
            const other = pool[idx]!
            idx = combatGridNext[idx]!
            if (other.owner === owner || other.inside || other.aboard) continue
            if (!other.soldier && !other.thief) continue
            const dx = other.x - fx, dy = other.y - fy
            if (dx > radius || dx < -radius || dy > radius || dy < -radius) continue
            const d = (dx >= 0) === (dy >= 0) ? (dx < 0 ? (-dx > -dy ? -dx : -dy) : (dx > dy ? dx : dy)) : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
            if (d > radius || d > bestDist || (d === bestDist && other.id >= bestId)) continue
            if (!other.soldier && !other.thief!.uncovered.includes(owner)) continue
            if (!hostile(ctx.state, owner, other.owner)) continue
            if (visible[other.y * width + other.x] !== 1) continue
            if (!settlers.has(other.id)) continue
            best = other; bestDist = d; bestId = other.id
          }
        }
      }
      return best
    }
    for (let i = 0, len = pool.length; i < len; i++) {
      const other = pool[i]!
      if (other.owner === owner || other.inside || other.aboard) continue
      if (!other.soldier && !other.thief) continue
      const dx = other.x - fx, dy = other.y - fy
      if (dx > radius || dx < -radius || dy > radius || dy < -radius) continue
      const d = (dx >= 0) === (dy >= 0) ? (dx < 0 ? (-dx > -dy ? -dx : -dy) : (dx > dy ? dx : dy)) : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
      if (d > radius || d > bestDist || (d === bestDist && other.id >= bestId)) continue
      if (!other.soldier && !other.thief!.uncovered.includes(owner)) continue
      if (!hostile(ctx.state, owner, other.owner)) continue
      if (visible[other.y * width + other.x] !== 1) continue
      if (!settlers.has(other.id)) continue
      best = other; bestDist = d; bestId = other.id
    }
    return best
  }
  for (const other of settlers.values()) {
    if (other.owner === owner || other.inside || other.aboard) continue
    if (!other.soldier && !other.thief) continue
    const dx = other.x - fx, dy = other.y - fy
    if (dx > radius || dx < -radius || dy > radius || dy < -radius) continue
    const d = (dx >= 0) === (dy >= 0) ? (dx < 0 ? (-dx > -dy ? -dx : -dy) : (dx > dy ? dx : dy)) : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
    if (d > radius || d > bestDist || (d === bestDist && other.id >= bestId)) continue
    if (!other.soldier && !other.thief!.uncovered.includes(owner)) continue
    if (!hostile(ctx.state, owner, other.owner)) continue
    if (visible[other.y * width + other.x] !== 1) continue
    best = other; bestDist = d; bestId = other.id
  }
  return best
}

/**
 * log2(n) in 1/65536 units. Squaring and halving are exact or correctly rounded
 * in IEEE arithmetic, so every host computes the same value, unlike Math.log.
 */
export function log2Fixed(n: number): number {
  let x = n, whole = 0, fraction = 0
  while (x >= 2) { x /= 2; whole++ }
  for (let bit = 15; bit >= 0; bit--) { x *= x; if (x >= 2) { x /= 2; fraction |= 1 << bit } }
  return whole * 65536 + fraction
}

/** A player's fighting strength in thousandths from the wealth rule, or full strength when the rules have none. */
export function strength(ctx: Context, owner: number, tile: number): number {
  const wealth = ctx.rules.military?.wealth
  if (!wealth) return 1000
  let stock = 0
  let gemStock = 0
  const civ = ctx.state.players[owner - 1]?.civilization
  const countGems = !!ctx.state.combatRules?.gemWealth && civ === 'egyptian'
  if (strengthCacheInWage && !strengthCacheActive) buildStrengthCache(ctx)
  if (strengthCacheActive && strengthCacheCtx === ctx && strengthCacheTick === ctx.state.tick && owner > 0 && owner < strengthGoldByOwner.length) {
    stock = strengthGoldByOwner[owner]!
    if (countGems) gemStock = strengthGemByOwner[owner]!
  }
  else {
    // Only goods the player can hand out count, as the reference counts offered material.
    for (const st of ctx.state.stacks.values()) {
      if (st.owner !== owner || st.role === 'input' || st.role === 'construction') continue
      if (st.good === wealth.good) stock += st.amount - st.reservedOut
      else if (countGems && st.good === 'gems') gemStock += st.amount - st.reservedOut
    }
  }
  if (gemStock > 0) stock += Math.round(gemStock * 1.5)
  const start = wealth.start[Math.min(wealth.start.length, ctx.state.players.length) - 1]!
  const value = Math.floor((log2Fixed(stock * 100 + start) - log2Fixed(100)) * 1000 / (wealth.doublings * 65536))
  const base = tile >= 0 && ctx.state.map.owner[tile] === owner ? Math.max(value, wealth.ownGround) : value
  return base + combatStrengthBonusFor(ctx, owner)
}

/** The lattice direction that brings a step closest to a target, for facing it. */
function facing(from: Point, to: Point): Direction {
  let best = 0, bestD = Infinity
  for (let d = 0; d < 6; d++) {
    const dx = to.x - (from.x + DIRECTIONS[d]![0]), dy = to.y - (from.y + DIRECTIONS[d]![1])
    const dist = (dx >= 0) === (dy >= 0) ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.abs(dx) + Math.abs(dy)
    if (dist < bestD) { bestD = dist; best = d }
  }
  return best as Direction
}

type Vehicle = { kind: 'siege', it: SiegeEngine } | { kind: 'donkey', it: Donkey } | { kind: 'ship', it: Ship }

/**
 * The nearest enemy siege engine, donkey or ship a soldier can strike from where he stands, where the rules let
 * vehicles be harmed. A blade reaches what stands beside it, so only a bowman reaches a ship on the water. Like
 * any enemy, a vehicle must be at war with the soldier's player and in his player's sight.
 */
function nearestVehicle(ctx: Context, s: Settler, minDist: number, maxDist: number, includeShips: boolean): Vehicle | undefined {
  if (!ctx.rules.vehicleDamage || inPeacetime(ctx.state)) return undefined
  const { siege, donkeys, ships } = ctx.state
  if (!siege?.length && !donkeys?.length && (!includeShips || !ships?.length)) return undefined
  const seen = ctx.state.players[s.owner - 1]!.visible, width = ctx.state.map.width
  const sx = s.x, sy = s.y, owner = s.owner
  let bestKind: Vehicle['kind'] | null = null
  let bestIt: SiegeEngine | Donkey | Ship | null = null
  let bestDist = maxDist + 1, bestId = Infinity
  if (siege) {
    for (let i = 0, len = siege.length; i < len; i++) {
      const it = siege[i]!
      if (it.health <= 0 || it.owner === owner) continue
      const dx = it.x - sx, dy = it.y - sy
      if (dx > maxDist || dx < -maxDist || dy > maxDist || dy < -maxDist) continue
      const d = (dx >= 0) === (dy >= 0) ? (dx < 0 ? (-dx > -dy ? -dx : -dy) : (dx > dy ? dx : dy)) : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
      if (d < minDist || d > maxDist || d > bestDist || (d === bestDist && it.id >= bestId)) continue
      if (!hostile(ctx.state, owner, it.owner) || seen[it.y * width + it.x] !== 1) continue
      bestDist = d; bestId = it.id; bestKind = 'siege'; bestIt = it
    }
  }
  if (donkeys) {
    for (let i = 0, len = donkeys.length; i < len; i++) {
      const it = donkeys[i]!
      if (it.health <= 0 || it.owner === owner) continue
      const dx = it.x - sx, dy = it.y - sy
      if (dx > maxDist || dx < -maxDist || dy > maxDist || dy < -maxDist) continue
      const d = (dx >= 0) === (dy >= 0) ? (dx < 0 ? (-dx > -dy ? -dx : -dy) : (dx > dy ? dx : dy)) : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
      if (d < minDist || d > maxDist || d > bestDist || (d === bestDist && it.id >= bestId)) continue
      if (!hostile(ctx.state, owner, it.owner) || seen[it.y * width + it.x] !== 1) continue
      bestDist = d; bestId = it.id; bestKind = 'donkey'; bestIt = it
    }
  }
  if (includeShips && ships) {
    for (let i = 0, len = ships.length; i < len; i++) {
      const it = ships[i]!
      if (it.health <= 0 || it.owner === owner) continue
      const dx = it.x - sx, dy = it.y - sy
      if (dx > maxDist || dx < -maxDist || dy > maxDist || dy < -maxDist) continue
      const d = (dx >= 0) === (dy >= 0) ? (dx < 0 ? (-dx > -dy ? -dx : -dy) : (dx > dy ? dx : dy)) : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
      if (d < minDist || d > maxDist || d > bestDist || (d === bestDist && it.id >= bestId)) continue
      if (!hostile(ctx.state, owner, it.owner) || seen[it.y * width + it.x] !== 1) continue
      bestDist = d; bestId = it.id; bestKind = 'ship'; bestIt = it
    }
  }
  return bestKind ? { kind: bestKind, it: bestIt } as Vehicle : undefined
}

function vehicleInReach(ctx: Context, s: Settler, rule: SoldierRule): Vehicle | undefined {
  return nearestVehicle(ctx, s, rule.range[0], rule.range[1], !!rule.ranged)
}

/** The nearest enemy siege engine or donkey a soldier sees and may go to. Ships are left to bowmen who have them in range. */
function vehicleToPursue(ctx: Context, s: Settler): Vehicle | undefined {
  if (ctx.rules.vehicleDamage !== 'soldiers-pursue') return undefined
  return nearestVehicle(ctx, s, 0, military(ctx).searchRadius, false)
}

/** A blow or a shot at a vehicle. It lands at once: a vehicle is too slow to step out from under an arrow. */
function strikeVehicle(ctx: Context, attacker: Settler, target: Vehicle): void {
  const damage = blow(ctx, attacker, tileOf(ctx, attacker), target.it), it = target.it
  it.health = Math.max(0, it.health - damage)
  if (it.health > 0) return
  if (target.kind === 'donkey') { removeDonkey(ctx, target.it, 'killed by the enemy'); return }
  if (target.kind === 'ship') { sinkShip(ctx, target.it, 'sunk by the enemy'); return }
  ctx.state.siege = ctx.state.siege!.filter(e => e.id !== it.id)
  emit(ctx, { player: it.owner, type: 'siege-lost', text: `Your ${target.it.kind} was destroyed`, entity: it.id, tile: tileOf(ctx, it) })
}

/** A blow or a shot. Arrows fly two ticks per step plus a release time and are resolved when they land. */
function strike(ctx: Context, attacker: Settler, target: Settler, from: number): void {
  const rule = soldierRule(ctx, attacker)!
  const damage = blow(ctx, attacker, from, target)
  if (!rule.ranged) { hurt(ctx, target, damage); return }
  const projectile: Projectile = { id: nextId(ctx), owner: attacker.owner, from, to: tileOf(ctx, target), target: target.id, damage, fired: ctx.state.tick, arrives: ctx.state.tick + 4 + distance(pointAt(ctx, from), target) * 2 }
  ;(ctx.state.projectiles ??= []).push(projectile)
}

/**
 * Classic Settlers III / monogameSettlers high-ground combat modifier.
 * Downhill attacks gain up to +25% damage (+6%/step ranged, +5%/step melee); uphill suffers up to -12%.
 */
export function elevationCombatMultiplier(attackerElev: number, defenderElev: number, ranged: boolean): number {
  const delta = attackerElev - defenderElev
  if (delta === 0) return 1
  if (delta > 0) return Math.min(1.25, 1 + delta * (ranged ? 0.06 : 0.05))
  return Math.max(0.88, 1 + delta * 0.04)
}

/** Turns the attacker to his target, starts his recovery and gives the damage of this blow. */
function blow(ctx: Context, attacker: Settler, from: number, target: Point): number {
  const rule = soldierRule(ctx, attacker)!
  attacker.dir = facing(pointAt(ctx, from), target)
  // Damage is the rank's strength scaled by the player's fighting strength where the soldier stands, at least one point.
  // Festering Fear halves the blows of an enemy fighting on the caster's land; Horus strengthens soldiers; Ch'ih-Yu motivates swordsmen.
  let fear = false, morale = false, motivate = false
  if (attacker.effects?.length) {
    const tick = ctx.state.tick, landOwner = ctx.state.map.owner[from]
    for (let i = 0; i < attacker.effects.length; i++) {
      const e = attacker.effects[i]!
      if (e.until <= tick) continue
      if (e.kind === 'fear' && landOwner === e.caster) fear = true
      else if (e.kind === 'morale') morale = true
      else if (e.kind === 'motivate') motivate = true
    }
  }
  let percent = 100
  if (fear) percent = Math.round(percent * combatSpellPercent(ctx.rules, 'festering-fear', 50) / 100)
  if (morale) percent = Math.round(percent * combatSpellPercent(ctx.rules, 'strengthen-soldiers', 200) / 100)
  if (motivate) percent = Math.round(percent * combatSpellPercent(ctx.rules, 'motivate-swordsmen', 133) / 100)
  if (ctx.state.combatRules?.elevationBonus) {
    const targetTile = target.y * ctx.state.map.width + target.x
    const attElev = ctx.state.map.elevation[from] ?? 0
    const defElev = ctx.state.map.elevation[targetTile] ?? attElev
    percent = Math.round(percent * elevationCombatMultiplier(attElev, defElev, !!rule.ranged))
  }
  const damage = Math.max(1, Math.round(rule.strength[attacker.soldier!.rank - 1]! * strength(ctx, attacker.owner, tileOf(ctx, attacker)) * percent / 100000))
  attacker.soldier!.cooldown = motivate ? Math.max(1, Math.floor(rule.attackTicks / 2)) : rule.attackTicks
  return damage
}

/** Wooden gatehouse door HP for military buildings when gatehouse doors are active. */
export function gatehouseDoorMax(type: string): number {
  if (type === 'castle') return 120
  if (type === 'large-tower') return 90
  return 60
}

/** Regenerates damaged gatehouse doors after 5 seconds (50 ticks) out of combat over 30 seconds. */
export function regenerateGatehouseDoors(ctx: Context): void {
  if (!ctx.state.combatRules?.gatehouseDoors) return
  const tick = ctx.state.tick
  if (tick % 10 !== 0) return
  for (const b of ctx.state.buildings.values()) {
    if (b.phase !== 'active' || b.doorHealth === undefined) continue
    const maxDoor = gatehouseDoorMax(b.type)
    if (b.doorHealth >= maxDoor) { delete b.doorHealth; delete b.doorHitTick; continue }
    if (tick - (b.doorHitTick ?? 0) < 50) continue
    // Never regenerate a completely breached (0 HP) gatehouse door while hostile soldiers remain near the fort (R6)
    if (b.doorHealth === 0) {
      const searchR = military(ctx).searchRadius
      let hostileNearby = false
      for (const s of ctx.state.settlers.values()) {
        if (!s.soldier || s.inside || s.aboard || !hostile(ctx.state, b.owner, s.owner)) continue
        if (distance(s, b) <= searchR) { hostileNearby = true; break }
      }
      if (hostileNearby) continue
    }
    const next = Math.min(maxDoor, b.doorHealth + Math.max(1, Math.ceil(maxDoor / 30)))
    if (next >= maxDoor) { delete b.doorHealth; delete b.doorHitTick }
    else b.doorHealth = next
  }
}

function hurt(ctx: Context, target: Settler, damage: number): void {
  const life = target.soldier ?? target.thief
  if (!life || !ctx.state.settlers.has(target.id)) return
  let shield = false
  if (target.effects?.length) {
    const tick = ctx.state.tick
    for (let i = 0; i < target.effects.length; i++) {
      const e = target.effects[i]!
      if (e.kind === 'shield' && e.until > tick) { shield = true; break }
    }
  }
  let applied = shield ? Math.max(1, Math.round(damage * combatSpellPercent(ctx.rules, 'chih-yus-shield', 66) / 100)) : damage
  if (ctx.state.combatRules?.pikemanArmor && target.profession === 'pikeman') {
    applied = Math.max(1, Math.floor(applied * 0.5))
  }
  life.health = Math.max(0, life.health - applied)
  if (life.health > 0) return
  // A fallen soldier leaves the world with the weapon, which was equipment rather than goods.
  // A fallen thief drops what he carried; it stays with his player.
  if (target.cargo) dropCargo(ctx, target)
  if (target.holding) vacate(ctx, target, tileOf(ctx, target))
  ctx.state.settlers.delete(target.id)
  ledger(ctx, target.owner).deaths++
  emit(ctx, { player: target.owner, type: 'death', text: `A ${target.profession} fell`, tile: tileOf(ctx, target) })
}

/** Arrows land at their tick and hurt their target only if it still stands within a step of where they were aimed. */
function fly(ctx: Context): void {
  const list = ctx.state.projectiles
  if (!list?.length) return
  const tick = ctx.state.tick
  let hasArrived = false
  for (let i = 0; i < list.length; i++) if (list[i]!.arrives <= tick) { hasArrived = true; break }
  if (!hasArrived) return
  const kept: Projectile[] = [], landed: Projectile[] = []
  for (let i = 0; i < list.length; i++) {
    const p = list[i]!
    if (p.arrives > tick) kept.push(p)
    else landed.push(p)
  }
  ctx.state.projectiles = kept
  for (let i = 0; i < landed.length; i++) {
    const p = landed[i]!
    if (p.kind && p.kind !== 'arrow') continue
    const target = ctx.state.settlers.get(p.target)
    if (target && !target.inside && distance(target, pointAt(ctx, p.to)) <= 1) hurt(ctx, target, p.damage)
  }
}

/** One decision for a soldier outside: fight what is in reach, close in on what is seen, then follow orders. */
function act(ctx: Context, s: Settler, combatants: Settler[]): void {
  if (s.effects?.some(e => e.kind === 'frozen' && e.until > ctx.state.tick)) return
  const soldier = s.soldier!, rule = soldierRule(ctx, s)!
  if (soldier.cooldown > 0 && --soldier.cooldown > 0) return
  if (s.action === 'working' && !s.program) s.action = 'idle'
  if (s.program && !['march', 'chase', 'settle'].includes(s.program.kind)) return
  // Marching soldiers only answer enemies within reach; others look as far as they search.
  const marching = s.program?.kind === 'march' && soldier.order >= 0
  const disarmed = rule.ranged && s.effects?.some(e => e.kind === 'no-arrows' && e.until > ctx.state.tick)
  // A forced move ignores every enemy until it arrives (manual: "Ignoring the Opponent").
  const target = (soldier.forced && soldier.order >= 0) || disarmed ? undefined : nearestEnemy(ctx, s, s, marching ? rule.range[1] : military(ctx).searchRadius, combatants)
  if (s.action === 'walking') {
    // A step cannot be interrupted: stop on the tile being entered once the target is in reach from there,
    // or turn toward a newly seen enemy after this step.
    const reach = target ? distance(pointAt(ctx, s.next), target) : -1
    if (target && ((reach >= rule.range[0] && reach <= rule.range[1]) || s.program?.kind !== 'chase')) { s.path = []; s.program = { kind: 'chase', ref: target.id, steps: [{ op: 'go', tile: s.next }], pc: 0 } }
    // Going after a vehicle, he stops on the tile being entered once it is in reach from there.
    if (!target && s.program?.kind === 'chase' && !disarmed) {
      const ref = s.program.ref
      let quarry: Point | undefined
      const siege = ctx.state.siege
      if (siege) {
        for (let i = 0; i < siege.length; i++) if (siege[i]!.id === ref) { quarry = siege[i]!; break }
      }
      if (!quarry && ctx.state.donkeys) {
        const donkeys = ctx.state.donkeys
        for (let i = 0; i < donkeys.length; i++) if (donkeys[i]!.id === ref) { quarry = donkeys[i]!; break }
      }
      const d = quarry ? distance(pointAt(ctx, s.next), quarry) : -1
      if (quarry && d >= rule.range[0] && d <= rule.range[1]) { s.path = []; s.program = { kind: 'chase', ref, steps: [{ op: 'go', tile: s.next }], pc: 0 } }
    }
    return
  }
  const farthestStep = (fromTile: number, threat: Point): number | undefined => {
    const around = neighbours(ctx.state.map, fromTile)
    let bestTile: number | undefined, bestDist = -1
    for (let i = 0; i < around.length; i++) {
      const t = around[i]!
      if (!passable(ctx, t)) continue
      const td = distance(pointAt(ctx, t), threat)
      if (td > bestDist || (td === bestDist && t < bestTile!)) { bestDist = td; bestTile = t }
    }
    return bestTile
  }
  if (target) {
    const d = distance(s, target)
    if (d >= rule.range[0] && d <= rule.range[1]) {
      s.program = null; s.path = []
      strike(ctx, s, target, tileOf(ctx, s))
      s.action = 'working'; s.step = 0
      occupy(ctx, s, tileOf(ctx, s))
      return
    }
    if (d < rule.range[0]) {
      // Too close to shoot: step away from the enemy.
      const away = farthestStep(tileOf(ctx, s), target)
      if (away !== undefined && distance(pointAt(ctx, away), target) > d) start(ctx, s, 'chase', target.id, [{ op: 'go', tile: away }])
      return
    }
    if (soldier.stance === 'hold') return
    if (s.program?.kind !== 'chase' || s.program.ref !== target.id) start(ctx, s, 'chase', target.id, [{ op: 'go', tile: tileOf(ctx, target), adjacent: true }])
    return
  }
  // With no enemy soldier to answer, an enemy vehicle in reach is struck where it stands.
  const vehicle = (soldier.forced && soldier.order >= 0) || disarmed ? undefined : vehicleInReach(ctx, s, rule)
  if (vehicle) {
    s.program = null; s.path = []
    strikeVehicle(ctx, s, vehicle)
    s.action = 'working'; s.step = 0
    occupy(ctx, s, tileOf(ctx, s))
    return
  }
  // Where the rules send soldiers after vehicles, one with no orders in hand goes to the nearest he sees.
  const quarry = soldier.stance === 'hold' || marching || soldier.attack || soldier.garrison || (soldier.forced && soldier.order >= 0) || disarmed ? undefined : vehicleToPursue(ctx, s)
  if (quarry) {
    const d = distance(s, quarry.it)
    if (d < rule.range[0]) {
      const away = farthestStep(tileOf(ctx, s), quarry.it)
      if (away !== undefined && distance(pointAt(ctx, away), quarry.it) > d) start(ctx, s, 'chase', quarry.it.id, [{ op: 'go', tile: away }])
    }
    else if (s.program?.kind !== 'chase' || s.program.ref !== quarry.it.id) start(ctx, s, 'chase', quarry.it.id, [{ op: 'go', tile: tileOf(ctx, quarry.it), adjacent: true }])
    return
  }
  if (s.program?.kind === 'chase') s.program = null
  if (soldier.attack) { assault(ctx, s, combatants); return }
  // A target covered by a building, site or tree is reached beside it.
  if (soldier.order >= 0 && !s.program) start(ctx, s, 'march', soldier.order, [{ op: 'go', tile: soldier.order, adjacent: !passable(ctx, soldier.order) }])
}

const attackable = (ctx: Context, b: Building | undefined, owner: number): b is Building => !inPeacetime(ctx.state) && !!b && hostile(ctx.state, owner, b.owner) && b.phase === 'active' && !!ruleOf(ctx, b).garrison

/** The map controls and command validator must agree even at the edge of the fog. */
export function visibleAttackTarget(ctx: Context, player: number, id: number): Building | undefined {
  const b = ctx.state.buildings.get(id)
  if (!attackable(ctx, b, player)) return
  const seen = ctx.state.players[player - 1]?.visible
  if (seen && ruleOf(ctx, b).footprint.some(([dx, dy]) => seen[tileOf(ctx, { x: b.x + dx, y: b.y + dy })] === 1)) return b
}

/** At an enemy military building: its soldiers come out one at a time to fight; with none left inside, it is taken. */
function assault(ctx: Context, s: Settler, combatants: Settler[]): void {
  const b = ctx.state.buildings.get(s.soldier!.attack)
  if (!attackable(ctx, b, s.owner)) { s.soldier!.attack = 0; stand(s.soldier!, NO_ORDER); return }
  const door = doorOf(ctx, b)
  const doorPt = pointAt(ctx, door)
  const sRule = soldierRule(ctx, s)
  const isRangedArcher = ranged(ctx, s) && !!sRule?.range && !s.effects?.some(e => e.kind === 'no-arrows' && e.until > ctx.state.tick)
  const doorIntact = !!ctx.state.combatRules?.gatehouseDoors && (b.doorHealth ?? gatehouseDoorMax(b.type)) > 0
  const maxArcherRange = sRule?.range ? (Array.isArray(sRule.range) ? sRule.range[1] : sRule.range) : military(ctx).defendRadius
  const effectiveRange = (isRangedArcher && doorIntact) ? maxArcherRange : military(ctx).defendRadius
  if (distance(s, doorPt) > effectiveRange) {
    if (!s.program) start(ctx, s, 'march', door, [{ op: 'go', tile: door, adjacent: true }])
    return
  }
  // When gatehouse doors are active, wooden doors must be breached before defenders emerge or forts are captured.
  if (ctx.state.combatRules?.gatehouseDoors) {
    const maxDoor = gatehouseDoorMax(b.type)
    const curDoor = b.doorHealth ?? maxDoor
    if (curDoor > 0) {
      if (s.soldier!.cooldown <= 0) {
        s.action = 'working'; s.step = 0
        const rawDmg = blow(ctx, s, tileOf(ctx, s), doorPt)
        const dmg = ranged(ctx, s) ? Math.max(1, Math.round(rawDmg * 0.25)) : rawDmg
        const nextDoor = Math.max(0, curDoor - dmg)
        b.doorHealth = nextDoor
        b.doorHitTick = ctx.state.tick
        if (curDoor === maxDoor) emit(ctx, { player: b.owner, type: 'building-attacked', text: `Your ${ruleOf(ctx, b).name} gate is under attack!`, entity: b.id, tile: door })
      }
      return
    }
  }
  // Infantry defend the door first; bowmen leave the walls only when no infantry is left.
  const inside = garrisonOf(ctx, b)
  const defender = inside.find(d => !ranged(ctx, d)) ?? inside[0]
  if (defender) {
    defender.inside = 0
    const p = pointAt(ctx, freeTileNear(ctx, door) ?? door)
    defender.x = p.x; defender.y = p.y; defender.action = 'idle'; defender.program = null
    occupy(ctx, defender, tileOf(ctx, defender))
    const newIdx = combatants.length
    combatants.push(defender)
    if (combatants === wageCombatants) addCombatantToGrid(newIdx, defender)
    return
  }
  capture(ctx, b, s)
}

/** The building, its goods and the land it holds pass to the attacker's player. */
export function capture(ctx: Context, b: Building, conqueror: Settler): void {
  const loser = b.owner, winner = conqueror.owner, rule = ruleOf(ctx, b)
  invalidateStrengthCache()
  cancelJobsFor(ctx, b, 'building captured')
  for (const s of [...ctx.state.settlers.values()]) {
    if (s.owner !== loser) continue
    if (s.workplace === b.id || s.inside === b.id) release(ctx, s, 'building captured')
    // Soldiers on their way to this garrison stop.
    if (s.soldier?.garrison === b.id) { s.soldier.garrison = 0; if (s.program?.kind === 'garrison') s.program = null }
  }
  for (const stack of ctx.state.stacks.values()) {
    if (stack.building !== b.id) continue
    if (stack.amount) transferGoods(ctx, stack.owner, winner, stack.good, stack.amount)
    stack.owner = winner
  }
  b.owner = winner
  b.suspended = false
  delete b.doorHealth
  delete b.doorHitTick
  conqueror.soldier!.attack = 0; stand(conqueror.soldier!, NO_ORDER); conqueror.soldier!.garrison = b.id
  start(ctx, conqueror, 'garrison', b.id, [{ op: 'go', tile: doorOf(ctx, b) }, { op: 'enter', building: b.id }])
  emit(ctx, { player: winner, type: 'capture', text: `You captured a ${rule.name}`, entity: b.id, tile: doorOf(ctx, b) })
  emit(ctx, { player: loser, type: 'captured', text: `Your ${rule.name} was captured`, entity: b.id, tile: doorOf(ctx, b) })
  const winLedger = ctx.state.ledger[winner]
  if (winLedger) winLedger.captures = (winLedger.captures ?? 0) + 1
  const loseLedger = ctx.state.ledger[loser]
  if (loseLedger) loseLedger.buildingsLost = (loseLedger.buildingsLost ?? 0) + 1
  redraw(ctx, b)
}

/**
 * Land within a captured building's reach goes to the nearest active military
 * building that covers it. Other buildings left standing on land their owner
 * lost are destroyed without refund: their goods drop where they stood and
 * their people are released.
 */
export function redraw(ctx: Context, captured: Building): void {
  const { state } = ctx, map = state.map
  const holders: Building[] = []
  for (const b of state.buildings.values()) if (b.phase === 'active' && ruleOf(ctx, b).territory) holders.push(b)
  for (const t of held(ctx, captured)) {
    const p = pointAt(ctx, t)
    let nearest: Building | undefined
    let bestDist = Infinity
    for (let i = 0; i < holders.length; i++) {
      const b = holders[i]!
      if (!holds(ruleOf(ctx, b), b, p)) continue
      const d = distance(b, p)
      if (d < bestDist || (d === bestDist && b.id < nearest!.id)) { bestDist = d; nearest = b }
    }
    map.owner[t] = nearest?.owner ?? 0
    changed(ctx, t)
  }
  claimSupplies(ctx)
  state.navigation++
  for (const b of [...state.buildings.values()]) {
    const rule = ruleOf(ctx, b)
    if (rule.military && b.phase === 'active') continue
    if (rule.footprint.every(([dx, dy]) => map.owner[tileOf(ctx, { x: b.x + dx, y: b.y + dy })] === b.owner)) continue
    cancelJobsFor(ctx, b, 'land lost')
    for (const s of [...state.settlers.values()]) if (s.workplace === b.id || s.inside === b.id) release(ctx, s, 'land lost')
    moveStackGoodsToGround(ctx, b, null)
    for (const [t, id] of [...state.claims]) if (state.settlers.get(id)?.workplace === b.id) state.claims.delete(t)
    if (ctx.rules.healerOrders && rule.heal) {
      for (const s of state.settlers.values()) if (s.soldier?.treatment === b.id) endTreatment(s)
    }
    if (state.siege?.length) {
      for (const e of state.siege) if (e.attack === b.id) { e.attack = 0; e.path = [] }
    }
    templeLost(ctx, b)
    markFootprint(ctx, b, 0)
    state.buildings.delete(b.id)
    emit(ctx, { player: b.owner, type: 'destroyed', text: `${rule.name} was lost with its land`, tile: doorOf(ctx, b) })
  }
}

const wallFortIdsScratch: number[] = []

/** Bowmen on the walls shoot at visible enemies in reach of their building. */
function walls(ctx: Context, combatants: readonly Settler[], archersByFort: Map<number, Settler[]>): void {
  if (!archersByFort.size) return
  wallFortIdsScratch.length = 0
  for (const id of archersByFort.keys()) wallFortIdsScratch.push(id)
  if (wallFortIdsScratch.length > 1) wallFortIdsScratch.sort((a, c) => a - c)
  const towerRange = military(ctx).towerRange
  for (let fi = 0; fi < wallFortIdsScratch.length; fi++) {
    const id = wallFortIdsScratch[fi]!
    const b = ctx.state.buildings.get(id)
    if (!b || b.phase !== 'active' || !ruleOf(ctx, b).garrison) continue
    const door = doorOf(ctx, b), doorPoint = pointAt(ctx, door)
    const archers = archersByFort.get(id)!
    if (archers.length > 1) archers.sort((a, c) => a.id - c.id)
    for (let ai = 0; ai < archers.length; ai++) {
      const archer = archers[ai]!
      if (archer.effects?.some(e => (e.kind === 'frozen' || e.kind === 'no-arrows') && e.until > ctx.state.tick)) continue
      if (archer.soldier!.cooldown > 0 && --archer.soldier!.cooldown > 0) continue
      if (!combatants.length) continue
      const target = nearestEnemy(ctx, archer, doorPoint, towerRange, combatants)
      if (target) strike(ctx, archer, target, door)
    }
  }
}

const regroupCandidatesScratch: Settler[] = []

/** Defenders with no enemy in sight go back inside. */
function regroup(ctx: Context, combatants: readonly Settler[], soldiers: readonly Settler[], startSettlerCount: number): void {
  regroupCandidatesScratch.length = 0
  const settlersMap = ctx.state.settlers
  const checkAlive = settlersMap.size !== startSettlerCount
  for (let i = 0; i < soldiers.length; i++) {
    const s = soldiers[i]!
    const soldier = s.soldier
    if (soldier?.garrison && !s.inside && !s.aboard && !s.program && soldier.cooldown <= 0 && (!checkAlive || settlersMap.has(s.id))) {
      regroupCandidatesScratch.push(s)
    }
  }
  if (!regroupCandidatesScratch.length) return
  const searchRadius = military(ctx).searchRadius
  for (let i = 0; i < regroupCandidatesScratch.length; i++) {
    const s = regroupCandidatesScratch[i]!
    const b = ctx.state.buildings.get(s.soldier!.garrison)
    if (!b || b.owner !== s.owner) { s.soldier!.garrison = 0; continue }
    if (!nearestEnemy(ctx, s, s, searchRadius, combatants)) start(ctx, s, 'garrison', b.id, [{ op: 'go', tile: doorOf(ctx, b) }, { op: 'enter', building: b.id }])
  }
}

const wageCombatants: Settler[] = []
const wageSoldiers: Settler[] = []
const wageArchersByFort = new Map<number, Settler[]>()
const wageArcherPool: Settler[][] = []

/** The military pass for one tick: arrows land, barracks recruit, garrisons fill, then each soldier decides. */
export function wage(ctx: Context): void {
  if (!ctx.rules.military) return
  fly(ctx)
  if (ctx.state.combatRules?.gatehouseDoors) regenerateGatehouseDoors(ctx)
  if (ctx.state.tick % ctx.rules.logistics.assignmentInterval === 0) { enlist(ctx); station(ctx); autoRetreatWounded(ctx) }
  wageCombatants.length = 0
  wageSoldiers.length = 0
  if (wageArchersByFort.size > 0) {
    for (const list of wageArchersByFort.values()) {
      list.length = 0
      wageArcherPool.push(list)
    }
    wageArchersByFort.clear()
  }
  let anyTreatment = false
  let prevSoldierId = -1
  let sorted = true
  const settlersMap = ctx.state.settlers
  for (const s of settlersMap.values()) {
    const sol = s.soldier
    if (sol) {
      if (s.id < prevSoldierId) sorted = false
      prevSoldierId = s.id
      wageSoldiers.push(s)
      if (sol.treatment) anyTreatment = true
      if (s.inside && sol.garrison === s.inside && ranged(ctx, s)) {
        let list = wageArchersByFort.get(s.inside)
        if (!list) { list = wageArcherPool.pop() ?? []; wageArchersByFort.set(s.inside, list) }
        list.push(s)
      }
      if (!s.inside && !s.aboard) wageCombatants.push(s)
    }
    else if (s.thief && !s.inside && !s.aboard) {
      wageCombatants.push(s)
    }
  }
  const startSettlerCount = settlersMap.size
  treat(ctx, wageSoldiers, anyTreatment)
  combatGridActive = false
  if (wageCombatants.length >= 24) resetCombatGrid(ctx.state.map.width, ctx.state.map.height, wageCombatants)
  strengthCacheInWage = true
  try {
    if (wageArchersByFort.size > 0) walls(ctx, wageCombatants, wageArchersByFort)
    // Who is outside is asked at each soldier's turn: an assault earlier in this
    // pass can bring a defender out, and one with a higher id still acts this tick.
    if (!sorted && wageSoldiers.length > 1) wageSoldiers.sort((a, c) => a.id - c.id)
    for (let i = 0; i < wageSoldiers.length; i++) {
      const s = wageSoldiers[i]!
      if (s.soldier && !s.inside && !s.aboard && (settlersMap.size === startSettlerCount || settlersMap.has(s.id))) act(ctx, s, wageCombatants)
    }
    regroup(ctx, wageCombatants, wageSoldiers, startSettlerCount)
  }
  finally {
    combatGridActive = false
    strengthCacheInWage = false
    invalidateStrengthCache()
  }
}

/** Most moves one order may hold: three waypoints plus the final destination (manual: "Setting Waypoints"). */
export const MAX_MOVES = 4

/**
 * Move and attack orders from the command queue. A move may be forced (ignoring
 * enemies), a patrol between the soldier's position and the target, or appended
 * as a waypoint to a move in progress. Any other move cancels the previous one.
 * Returns a rejection reason, or null when at least one soldier obeys.
 */
export function command(ctx: Context, player: number, value: Record<string, unknown>): string | null {
  if (!ctx.rules.military) return 'These rules have no soldiers.'
  const { state } = ctx
  const ids = value.soldiers
  if (!Array.isArray(ids) || !ids.length || ids.length > 500 || new Set(ids).size !== ids.length) return 'Choose up to 500 soldiers.'
  const soldiers = ids.map(id => state.settlers.get(id as number))
  if (!soldiers.every(s => s?.owner === player && s.soldier)) return 'Those are not all your soldiers.'
  let building = 0, tile = NO_ORDER
  if (value.type === 'attack') {
    if (inPeacetime(state)) return 'Peacetime truce is active — hostile attacks are disabled.'
    const b = visibleAttackTarget(ctx, player, value.building as number)
    if (!b) return 'Choose a visible enemy military building.'
    building = b.id
  }
  else {
    const { x, y } = value
    if (!Number.isInteger(x) || !Number.isInteger(y) || (x as number) < 0 || (y as number) < 0 || (x as number) >= state.map.width || (y as number) >= state.map.height) return 'Choose a tile on the map.'
    tile = tileOf(ctx, { x: x as number, y: y as number })
  }
  const mode = value.mode ?? 'move', append = value.append ?? false
  if (!['move', 'forced', 'patrol'].includes(mode as string) || typeof append !== 'boolean' || (building && (mode !== 'move' || append))) return 'Unknown kind of move.'
  let sent = 0, full = 0, aboardCount = 0
  for (const s of soldiers as Settler[]) {
    if (s.aboard) { aboardCount++; continue }
    const soldier = s.soldier!
    if (append && !(ctx.rules.healerOrders && soldier.treatment) && soldier.order >= 0 && !soldier.attack && !soldier.patrol) {
      // A waypoint joins the move in progress, up to four moves in all.
      const route = soldier.route ?? []
      if (route.length + 1 >= MAX_MOVES) { full++; continue }
      soldier.route = [...route, tile]
      if (mode === 'forced') soldier.forced = true
      sent++
      continue
    }
    if (!leave(ctx, s)) continue
    s.program = null; s.path = []
    stand(soldier, tile)
    soldier.attack = building
    if (mode === 'forced') soldier.forced = true
    if (mode === 'patrol' && tileOf(ctx, s) !== tile) soldier.patrol = [tileOf(ctx, s), tile]
    sent++
  }
  if (sent) return null
  if (aboardCount > 0 && !full) return 'Disembark soldiers from the ferry before ordering them on land.'
  return full ? 'A move has at most three waypoints before its destination.' : 'Each garrison keeps its last soldier.'
}

export function orderStance(ctx: Context, player: number, value: Record<string, unknown>): string | null {
  if (!ctx.rules.military) return 'These rules have no military.'
  const stance = value.stance
  if (stance !== 'aggressive' && stance !== 'hold') return 'Choose aggressive or hold stance.'
  const ids = Array.isArray(value.soldiers) ? value.soldiers : []
  if (!ids.length || ids.length > 500 || !ids.every(id => Number.isInteger(id))) return 'Choose at least one soldier.'
  let updated = 0
  for (const id of ids as number[]) {
    const s = ctx.state.settlers.get(id)
    if (!s || s.owner !== player || !s.soldier) continue
    if (stance === 'aggressive') delete s.soldier.stance
    else {
      s.soldier.stance = 'hold'
      if (s.program?.kind === 'chase') { s.program = null; s.path = [] }
    }
    updated++
  }
  return updated ? null : 'None of the chosen soldiers belong to you.'
}

export function garrisonCount(ctx: Context, b: Building): number {
  let count = 0
  for (const s of ctx.state.settlers.values()) if (s.inside === b.id && s.soldier?.garrison === b.id) count++
  return count
}
