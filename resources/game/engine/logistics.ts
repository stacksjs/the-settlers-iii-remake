import type { Context } from './context'
import type { BuildingRule } from './rules'
import type { Building, Job, Settler, Stack } from './state'
import { available, createStack, deleteStack, doorOf, emit, nextId, offsetTile, pointAt, prune, record, room, ruleOf, tileOf } from './context'
import { constructionGoodCost } from './hardcore'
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
export function slot(ctx: Context, b: Building, role: Stack['role'], good: string, capacity: number, knownStacks?: Stack[]): Stack {
  const list = knownStacks ?? ctx.index.buildingStacks.get(b.id)
  if (list) {
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!
      if (s.role === role && s.good === good) { s.capacity = Math.max(capacity, s.amount + s.reservedIn); return s }
    }
  }
  return createStack(ctx, { owner: b.owner, tile: slotTile(ctx, b, role, good), building: b.id, role, good, amount: 0, capacity })
}

const pileOffsetCache = new WeakMap<BuildingRule, Record<string, Record<string, readonly [number, number]>>>()

export function slotTile(ctx: Context, b: Building, role: Stack['role'], good: string): number {
  const rule = ruleOf(ctx, b)
  let byRole = pileOffsetCache.get(rule)
  if (!byRole) {
    byRole = Object.create(null) as Record<string, Record<string, readonly [number, number]>>
    for (let i = 0; i < rule.piles.length; i++) {
      const p = rule.piles[i]!
      const pGood = p.good
      if (pGood === null) continue
      let byGood = byRole[p.role]
      if (!byGood) { byGood = Object.create(null) as Record<string, readonly [number, number]>; byRole[p.role] = byGood }
      if (!(pGood in byGood)) byGood[pGood] = p.at
    }
    pileOffsetCache.set(rule, byRole)
  }
  const at = byRole[role]?.[good]
  return at ? offsetTile(ctx, b, at) : doorOf(ctx, b)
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
const DROP_LIMIT = 2000

let dropStamp = 0
let dropSeen = new Uint32Array(0)
const dropQueue = new Int32Array(DROP_LIMIT)
let dropBusy = false

function hexDistXY(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay
  return (dx >= 0) === (dy >= 0)
    ? ((dx < 0 ? -dx : dx) > (dy < 0 ? -dy : dy) ? (dx < 0 ? -dx : dx) : (dy < 0 ? -dy : dy))
    : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
}

/** Puts goods on the ground near a tile without creating or destroying any. Returns the amount that could not be placed. */
export function dropToGround(ctx: Context, owner: number, tile: number, good: string, amount: number): number {
  if (amount <= 0) return amount
  const map = ctx.state.map, { width, height, owner: ownerLayer, terrain: terrainLayer, object: objectLayer } = map
  const size = width * height
  const capacity = ctx.rules.logistics.groundPileCapacity, sameOwner = ctx.rules.groundPileMerging === 'same-owner'
  const buildingAt = ctx.index.buildingAt, doorAt = ctx.index.doorAt, terrains = ctx.terrain, objects = ctx.objects
  const reuse = !dropBusy
  let seen: Uint32Array, queue: Int32Array, stamp: number
  if (reuse) {
    dropBusy = true
    if (dropSeen.length < size) { dropSeen = new Uint32Array(size); dropStamp = 0 }
    if (++dropStamp === 0xFFFFFFFF) { dropSeen.fill(0); dropStamp = 1 }
    seen = dropSeen; queue = dropQueue; stamp = dropStamp
  }
  else {
    seen = new Uint32Array(size); queue = new Int32Array(DROP_LIMIT); stamp = 1
  }
  try {
    seen[tile] = stamp
    queue[0] = tile
    let tail = 1
    for (let i = 0; i < tail && amount > 0 && i < DROP_LIMIT; i++) {
      const at = queue[i]!, existing = groundStackAt(ctx, at)
      if (existing && (!sameOwner || existing.owner === owner) && existing.good === good && existing.capacity - existing.amount - existing.reservedIn > 0) {
        const n = Math.min(amount, existing.capacity - existing.amount - existing.reservedIn); existing.amount += n; amount -= n
      }
      else if (!existing && (owner || ownerLayer[at] === 0) && buildingAt[at] === 0 && terrains[terrainLayer[at]!]!.walkable && !(objects[objectLayer[at]! - 1]?.blocks) && doorAt[at] === 0) {
        const n = Math.min(amount, capacity); createStack(ctx, { owner, tile: at, building: 0, role: 'ground', good, amount: n, capacity }); amount -= n
      }
      if (amount <= 0) break
      if (tail >= DROP_LIMIT) continue
      const cx = at % width, cy = (at - cx) / width
      for (let d = 0; d < 6; d++) {
        const nx = cx + DROP_DX[d]!, ny = cy + DROP_DY[d]!
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
        const next = ny * width + nx
        if (seen[next] !== stamp) {
          seen[next] = stamp
          queue[tail++] = next
          if (tail >= DROP_LIMIT) break
        }
      }
    }
    return amount
  }
  finally {
    if (reuse) dropBusy = false
  }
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

const priorityRankCache = new WeakMap<readonly string[], Record<string, number>>()
function priorityRanksOf(priority: readonly string[]): Record<string, number> {
  let rec = priorityRankCache.get(priority)
  if (!rec) {
    rec = Object.create(null) as Record<string, number>
    for (let i = 0; i < priority.length; i++) rec[priority[i]!] = i
    priorityRankCache.set(priority, rec)
  }
  return rec
}

const sortedBuildingsCache = new WeakMap<Context, { nav: number, count: number, byOwner: Map<number, Building[]> }>()
export function invalidateSortedBuildings(ctx: Context): void {
  sortedBuildingsCache.delete(ctx)
}
function ownedBuildingsSorted(ctx: Context, owner: number): Building[] {
  const nav = ctx.state.navigation, count = ctx.state.buildings.size
  let entry = sortedBuildingsCache.get(ctx)
  if (!entry || entry.nav !== nav || entry.count !== count) {
    const byOwner = new Map<number, Building[]>()
    for (const b of ctx.state.buildings.values()) {
      let list = byOwner.get(b.owner)
      if (!list) { list = []; byOwner.set(b.owner, list) }
      list.push(b)
    }
    for (const list of byOwner.values()) {
      if (list.length > 1) list.sort((a, b) => a.order - b.order || a.id - b.id)
    }
    entry = { nav, count, byOwner }
    sortedBuildingsCache.set(ctx, entry)
  }
  return entry.byOwner.get(owner) ?? []
}

const inputsByGoodScratch = new Map<string, Request[]>()
const orderedGoodsScratch: Request[][] = []
const plannedScratch = new Map<string, number>()
const harborWantedScratch = new Map<string, number>()

function requests(ctx: Context, owner: number): Request[] {
  const list: Request[] = [], player = ctx.state.players[owner - 1]!
  const byBuilding = ctx.index.buildingStacks
  const buildingRecord = ctx.buildingRecord
  const mapWidth = ctx.state.map.width
  const rankRec = priorityRanksOf(player.settings.transportPriority)
  const buildings = ownedBuildingsSorted(ctx, owner)
  // Distribution of goods (manual: Goods menu): among consumers of one good, the building type furthest below its share comes first.
  const distSettings = player.settings.distribution, delivered = player.delivered
  const share = (good: string, type: string, planned: number): number => {
    const weight = distSettings?.[good]?.[type] ?? 1
    return weight ? ((delivered?.[good]?.[type] ?? 0) + planned) / weight : Infinity
  }
  const mineOps = ctx.rules.mineOperations
  const siegeQueued = ctx.rules.siegeSupply === 'queued'
  const dockRouteOrders = ctx.rules.dockSupply === 'route-orders'
  const storageOrders = ctx.rules.storageOrders
  const priestOffering = ctx.rules.priestOrders ? ctx.rules.religion?.offerings?.[player.civilization] : undefined
  const storedGoods = player.settings.stored
  inputsByGoodScratch.clear()
  const inputsByGood = inputsByGoodScratch
  let hasActiveHarbor = false
  // Pass 1: construction sites first so slot() nextId() ordering stays bit-identical.
  for (let bi = 0; bi < buildings.length; bi++) {
    const b = buildings[bi]!
    if (b.phase === 'active' || b.suspended) continue
    const rule = buildingRecord[b.type]!
    const door = (b.y + rule.door[1]) * mapWidth + b.x + rule.door[0]
    let bStacks = byBuilding.get(b.id)
    const cost = rule.cost
    for (const good in cost) {
      const capacity = constructionGoodCost(ctx, owner, cost[good]!) - (b.used[good] ?? 0)
      if (capacity <= 0) continue
      const stack = slot(ctx, b, 'construction', good, capacity, bStacks)
      if (!bStacks) bStacks = byBuilding.get(b.id)
      const need = room(stack)
      if (need > 0) list.push({ building: b, good, need, rank: rankRec[good] ?? 1000, tile: door, storage: false })
    }
  }
  // Pass 2: active inputs + storage fused (storage never creates stacks via slot()).
  for (let bi = 0; bi < buildings.length; bi++) {
    const b = buildings[bi]!
    if (b.phase !== 'active') continue
    const rule = buildingRecord[b.type]!
    const door = (b.y + rule.door[1]) * mapWidth + b.x + rule.door[0]
    let bStacks = byBuilding.get(b.id)
    if (dockRouteOrders && rule.harbor) hasActiveHarbor = true
    if (rule.storage && !(storageOrders && b.suspended)) {
      const accepted = b.specializedGood ? [b.specializedGood] : storedGoods
      if (accepted.length) {
        let storageCount = 0
        storageByGoodScratch.clear()
        if (bStacks) {
          for (let i = 0; i < bStacks.length; i++) {
            const s = bStacks[i]!
            if (s.role !== 'storage') continue
            storageCount++
            if (room(s) > 0 && !storageByGoodScratch.has(s.good)) storageByGoodScratch.set(s.good, s)
          }
        }
        for (let gi = 0; gi < accepted.length; gi++) {
          const good = accepted[gi]!
          const pile = storageByGoodScratch.get(good)
          if (pile) list.push({ building: b, good, need: room(pile), rank: 4000 + (rankRec[good] ?? 1000), tile: door, storage: true })
          else if (storageCount < rule.storage.piles) list.push({ building: b, good, need: rule.storage.capacity, rank: 4000 + (rankRec[good] ?? 1000), tile: door, storage: true })
        }
      }
    }
    if (mineOps && rule.workflow.kind === 'extract' && rule.workflow.food && (b.suspended || b.shortage === 'exhausted')) continue
    // Delivered surplus from cancelled orders stays physical. Retry the drop
    // on later assignment passes if there is no space near the hall.
    const siege = siegeQueued ? rule.siege : undefined
    const waiting = Math.max(0, (b.siegeQueue ?? 0) - Number(b.cycle > 0))
    if (siege) {
      if (bStacks?.length) {
        let toDrop: Stack[] | null = null
        for (let i = 0; i < bStacks.length; i++) {
          const stack = bStacks[i]!
          if (stack.role === 'input' && !stack.reservedOut && stack.amount > (siege.buildInputs[stack.good] ?? 0) * waiting) {
            if (!toDrop) toDrop = [stack]
            else toDrop.push(stack)
          }
        }
        if (toDrop) {
          for (let i = 0; i < toDrop.length; i++) {
            const stack = toDrop[i]!
            const keep = (siege.buildInputs[stack.good] ?? 0) * waiting
            stack.amount = keep + dropToGround(ctx, owner, stack.tile, stack.good, stack.amount - keep)
            prune(ctx, stack)
          }
        }
      }
      if (!waiting) continue
    }
    if (rule.siege && (b.suspended || !(b.siegeQueue ?? 0))) continue
    if (rule.shipyard && (b.suspended || !b.shipQueue?.length)) continue
    const offering = rule.temple === 'small' ? priestOffering : undefined
    const inputs = rule.inputs
    for (const good in inputs) {
      if (offering && good !== offering) continue
      if ((distSettings?.[good]?.[b.type] ?? 1) === 0) continue
      const capacity = inputs[good]!
      const stack = slot(ctx, b, 'input', good, capacity, bStacks)
      if (!bStacks) bStacks = byBuilding.get(b.id)
      const need = siege ? Math.min(room(stack), (siege.buildInputs[good] ?? 0) * waiting - stack.amount - stack.reservedIn) : room(stack)
      if (need > 0) {
        let group = inputsByGood.get(good)
        if (!group) { group = []; inputsByGood.set(good, group) }
        group.push({ building: b, good, need, rank: 2000 + (rankRec[good] ?? 1000), tile: door, storage: false })
      }
    }
  }
  // Each unit of need is placed in turn with the request whose type then has the smallest share, so one pass
  // spreads a good between consumers instead of filling the first in line.
  // Different goods carry distinct transport ranks, so each good's consumers only compete with each other.
  if (inputsByGood.size) {
    const orderedGoods = orderedGoodsScratch
    orderedGoods.length = 0
    for (const grp of inputsByGood.values()) orderedGoods.push(grp)
    if (orderedGoods.length > 1) orderedGoods.sort((a, b) => a[0]!.rank - b[0]!.rank)
    for (let gi = 0; gi < orderedGoods.length; gi++) {
      const group = orderedGoods[gi]!
      if (group.length === 1) {
        const only = group[0]!
        list.push({ building: only.building, good: only.good, need: only.need, rank: only.rank, tile: only.tile, storage: false })
        continue
      }
      const planned = plannedScratch
      planned.clear()
      let lastPushed: Request | null = null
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
        if (lastPushed && lastPushed.building === next.building && lastPushed.good === next.good) {
          lastPushed.need++
        }
        else {
          lastPushed = { building: next.building, good: next.good, need: 1, rank: next.rank, tile: next.tile, storage: false }
          list.push(lastPushed)
        }
        next.need--
        planned.set(next.building.type, (planned.get(next.building.type) ?? 0) + 1)
      }
    }
    inputsByGood.clear()
  }
  if (hasActiveHarbor) {
    for (let bi = 0; bi < buildings.length; bi++) {
      const b = buildings[bi]!
      if (b.phase !== 'active') continue
      const rule = buildingRecord[b.type]!
      if (!rule.harbor) continue
      const wanted = harborWantedScratch
      wanted.clear()
      const ships = ctx.state.ships
      if (ships) {
        for (let si = 0; si < ships.length; si++) {
          const ship = ships[si]!
          if (ship.owner !== owner || ship.route?.fromHarbor !== b.id) continue
          const orders = ship.route.orders
          for (let oi = 0; oi < orders.length; oi++) {
            const order = orders[oi]!
            if (order.remaining !== 0) wanted.set(order.good, Math.min(rule.harbor.capacity, (wanted.get(order.good) ?? 0) + (order.remaining < 0 ? rule.harbor.capacity : order.remaining)))
          }
        }
      }
      const door = (b.y + rule.door[1]) * mapWidth + b.x + rule.door[0]
      let bStacks = byBuilding.get(b.id)
      for (const [good, capacity] of wanted) {
        const stack = slot(ctx, b, 'input', good, capacity, bStacks)
        if (!bStacks) bStacks = byBuilding.get(b.id)
        const need = room(stack)
        if (need > 0) list.push({ building: b, good, need, rank: 3000 + (rankRec[good] ?? 1000), tile: door, storage: false })
      }
      if (bStacks?.length) {
        let toDrop: Stack[] | null = null
        for (let i = 0; i < bStacks.length; i++) {
          const stack = bStacks[i]!
          if (stack.role === 'input' && !wanted.has(stack.good) && stack.amount > 0 && !stack.reservedIn && !stack.reservedOut) {
            if (!toDrop) toDrop = [stack]
            else toDrop.push(stack)
          }
        }
        if (toDrop) {
          for (let i = 0; i < toDrop.length; i++) {
            const stack = toDrop[i]!
            stack.amount = dropToGround(ctx, owner, stack.tile, stack.good, stack.amount)
            prune(ctx, stack)
          }
        }
      }
    }
  }
  // Construction first (manual M-01), then consumers by transport priority and distribution share, then storage.
  // The sort is stable, so consumers keep their distribution order within a good.
  return list.sort((a, b) => a.rank - b.rank || (a.rank >= 2000 && a.rank < 4000 ? 0 : a.building.order - b.building.order || a.building.id - b.building.id))
}

/** A new storage pile stays a candidate tile until a worker can deliver to it. */
function target(ctx: Context, request: Request): Stack | number | null {
  const rule = ruleOf(ctx, request.building)
  if (request.storage) {
    const bStacks = ctx.index.buildingStacks.get(request.building.id)
    let storageCount = 0
    if (bStacks) {
      for (let i = 0; i < bStacks.length; i++) {
        const s = bStacks[i]!
        if (s.role !== 'storage') continue
        if (s.good === request.good && room(s) > 0) return s
        storageCount++
      }
    }
    // Earlier requests in this pass may have reserved the last pile.
    // Count stacks, since castles share a single delivery tile.
    if (ctx.rules.storageOrders && storageCount >= rule.storage!.piles) return null
    for (let i = 0; i < rule.piles.length; i++) {
      const p = rule.piles[i]!
      if (p.role !== 'storage') continue
      const t = offsetTile(ctx, request.building, p.at)
      let used = false
      if (bStacks) {
        for (let j = 0; j < bStacks.length; j++) {
          const s = bStacks[j]!
          if (s.role === 'storage' && s.tile === t) { used = true; break }
        }
      }
      if (!used) return t
    }
    return request.tile
  }
  if (request.building.phase !== 'active') return slot(ctx, request.building, 'construction', request.good, constructionGoodCost(ctx, request.building.owner, rule.cost[request.good]!) - (request.building.used[request.good] ?? 0))
  return slot(ctx, request.building, 'input', request.good, rule.inputs[request.good] ?? rule.harbor?.capacity ?? 1)
}

export function deliveryReach(ctx: Context, owner: number): (from: number, to: number) => boolean {
  return ctx.rules.deliveryRouting ? cachedReach(ctx, owner) : () => true
}

const storageByGoodScratch = new Map<string, Stack>()
const carriersByPlayerPool = new Map<number, Settler[]>()
const offersByPlayerGoodPool = new Map<number, Map<string, Stack[]>>()
const deliveryOptionsScratch: Stack[] = []

/** One bounded matching pass: requests in priority order take the nearest offer and the nearest idle carrier. */
export function assignDeliveries(ctx: Context): void {
  const { state } = ctx, width = state.map.width
  let hasDeliveryCooldown = false
  if (state.cooldowns.size) {
    for (const [key, until] of state.cooldowns) {
      if (until <= state.tick) state.cooldowns.delete(key)
      else if (!hasDeliveryCooldown && key.startsWith('deliver')) hasDeliveryCooldown = true
    }
  }
  let budget = ctx.rules.logistics.assignmentsPerPass
  for (const list of carriersByPlayerPool.values()) list.length = 0
  let anyCarrier = false
  for (const s of state.settlers.values()) {
    if (s.profession === 'carrier' && !s.program && !s.inside && !s.aboard && !s.cargo) {
      let list = carriersByPlayerPool.get(s.owner)
      if (!list) { list = []; carriersByPlayerPool.set(s.owner, list) }
      list.push(s)
      anyCarrier = true
    }
  }
  if (!anyCarrier) return
  for (const byGood of offersByPlayerGoodPool.values()) {
    for (const gList of byGood.values()) gList.length = 0
  }
  for (const s of state.stacks.values()) {
    if ((s.role === 'output' || s.role === 'ground' || s.role === 'storage') && available(s) > 0) {
      let byGood = offersByPlayerGoodPool.get(s.owner)
      if (!byGood) { byGood = new Map(); offersByPlayerGoodPool.set(s.owner, byGood) }
      let gList = byGood.get(s.good)
      if (!gList) { gList = []; byGood.set(s.good, gList) }
      gList.push(s)
    }
  }
  const optionsScratch = deliveryOptionsScratch
  for (let pi = 0; pi < state.players.length; pi++) {
    const player = state.players[pi]!
    if (player.controller === 'observer') continue
    const carriers = carriersByPlayerPool.get(player.id)
    if (!carriers?.length) continue
    const byGood = offersByPlayerGoodPool.get(player.id)
    if (!byGood) continue
    const reachable = deliveryReach(ctx, player.id)
    const reqs = requests(ctx, player.id)
    for (let ri = 0; ri < reqs.length; ri++) {
      const request = reqs[ri]!
      let need = request.need
      if (hasDeliveryCooldown && state.cooldowns.has(`deliver-to:${request.building.id}:${request.good}`)) continue
      const goodOffers = byGood.get(request.good)
      if (!goodOffers?.length) continue
      const doorX = request.tile % width, doorY = (request.tile - doorX) / width
      // Filter and sort candidate supply piles once per request rather than per unit of need.
      optionsScratch.length = 0
      const options = optionsScratch
      for (let i = 0; i < goodOffers.length; i++) {
        const o = goodOffers[i]!
        if (available(o) > 0 && o.building !== request.building.id
          && !(request.storage && o.role === 'storage')
          && (!hasDeliveryCooldown || !state.cooldowns.has(`deliver:${o.id}:${request.building.id}`))) options.push(o)
      }
      if (!options.length) continue
      if (options.length > 1) {
        options.sort((a, b) => {
          const ax = a.tile % width, bx = b.tile % width
          return hexDistXY(ax, (a.tile - ax) / width, doorX, doorY) - hexDistXY(bx, (b.tile - bx) / width, doorX, doorY) || a.id - b.id
        })
      }
      // Non-storage requests always deliver to the same building stack across all units of `need`.
      const fixedSlot = request.storage ? null : target(ctx, request)
      while (need > 0 && budget > 0 && carriers.length) {
        const slotOrTile = request.storage ? target(ctx, request) : fixedSlot
        if (slotOrTile === null) break
        const to = typeof slotOrTile === 'number' ? slotOrTile : slotOrTile.tile
        let best: Stack | undefined, carrier: Settler | undefined, carrierIndex = -1
        for (let oi = 0; oi < options.length; oi++) {
          const offer = options[oi]!
          if (available(offer) <= 0 || !reachable(offer.tile, to)) continue
          const fromX = offer.tile % width, fromY = (offer.tile - fromX) / width
          // Fast path: check the closest carrier first before scanning for the nearest reachable fallback.
          let minIdx = 0
          const c0 = carriers[0]!
          let minDist = hexDistXY(c0.x, c0.y, fromX, fromY), minId = c0.id
          for (let ci = 1; ci < carriers.length; ci++) {
            const c = carriers[ci]!, d = hexDistXY(c.x, c.y, fromX, fromY)
            if (d < minDist || (d === minDist && c.id < minId)) { minDist = d; minId = c.id; minIdx = ci }
          }
          const closest = carriers[minIdx]!
          if (reachable(closest.next >= 0 ? closest.next : closest.y * width + closest.x, offer.tile)) {
            best = offer; carrier = closest; carrierIndex = minIdx; break
          }
          // Single-pass nearest reachable carrier (zero slice/sort allocation).
          let fbIdx = -1, fbDist = Infinity, fbId = Infinity
          for (let ci = 0; ci < carriers.length; ci++) {
            if (ci === minIdx) continue
            const c = carriers[ci]!
            const d = hexDistXY(c.x, c.y, fromX, fromY)
            if (d > fbDist || (d === fbDist && c.id >= fbId)) continue
            if (reachable(c.next >= 0 ? c.next : c.y * width + c.x, offer.tile)) {
              fbDist = d; fbId = c.id; fbIdx = ci
            }
          }
          if (fbIdx >= 0) { best = offer; carrier = carriers[fbIdx]!; carrierIndex = fbIdx; break }
        }
        if (!best || !carrier) break
        const lastCarrier = carriers.pop()!
        if (carrierIndex < carriers.length) carriers[carrierIndex] = lastCarrier
        const destination = typeof slotOrTile !== 'number'
          ? slotOrTile
          : createStack(ctx, {
              owner: player.id, tile: to, building: request.building.id, role: 'storage', good: request.good,
              amount: 0, capacity: ruleOf(ctx, request.building).storage!.capacity,
            })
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
