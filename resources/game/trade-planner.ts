import type { Point, RulesProfile, Session } from '@stacksjs/ts-game-engine/simulation'
import { pointAt } from '@stacksjs/ts-game-engine/simulation/context'
import { hostile } from '@stacksjs/ts-game-engine/simulation/diplomacy'
import { availableToLoad } from '@stacksjs/ts-game-engine/simulation/logistics'
import { t, type SupportedLocale } from './i18n'
import { goodName } from './good-icons'

export interface Shipment {
  origin: number
  ship: number
  destination: number | Point | null
  recipient?: { id: number, name: string }
  waypoints: Point[]
  orders: { good: string, amount: number }[]
}

export function newShipment(origin = 0, ship = 0): Shipment {
  return { origin, ship, destination: null, waypoints: [], orders: [] }
}

/** Draft the building's full cost and a tool for its worker. A pioneer crew
 * starting on an empty shore may also need a builder and a digger. */
export function cargoForSite(s: Session, building: string, newCrew: boolean): Shipment['orders'] {
  const rule = s.context.building.get(building)
  if (!s.rules.pioneerSites || !rule || building === 'castle') return []
  const counts = new Map<string, number>()
  const workers = newCrew ? ['builder', 'digger', rule.worker] : [rule.worker]
  for (const worker of workers) {
    const tool = worker && s.context.profession.get(worker)?.tool
    if (tool) counts.set(tool, (counts.get(tool) ?? 0) + 1)
  }
  for (const [good, amount] of Object.entries(rule.cost))
    counts.set(good, (counts.get(good) ?? 0) + amount)
  return [...counts].map(([good, amount]) => ({ good, amount }))
}

/** A map marker on unexplored ground can only request a drop for its sender. */
export function markedRecipient(s: Session, me: number, point: Point): Shipment['recipient'] {
  if (!s.rules.tradePartners) return
  const tile = point.y * s.state.map.width + point.x
  const id = (s.state.players[me - 1]!.explored[tile] && s.state.map.owner[tile]) || me
  return { id, name: s.state.players[id - 1]!.name }
}

export function pointLabel(point: Point): string {
  return `(${point.x}, ${point.y})`
}

function nameOf(good: string, locale: SupportedLocale): string {
  const key = 'good.' + good
  const name = t(key, locale)
  return name === key ? goodName(good) : name
}

function orderLabel(orders: { good: string, remaining: number }[], locale: SupportedLocale): string {
  return orders.map(o => `${nameOf(o.good, locale)} × ${o.remaining === -1 ? '∞' : o.remaining}`).join(', ')
}

const cargoCapacities = new WeakMap<RulesProfile, number>()
function cargoCapacityFor(rules: RulesProfile): number {
  let cached = cargoCapacities.get(rules)
  if (cached === undefined) {
    cached = 8
    for (let i = 0; i < rules.buildings.length; i++) {
      const sy = rules.buildings[i]!.shipyard
      if (sy) { cached = sy.cargoCapacity ?? 8; break }
    }
    cargoCapacities.set(rules, cached)
  }
  return cached
}

type RouteCommand = { type: 'sea-route' | 'trade-route', fields: Record<string, unknown> }
export type TradeNetwork = ReturnType<typeof tradeNetwork>

/** Project only visible destinations. Foreign route orders, cargo and stocks stay private. */
export function tradeNetwork(s: Session, me: number, view?: ReturnType<Session['view']>, locale: SupportedLocale = 'en') {
  const { context, state, rules } = s
  const capacity = cargoCapacityFor(rules)
  type Terminal = { id: number, own: boolean, sea: boolean, recipient: { id: number, name: string } | undefined, x: number, y: number, label: string }
  type TradeRouteRow = {
    origin: number, ship: number, x: number, y: number, complete: boolean, paused: boolean, status: string
    source: string, recalling: boolean, destination: string, via: string, remaining: string, cargo: string, units: number
  }
  type VesselRow = { id: number, free: boolean, stranded: boolean, x: number, y: number, cargo: number }
  type PlanRow = { building: string, name: string, x: number, y: number, fresh: Shipment['orders'], existing: Shipment['orders'] }

  // Fast O(1) early-exit when no active terminals, donkeys, ships, or pioneer sites exist,
  // avoiding a full s.view(me) projection when the caller did not pass one.
  if (!view) {
    let anyTerminal = false
    for (const b of state.buildings.values()) {
      if (b.phase === 'active' && (b.type === 'marketplace' || b.type === 'harbor')) { anyTerminal = true; break }
    }
    const anyDonkey = !!(state.donkeys && state.donkeys.length > 0)
    const anyShip = !!(state.ships && state.ships.length > 0)
    let anyPlot = false
    if (!anyTerminal && !anyDonkey && !anyShip && rules.pioneerSites) {
      for (const p of state.settlers.values()) {
        if (p.owner === me && p.plot) { anyPlot = true; break }
      }
    }
    if (!anyTerminal && !anyDonkey && !anyShip && !anyPlot) {
      return {
        plans: [] as PlanRow[],
        origins: [] as Terminal[],
        terminals: [] as Terminal[],
        routes: [] as TradeRouteRow[],
        capacity,
        donkeys: 0,
        shore: rules.seaLanding === 'own-shore',
        goods: [...rules.goods],
        width: state.map.width,
        height: state.map.height,
        vessels: [] as VesselRow[],
        returning: [] as number[],
      }
    }
    view = s.view(me)
  }

  const label = (key: string) => t('trade.' + key, locale)
  const terminals: Terminal[] = []
  const origins: Terminal[] = []
  let destinations: Map<number, string> | null = null
  for (let i = 0; i < view.buildings.length; i++) {
    const b = view.buildings[i]!
    if (b.phase !== 'active' || (b.type !== 'marketplace' && b.type !== 'harbor')) continue
    const player = state.players[b.owner - 1]
    const own = b.owner === me
    if (!own && (player?.controller !== 'human' || hostile(state, me, b.owner))) continue
    const sea = b.type === 'harbor'
    const name = sea ? label('dock') : label('market')
    const recipient = rules.tradePartners ? { id: b.owner, name: player!.name } : undefined
    const entry: Terminal = { id: b.id, own, sea, recipient, x: b.x, y: b.y, label: `${own ? '' : player!.name + ' · '}${name} #${b.id} ${pointLabel(b)}` }
    terminals.push(entry)
    destinations ??= new Map()
    destinations.set(b.id, entry.label)
    if (own) origins.push(entry)
  }
  let donkeysCount = 0
  const returning: number[] = []
  let donkeysByMarket: Map<number, NonNullable<typeof state.donkeys>> | null = null
  if (state.donkeys?.length) {
    for (let i = 0; i < state.donkeys.length; i++) {
      const d = state.donkeys[i]!
      if (d.owner !== me) continue
      donkeysCount++
      donkeysByMarket ??= new Map()
      let herd = donkeysByMarket.get(d.marketplace)
      if (!herd) { herd = []; donkeysByMarket.set(d.marketplace, herd) }
      herd.push(d)
      if (d.cargo && !state.buildings.get(d.marketplace)?.tradeRoute) returning.push(d.marketplace)
    }
  }
  const routes: TradeRouteRow[] = []
  for (let i = 0; i < origins.length; i++) {
    const origin = origins[i]!
    const route = state.buildings.get(origin.id)?.tradeRoute
    if (!route) continue
    const herd = donkeysByMarket?.get(origin.id)
    const herdLen = herd?.length ?? 0
    const carried: string[] = []
    let hasOut = false, hasReturn = false
    if (herd) {
      for (let j = 0; j < herdLen; j++) {
        const d = herd[j]!
        if (d.cargo) carried.push(nameOf(d.cargo, locale))
        if (d.leg === 'to-dest') hasOut = true
        else if (d.leg === 'to-home') hasReturn = true
      }
    }
    const more = route.orders.some(o => o.remaining !== 0)
    const status = !more && !carried.length ? label('complete') : route.paused ? label('paused')
      : !donkeysCount ? label('noDonkey') : !herdLen ? label('busy')
        : hasOut ? label('out') : hasReturn ? label('return') : label('collect')
    routes.push({
      origin: origin.id, ship: 0, x: origin.x, y: origin.y, complete: !more && !carried.length, paused: !!route.paused, status, source: origin.label, recalling: false,
      destination: route.targetBuilding ? destinations?.get(route.targetBuilding) ?? label('absent') : pointLabel(pointAt(context, route.target)),
      via: (route.waypoints ?? []).map(tile => pointLabel(pointAt(context, tile))).join(' → '),
      remaining: orderLabel(route.orders, locale), cargo: carried.join(', '), units: herdLen,
    })
  }
  const vessels: VesselRow[] = []
  if (state.ships?.length) {
    const leg = { 'load': label('loading'), 'to-dest': label('sailing'), 'unload': label('unloading'), 'to-origin': label('return') }
    for (let i = 0; i < state.ships.length; i++) {
      const ship = state.ships[i]!
      if (ship.kind !== 'cargo' || ship.owner !== me) continue
      vessels.push({ id: ship.id, free: !ship.route && !ship.cargo.length, stranded: !ship.route && ship.cargo.length > 0, x: ship.x, y: ship.y, cargo: ship.cargo.length })
      const route = ship.route
      if (!route) continue
      const recalling = !route.orders.length
      routes.push({
        origin: route.fromHarbor, ship: ship.id, x: ship.x, y: ship.y, complete: false, paused: false, status: leg[route.leg], recalling,
        source: destinations?.get(route.fromHarbor) ?? label('lost'),
        destination: recalling ? '' : route.toTile !== undefined ? pointLabel(pointAt(context, route.toTile)) : destinations?.get(route.toHarbor) ?? label('unseen'),
        via: '', remaining: orderLabel(route.orders, locale), cargo: ship.cargo.map(item => nameOf(item.good, locale)).join(', '), units: ship.cargo.length,
      })
    }
  }
  const plans: PlanRow[] = []
  if (rules.pioneerSites) {
    for (const p of state.settlers.values()) {
      if (p.owner !== me || !p.plot) continue
      const { building, x, y } = p.plot
      plans.push({
        building, name: context.building.get(building)!.name, x, y,
        fresh: cargoForSite(s, building, true), existing: cargoForSite(s, building, false),
      })
    }
  }
  return {
    plans,
    origins, terminals, routes, capacity, donkeys: donkeysCount, shore: rules.seaLanding === 'own-shore',
    goods: [...rules.goods], width: state.map.width, height: state.map.height,
    vessels,
    returning,
  }
}

/** Unreserved stock within loading reach. Docks can also call for carriers from farther away. */
export function loadingStock(s: Session, me: number, id: number) {
  const b = s.state.buildings.get(id)
  const counts: Record<string, number> = {}
  if (!b || b.owner !== me || (b.type !== 'harbor' && b.type !== 'marketplace')) return counts
  for (const pile of s.state.stacks.values()) {
    const quantity = availableToLoad(s.context, b, pile)
    if (quantity > 0) counts[pile.good] = (counts[pile.good] ?? 0) + quantity
  }
  return counts
}

/** Drafts never reserve goods. Revalidate against the current network when the player confirms. */
export function shipmentOrder(net: TradeNetwork, plan: Shipment): RouteCommand | { error: string } {
  const source = net.origins.find(b => b.id === plan.origin)
  if (!source) return { error: 'Choose an active marketplace or landing dock.' }
  const { destination, ship } = plan
  const expected = plan.recipient ? { expectedRecipient: plan.recipient.id } : {}
  if (destination === null) return { error: 'Choose a destination.' }
  const valid = (p: Point) => Number.isInteger(p.x) && Number.isInteger(p.y) && p.x >= 0 && p.y >= 0 && p.x < net.width && p.y < net.height
  if (typeof destination === 'number') {
    if (destination === source.id || !net.terminals.some(b => b.id === destination && b.sea === source.sea)) return { error: 'Choose another visible, friendly destination.' }
  }
  else if (!valid(destination) || (source.sea && !net.shore)) return { error: 'Choose a valid destination on the map.' }
  if (plan.waypoints.length > 8 || !plan.waypoints.every(valid) || (source.sea && plan.waypoints.length)) return { error: 'Only land routes can use up to eight waypoints.' }
  if (!plan.orders.length || plan.orders.length > 32) return { error: 'Add between 1 and 32 goods.' }
  const orders = plan.orders.map(({ good, amount }) => ({ good, amount }))
  if (new Set(orders.map(o => o.good)).size !== orders.length || orders.some(o => !net.goods.includes(o.good) || !Number.isInteger(o.amount) || (o.amount !== -1 && (o.amount < 1 || o.amount > 10000)))) return { error: 'Use each good once. Choose 1 to 10,000 units or repeat.' }
  if (source.sea) {
    if (!net.vessels.some(v => v.id === ship && v.free)) return { error: 'Choose a free cargo ship.' }
    const target = typeof destination === 'number' ? { toHarbor: destination } : { x: destination.x, y: destination.y }
    return { type: 'sea-route', fields: { ship, fromHarbor: source.id, ...target, ...expected, orders, requireFree: true } }
  }
  if (net.routes.some(r => r.origin === source.id && !r.complete) || net.returning.includes(source.id)) return { error: 'End this market’s previous route and wait for its cargo to return.' }
  const target = typeof destination === 'number' ? { targetBuilding: destination } : { x: destination.x, y: destination.y }
  return { type: 'trade-route', fields: { building: source.id, ...target, ...expected, orders, waypoints: plan.waypoints.map(p => ({ ...p })), requireFree: true } }
}
