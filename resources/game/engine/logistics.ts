import type { Context } from './context'
import type { Building, Job, Settler, Stack } from './state'
import { available, createStack, deleteStack, doorOf, emit, nextId, offsetTile, pointAt, prune, record, room, ruleOf, tileOf } from './context'
import { distance } from './geometry'
import { cachedReach } from './routing'
import { effects, finishers, halt, start } from './settlers'

interface Request { building: Building, good: string, need: number, rank: number, tile: number, storage: boolean }

const COOLDOWN = 200

/** Physical pile eligibility shared by loading and the route planner. */
export function availableToLoad(ctx: Context, source: Building, pile: Stack): number {
  if (pile.owner !== source.owner || pile.role === 'construction') return 0
  const dock = !!ruleOf(ctx, source).harbor
  if (pile.role === 'input' && !(dock && ctx.rules.dockSupply === 'route-orders' && pile.building === source.id)) return 0
  return distance(pointAt(ctx, pile.tile), source) <= (dock ? 12 : 14) ? available(pile) : 0
}

/** Goods are always in a stack or a carrier's hands; this finds or creates the slot for a building good. */
export function slot(ctx: Context, b: Building, role: Stack['role'], good: string, capacity: number): Stack {
  const list = ctx.index.buildingStacks.get(b.id)
  if (list) {
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!
      if (s.role === role && s.good === good) { s.capacity = Math.max(capacity, s.amount + s.reservedIn); return s }
    }
  }
  return createStack(ctx, { owner: b.owner, tile: slotTile(ctx, b, role, good), building: b.id, role, good, amount: 0, capacity })
}

export function slotTile(ctx: Context, b: Building, role: Stack['role'], good: string): number {
  const pile = ruleOf(ctx, b).piles.find(p => p.role === role && p.good === good)
  return pile ? offsetTile(ctx, b, pile.at) : doorOf(ctx, b)
}

export function groundStackAt(ctx: Context, tile: number): Stack | null {
  const id = ctx.index.groundStackAt[tile]!
  if (id) {
    const s = ctx.state.stacks.get(id)
    if (s && s.role === 'ground' && s.tile === tile) return s
    ctx.index.groundStackAt[tile] = 0
  }
  return null
}

const DROP_DX = [0, 1, 1, 0, -1, -1] as const
const DROP_DY = [-1, 0, 1, 1, 0, -1] as const

/** Puts goods on the ground near a tile without creating or destroying any. Returns the amount that could not be placed. */
export function dropToGround(ctx: Context, owner: number, tile: number, good: string, amount: number): number {
  const map = ctx.state.map, { width, height, owner: ownerLayer, terrain: terrainLayer, object: objectLayer } = map
  const capacity = ctx.rules.logistics.groundPileCapacity, sameOwner = ctx.rules.groundPileMerging === 'same-owner'
  const buildingAt = ctx.index.buildingAt, doorAt = ctx.index.doorAt
  const seen = new Set([tile]), queue = [tile]
  for (let i = 0; i < queue.length && amount > 0 && i < 2000; i++) {
    const at = queue[i]!, existing = groundStackAt(ctx, at)
    if (existing && (!sameOwner || existing.owner === owner) && existing.good === good && existing.capacity - existing.amount - existing.reservedIn > 0) {
      const n = Math.min(amount, existing.capacity - existing.amount - existing.reservedIn); existing.amount += n; amount -= n
    }
    else if (!existing && (owner || ownerLayer[at] === 0) && buildingAt[at] === 0 && ctx.terrain[terrainLayer[at]!]!.walkable && !(ctx.objects[objectLayer[at]! - 1]?.blocks) && doorAt[at] === 0) {
      const n = Math.min(amount, capacity); createStack(ctx, { owner, tile: at, building: 0, role: 'ground', good, amount: n, capacity }); amount -= n
    }
    if (amount <= 0) break
    const cx = at % width, cy = (at - cx) / width
    for (let d = 0; d < 6; d++) {
      const nx = cx + DROP_DX[d]!, ny = cy + DROP_DY[d]!
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
      const next = ny * width + nx
      if (!seen.has(next)) { seen.add(next); queue.push(next) }
    }
  }
  return amount
}

export function dropCargo(ctx: Context, s: Settler): void {
  if (!s.cargo) return
  const good = s.cargo
  s.cargo = null
  if (dropToGround(ctx, s.owner, s.inside ? doorOf(ctx, ctx.state.buildings.get(s.inside)!) : tileOf(ctx, s), good, 1) > 0) {
    // No ground anywhere nearby: the good stays in hand rather than disappearing.
    s.cargo = good
  }
}

export function cancelJob(ctx: Context, job: Job, reason: string): void {
  if (!ctx.state.jobs.delete(job.id)) return
  const source = ctx.state.stacks.get(job.source)
  if (source && !job.picked) { source.reservedOut--; prune(ctx, source) }
  if (job.kind === 'deliver') {
    const target = ctx.state.stacks.get(job.target)
    // A carrier that already holds the good failed on the way to the destination: back off from that
    // destination for this good, whichever pile supplies it next, so a dropped good cannot loop.
    if (job.picked) ctx.state.cooldowns.set(`deliver-to:${target?.building || job.target}:${job.good}`, ctx.state.tick + COOLDOWN)
    else ctx.state.cooldowns.set(`deliver:${job.source}:${target?.building || job.target}`, ctx.state.tick + COOLDOWN)
    if (target) { target.reservedIn--; prune(ctx, target) }
    const carrier = ctx.state.settlers.get(job.carrier)
    if (carrier) { if (carrier.program?.kind === 'deliver' && carrier.program.ref === job.id) carrier.program = null; halt(carrier); dropCargo(ctx, carrier); carrier.diagnostic = reason }
  }
}

effects.set('pickup', (ctx, s, args) => {
  const job = ctx.state.jobs.get(Number(args.job))
  if (!job || job.picked) return false
  const source = ctx.state.stacks.get(job.source)
  const good = job.kind === 'deliver' ? job.good : job.tool
  if (!source || source.amount < 1 || source.reservedOut < 1 || source.good !== good || s.cargo) return false
  source.amount--; source.reservedOut--; job.picked = true
  s.cargo = good
  prune(ctx, source)
  return true
})

effects.set('drop', (ctx, s, args) => {
  const job = ctx.state.jobs.get(Number(args.job))
  if (!job || job.kind !== 'deliver' || !job.picked || s.cargo !== job.good) return false
  const target = ctx.state.stacks.get(job.target)
  if (!target || target.reservedIn < 1) return false
  target.amount++; target.reservedIn--; s.cargo = null
  ctx.state.jobs.delete(job.id)
  return true
})

finishers.set('deliver', (ctx, s, program, ok, reason) => {
  const job = ctx.state.jobs.get(program.ref)
  if (!ok && job) cancelJob(ctx, job, reason ?? 'interrupted')
  else if (!ok) dropCargo(ctx, s)
})

function slotIndexed(byBuilding: Map<number, Stack[]>, ctx: Context, b: Building, role: Stack['role'], good: string, capacity: number): Stack {
  let list = byBuilding.get(b.id)
  if (list) {
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!
      if (s.role === role && s.good === good) { s.capacity = Math.max(capacity, s.amount + s.reservedIn); return s }
    }
  }
  const created = createStack(ctx, { owner: b.owner, tile: slotTile(ctx, b, role, good), building: b.id, role, good, amount: 0, capacity })
  if (!list) { list = []; byBuilding.set(b.id, list) }
  list.push(created)
  return created
}

function requests(ctx: Context, owner: number, byBuilding: Map<number, Stack[]>): Request[] {
  const list: Request[] = [], player = ctx.state.players[owner - 1]!
  const rankMap = new Map<string, number>()
  const priority = player.settings.transportPriority
  for (let i = 0; i < priority.length; i++) rankMap.set(priority[i]!, i)
  const rank = (good: string): number => rankMap.get(good) ?? 1000
  const buildings: Building[] = []
  for (const b of ctx.state.buildings.values()) if (b.owner === owner) buildings.push(b)
  buildings.sort((a, b) => a.order - b.order || a.id - b.id)
  for (const b of buildings) {
    const rule = ruleOf(ctx, b), door = doorOf(ctx, b)
    if (b.phase !== 'active' && !b.suspended) {
      for (const [good, amount] of Object.entries(rule.cost)) {
        const capacity = amount - (b.used[good] ?? 0)
        if (capacity <= 0) continue
        const stack = slotIndexed(byBuilding, ctx, b, 'construction', good, capacity)
        if (room(stack) > 0) list.push({ building: b, good, need: room(stack), rank: rank(good), tile: door, storage: false })
      }
    }
  }
  // Distribution of goods (manual: Goods menu): among consumers of one good, the building type furthest below its share comes first.
  const share = (good: string, type: string, planned: number): number => {
    const weight = player.settings.distribution?.[good]?.[type] ?? 1
    return weight ? ((player.delivered?.[good]?.[type] ?? 0) + planned) / weight : Infinity
  }
  const inputsByGood = new Map<string, Request[]>()
  for (const b of buildings) {
    if (b.phase !== 'active') continue
    const rule = ruleOf(ctx, b), door = doorOf(ctx, b)
    if (ctx.rules.mineOperations && rule.workflow.kind === 'extract' && rule.workflow.food && (b.suspended || b.shortage === 'exhausted')) continue
    // Delivered surplus from cancelled orders stays physical. Retry the drop
    // on later assignment passes if there is no space near the hall.
    const siege = ctx.rules.siegeSupply === 'queued' ? rule.siege : undefined
    const waiting = Math.max(0, (b.siegeQueue ?? 0) - Number(b.cycle > 0))
    if (siege) {
      const bStacks = byBuilding.get(b.id)
      if (bStacks) {
        for (const stack of [...bStacks]) {
          if (stack.role !== 'input' || stack.reservedOut) continue
          const keep = (siege.buildInputs[stack.good] ?? 0) * waiting
          if (stack.amount <= keep) continue
          stack.amount = keep + dropToGround(ctx, owner, stack.tile, stack.good, stack.amount - keep)
          prune(ctx, stack)
        }
      }
      if (!waiting) continue
    }
    if (rule.siege && (b.suspended || !(b.siegeQueue ?? 0))) continue
    if (rule.shipyard && (b.suspended || !b.shipQueue?.length)) continue
    const offering = ctx.rules.priestOrders && rule.temple === 'small' ? ctx.rules.religion?.offerings?.[player.civilization] : undefined
    for (const [good, capacity] of Object.entries(rule.inputs)) {
      if (offering && good !== offering) continue
      if ((player.settings.distribution?.[good]?.[b.type] ?? 1) === 0) continue
      const stack = slotIndexed(byBuilding, ctx, b, 'input', good, capacity)
      const need = siege ? Math.min(room(stack), (siege.buildInputs[good] ?? 0) * waiting - stack.amount - stack.reservedIn) : room(stack)
      if (need > 0) {
        let group = inputsByGood.get(good)
        if (!group) { group = []; inputsByGood.set(good, group) }
        group.push({ building: b, good, need, rank: 2000 + rank(good), tile: door, storage: false })
      }
    }
  }
  // Each unit of need is placed in turn with the request whose type then has the smallest share, so one pass
  // spreads a good between consumers instead of filling the first in line.
  // Different goods carry distinct transport ranks, so each good's consumers only compete with each other.
  const units: Request[] = []
  const orderedGoods = [...inputsByGood.values()].sort((a, b) => a[0]!.rank - b[0]!.rank)
  for (const group of orderedGoods) {
    if (group.length === 1) {
      const only = group[0]!
      for (let i = 0; i < only.need; i++) units.push({ ...only, need: 1 })
      continue
    }
    const planned = new Map<string, number>()
    for (;;) {
      let next: Request | null = null, nextShare = 0
      for (let i = 0; i < group.length; i++) {
        const r = group[i]!
        if (r.need <= 0) continue
        const value = share(r.good, r.building.type, planned.get(r.building.type) ?? 0)
        if (!next || (value !== nextShare ? value < nextShare : r.building.order !== next.building.order ? r.building.order < next.building.order : r.building.id < next.building.id)) {
          next = r; nextShare = value
        }
      }
      if (!next) break
      units.push({ ...next, need: 1 }); next.need--
      planned.set(next.building.type, (planned.get(next.building.type) ?? 0) + 1)
    }
  }
  list.push(...units)
  if (ctx.rules.dockSupply === 'route-orders') {
    // A landing dock asks for what the cargo ships loading at it still have on order.
    for (const b of buildings) {
      const rule = ruleOf(ctx, b)
      if (b.phase !== 'active' || !rule.harbor) continue
      const wanted = new Map<string, number>()
      for (const ship of ctx.state.ships ?? []) {
        if (ship.owner !== owner || ship.route?.fromHarbor !== b.id) continue
        for (const order of ship.route.orders) if (order.remaining !== 0) wanted.set(order.good, Math.min(rule.harbor.capacity, (wanted.get(order.good) ?? 0) + (order.remaining < 0 ? rule.harbor.capacity : order.remaining)))
      }
      for (const [good, capacity] of wanted) {
        const stack = slotIndexed(byBuilding, ctx, b, 'input', good, capacity)
        if (room(stack) > 0) list.push({ building: b, good, need: room(stack), rank: 3000 + rank(good), tile: doorOf(ctx, b), storage: false })
      }
      // What a finished or changed route left at the dock is put down for anyone to use.
      const bStacks = byBuilding.get(b.id)
      if (bStacks) {
        for (const stack of [...bStacks]) {
          if (stack.role !== 'input' || wanted.has(stack.good) || stack.amount <= 0 || stack.reservedIn || stack.reservedOut) continue
          stack.amount = dropToGround(ctx, owner, stack.tile, stack.good, stack.amount)
          prune(ctx, stack)
        }
      }
    }
  }
  for (const b of buildings) {
    const rule = ruleOf(ctx, b)
    if (b.phase !== 'active' || !rule.storage || (ctx.rules.storageOrders && b.suspended)) continue
    const piles = (byBuilding.get(b.id) ?? []).filter(s => s.role === 'storage' && ctx.state.stacks.has(s.id))
    for (const good of player.settings.stored) {
      const pile = piles.find(s => s.good === good && room(s) > 0)
      if (pile) list.push({ building: b, good, need: room(pile), rank: 4000 + rank(good), tile: doorOf(ctx, b), storage: true })
      else if (piles.length < rule.storage.piles) list.push({ building: b, good, need: rule.storage.capacity, rank: 4000 + rank(good), tile: doorOf(ctx, b), storage: true })
    }
  }
  // Construction first (manual M-01), then consumers by transport priority and distribution share, then storage.
  // The sort is stable, so consumers keep their distribution order within a good.
  return list.sort((a, b) => a.rank - b.rank || (a.rank >= 2000 && a.rank < 4000 ? 0 : a.building.order - b.building.order || a.building.id - b.building.id))
}

/** A new storage pile stays a candidate tile until a worker can deliver to it. */
function target(ctx: Context, request: Request, byBuilding: Map<number, Stack[]>): Stack | number | null {
  const rule = ruleOf(ctx, request.building)
  if (request.storage) {
    const piles = (byBuilding.get(request.building.id) ?? []).filter(s => s.role === 'storage' && ctx.state.stacks.has(s.id))
    const open = piles.find(s => s.good === request.good && room(s) > 0)
    if (open) return open
    // Earlier requests in this pass may have reserved the last pile.
    // Count stacks, since castles share a single delivery tile.
    if (ctx.rules.storageOrders && piles.length >= rule.storage!.piles) return null
    const used = new Set(piles.map(s => s.tile))
    const pile = rule.piles.filter(p => p.role === 'storage').map(p => offsetTile(ctx, request.building, p.at)).find(t => !used.has(t))
    return pile ?? request.tile
  }
  if (request.building.phase !== 'active') return slotIndexed(byBuilding, ctx, request.building, 'construction', request.good, rule.cost[request.good]! - (request.building.used[request.good] ?? 0))
  return slotIndexed(byBuilding, ctx, request.building, 'input', request.good, rule.inputs[request.good] ?? rule.harbor?.capacity ?? 1)
}

export function deliveryReach(ctx: Context, owner: number): (from: number, to: number) => boolean {
  return ctx.rules.deliveryRouting ? cachedReach(ctx, owner) : () => true
}

/** One bounded matching pass: requests in priority order take the nearest offer and the nearest idle carrier. */
export function assignDeliveries(ctx: Context): void {
  const { state } = ctx
  for (const [key, until] of state.cooldowns) if (until <= state.tick) state.cooldowns.delete(key)
  let budget = ctx.rules.logistics.assignmentsPerPass
  const carriersByPlayer = new Map<number, Settler[]>()
  for (const s of state.settlers.values()) {
    if (s.profession === 'carrier' && !s.program && !s.inside && !s.aboard && !s.cargo) {
      let list = carriersByPlayer.get(s.owner)
      if (!list) { list = []; carriersByPlayer.set(s.owner, list) }
      list.push(s)
    }
  }
  if (!carriersByPlayer.size) return
  const byBuilding = new Map<number, Stack[]>()
  const offersByPlayerGood = new Map<number, Map<string, Stack[]>>()
  for (const s of state.stacks.values()) {
    if (s.building) {
      let bList = byBuilding.get(s.building)
      if (!bList) { bList = []; byBuilding.set(s.building, bList) }
      bList.push(s)
    }
    if ((s.role === 'output' || s.role === 'ground' || s.role === 'storage') && available(s) > 0) {
      let byGood = offersByPlayerGood.get(s.owner)
      if (!byGood) { byGood = new Map(); offersByPlayerGood.set(s.owner, byGood) }
      let gList = byGood.get(s.good)
      if (!gList) { gList = []; byGood.set(s.good, gList) }
      gList.push(s)
    }
  }
  for (const player of state.players) {
    if (player.controller === 'observer') continue
    const carriers = carriersByPlayer.get(player.id)
    if (!carriers?.length) continue
    const byGood = offersByPlayerGood.get(player.id)
    if (!byGood) continue
    const reachable = deliveryReach(ctx, player.id)
    for (const request of requests(ctx, player.id, byBuilding)) {
      let need = request.need
      if (state.cooldowns.has(`deliver-to:${request.building.id}:${request.good}`)) continue
      const goodOffers = byGood.get(request.good)
      if (!goodOffers?.length) continue
      const door = pointAt(ctx, request.tile)
      while (need > 0 && budget > 0 && carriers.length) {
        const options: Stack[] = []
        for (let i = 0; i < goodOffers.length; i++) {
          const o = goodOffers[i]!
          if (available(o) > 0 && o.building !== request.building.id
            && !(request.storage && o.role === 'storage') && !state.cooldowns.has(`deliver:${o.id}:${request.building.id}`)) options.push(o)
        }
        if (!options.length) break
        if (options.length > 1) options.sort((a, b) => distance(pointAt(ctx, a.tile), door) - distance(pointAt(ctx, b.tile), door) || a.id - b.id)
        const slotOrTile = target(ctx, request, byBuilding)
        if (slotOrTile === null) break
        const to = typeof slotOrTile === 'number' ? slotOrTile : slotOrTile.tile
        let best: Stack | undefined, carrier: Settler | undefined, carrierIndex = -1
        for (let oi = 0; oi < options.length; oi++) {
          const offer = options[oi]!
          if (!reachable(offer.tile, to)) continue
          const from = pointAt(ctx, offer.tile)
          // Fast path: check the closest carrier first before sorting the whole pool.
          let minIdx = 0, minDist = distance(carriers[0]!, from), minId = carriers[0]!.id
          for (let ci = 1; ci < carriers.length; ci++) {
            const c = carriers[ci]!, d = distance(c, from)
            if (d < minDist || (d === minDist && c.id < minId)) { minDist = d; minId = c.id; minIdx = ci }
          }
          const closest = carriers[minIdx]!
          if (reachable(closest.next >= 0 ? closest.next : tileOf(ctx, closest), offer.tile)) {
            best = offer; carrier = closest; carrierIndex = minIdx; break
          }
          const nearest = carriers.slice().sort((a, b) => distance(a, from) - distance(b, from) || a.id - b.id)
            .find(s => s !== closest && reachable(s.next >= 0 ? s.next : tileOf(ctx, s), offer.tile))
          if (nearest) { best = offer; carrier = nearest; carrierIndex = carriers.indexOf(nearest); break }
        }
        if (!best || !carrier) break
        carriers.splice(carrierIndex, 1)
        let destination: Stack
        if (typeof slotOrTile !== 'number') destination = slotOrTile
        else {
          destination = createStack(ctx, {
            owner: player.id, tile: to, building: request.building.id, role: 'storage', good: request.good,
            amount: 0, capacity: ruleOf(ctx, request.building).storage!.capacity,
          })
          let bList = byBuilding.get(request.building.id)
          if (!bList) { bList = []; byBuilding.set(request.building.id, bList) }
          bList.push(destination)
        }
        const job: Job = { id: nextId(ctx), kind: 'deliver', owner: player.id, good: request.good, source: best.id, target: destination.id, carrier: carrier.id, picked: false }
        state.jobs.set(job.id, job)
        best.reservedOut++; destination.reservedIn++
        if (destination.role === 'input') { const counts = (player.delivered ??= {})[request.good] ??= {}; counts[request.building.type] = (counts[request.building.type] ?? 0) + 1 }
        start(ctx, carrier, 'deliver', job.id, [{ op: 'go', tile: best.tile }, { op: 'do', effect: 'pickup', args: { job: job.id } }, { op: 'go', tile: destination.tile }, { op: 'do', effect: 'drop', args: { job: job.id } }])
        need--; budget--
      }
      if (budget <= 0 || !carriers.length) break
    }
  }
}

export function cancelJobsFor(ctx: Context, building: Building, reason: string): void {
  const list = ctx.index.buildingStacks.get(building.id)
  const ids = new Set<number>()
  if (list) for (let i = 0; i < list.length; i++) ids.add(list[i]!.id)
  for (const job of [...ctx.state.jobs.values()]) if (ids.has(job.source) || (job.kind === 'deliver' && ids.has(job.target)) || (job.kind === 'equip' && job.building === building.id)) cancelJob(ctx, job, reason)
}

export function moveStackGoodsToGround(ctx: Context, building: Building, role: Stack['role'] | null): void {
  const list = ctx.index.buildingStacks.get(building.id)
  if (!list) return
  for (const s of [...list]) {
    if (role && s.role !== role) continue
    const left = dropToGround(ctx, s.owner, s.tile, s.good, s.amount)
    if (left > 0) { record(ctx, s.owner, 'destroyed', s.good, left); emit(ctx, { player: s.owner, type: 'goods-lost', text: `${left} ${s.good} were lost: no free ground nearby`, tile: s.tile }) }
    deleteStack(ctx, s)
  }
}

export const isIdleCarrier = (s: Settler): boolean => s.profession === 'carrier' && !s.program && !s.inside && !s.aboard && !s.cargo
