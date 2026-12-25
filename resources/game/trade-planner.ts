import type { Point, Session } from './engine'
import { pointAt } from './engine/context'
import { hostile } from './engine/diplomacy'
import { availableToLoad } from './engine/logistics'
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

type RouteCommand = { type: 'sea-route' | 'trade-route', fields: Record<string, unknown> }
export type TradeNetwork = ReturnType<typeof tradeNetwork>

/** Project only visible destinations. Foreign route orders, cargo and stocks stay private. */
export function tradeNetwork(s: Session, me: number, view = s.view(me), locale: SupportedLocale = 'en') {
  const { context, state, rules } = s
  const label = (key: string) => t('trade.' + key, locale)
  const terminals = view.buildings.flatMap(b => {
    if (b.phase !== 'active' || (b.type !== 'marketplace' && b.type !== 'harbor')) return []
    const player = state.players[b.owner - 1]
    const own = b.owner === me
    if (!own && (player?.controller !== 'human' || hostile(state, me, b.owner))) return []
    const sea = b.type === 'harbor'
    const name = sea ? label('dock') : label('market')
    const recipient = rules.tradePartners ? { id: b.owner, name: player!.name } : undefined
    return [{ id: b.id, own, sea, recipient, x: b.x, y: b.y, label: `${own ? '' : player!.name + ' · '}${name} #${b.id} ${pointLabel(b)}` }]
  })
  const donkeys = (state.donkeys ?? []).filter(d => d.owner === me)
  const ships = (state.ships ?? []).filter(sh => sh.kind === 'cargo' && sh.owner === me)
  const capacity = rules.buildings.find(b => b.shipyard)?.shipyard?.cargoCapacity ?? 8
  const origins = terminals.filter(b => b.own)
  const destinations = new Map(terminals.map(b => [b.id, b.label]))
  const routes = origins.flatMap(origin => {
    const route = state.buildings.get(origin.id)?.tradeRoute
    if (!route) return []
    const herd = donkeys.filter(d => d.marketplace === origin.id)
    const carried = herd.flatMap(d => d.cargo ? [nameOf(d.cargo, locale)] : [])
    const more = route.orders.some(o => o.remaining !== 0)
    const status = !more && !carried.length ? label('complete') : route.paused ? label('paused')
      : !donkeys.length ? label('noDonkey') : !herd.length ? label('busy')
        : herd.some(d => d.leg === 'to-dest') ? label('out') : herd.some(d => d.leg === 'to-home') ? label('return') : label('collect')
    return [{
      origin: origin.id, ship: 0, x: origin.x, y: origin.y, complete: !more && !carried.length, paused: !!route.paused, status, source: origin.label, recalling: false,
      destination: route.targetBuilding ? destinations.get(route.targetBuilding) ?? label('absent') : pointLabel(pointAt(context, route.target)),
      via: (route.waypoints ?? []).map(tile => pointLabel(pointAt(context, tile))).join(' → '),
      remaining: orderLabel(route.orders, locale), cargo: carried.join(', '), units: herd.length,
    }]
  })
  for (const ship of ships) {
    const route = ship.route
    if (!route) continue
    const recalling = !route.orders.length
    const leg = { 'load': label('loading'), 'to-dest': label('sailing'), 'unload': label('unloading'), 'to-origin': label('return') }
    routes.push({
      origin: route.fromHarbor, ship: ship.id, x: ship.x, y: ship.y, complete: false, paused: false, status: leg[route.leg], recalling,
      source: destinations.get(route.fromHarbor) ?? label('lost'),
      destination: recalling ? '' : route.toTile !== undefined ? pointLabel(pointAt(context, route.toTile)) : destinations.get(route.toHarbor) ?? label('unseen'),
      via: '', remaining: orderLabel(route.orders, locale), cargo: ship.cargo.map(item => nameOf(item.good, locale)).join(', '), units: ship.cargo.length,
    })
  }
  return {
    plans: !rules.pioneerSites ? [] : [...state.settlers.values()].flatMap(p => {
      if (p.owner !== me || !p.plot) return []
      const { building, x, y } = p.plot
      return [{
        building, name: context.building.get(building)!.name, x, y,
        fresh: cargoForSite(s, building, true), existing: cargoForSite(s, building, false),
      }]
    }),
    origins, terminals, routes, capacity, donkeys: donkeys.length, shore: rules.seaLanding === 'own-shore',
    goods: [...rules.goods], width: state.map.width, height: state.map.height,
    vessels: ships.map(sh => ({ id: sh.id, free: !sh.route && !sh.cargo.length, stranded: !sh.route && sh.cargo.length > 0, x: sh.x, y: sh.y, cargo: sh.cargo.length })),
    returning: donkeys.filter(d => d.cargo && !state.buildings.get(d.marketplace)?.tradeRoute).map(d => d.marketplace),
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
