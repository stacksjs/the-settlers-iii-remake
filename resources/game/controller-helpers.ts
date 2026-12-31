import type { Point, Session } from '@stacksjs/ts-game-engine/simulation'
import { groundStackAt } from '@stacksjs/ts-game-engine/simulation/logistics'
import { t, type SupportedLocale } from './i18n'

/** How many of each good one shore landing order asks for: one load of the landing dock. */
export const SHORE_LANDING_AMOUNT = 8

/**
 * The order that sends a marketplace's donkeys to a tile. The engine reads the destination as `x` and `y` on
 * the order itself, so a nested target is refused as a missing tile.
 */
export function tradeRouteOrder(building: number, target: Point, orders: { good: string, amount: number }[], waypoints?: Point[]): Record<string, unknown> {
  return { building, x: target.x, y: target.y, orders, ...(waypoints ? { waypoints: waypoints.map(point => ({ x: point.x, y: point.y })) } : {}) }
}

/**
 * The order that lands goods from a landing dock on the player's own shore: it picks the player's cargo ship
 * with no route that is nearest the dock. `goods` names the goods in loading order, joined by `+`.
 */
export function shoreLandingOrder(session: Session, player: number, harbor: number, goods: string, at: Point): { ship: number, fields: Record<string, unknown> } | { error: string } {
  const dock = session.state.buildings.get(harbor)
  if (!dock || dock.owner !== player) return { error: 'Select one of your landing docks first.' }
  const ship = (session.state.ships ?? []).filter(s => s.owner === player && s.kind === 'cargo' && !s.route)
    .sort((a, b) => Math.hypot(a.x - dock.x, a.y - dock.y) - Math.hypot(b.x - dock.x, b.y - dock.y) || a.id - b.id)[0]
  if (!ship) return { error: 'No cargo ship is free. Build one at a shipyard, or wait for one to finish its route.' }
  const orders = goods.split('+').filter(good => session.rules.goods.includes(good)).map(good => ({ good, amount: SHORE_LANDING_AMOUNT }))
  if (!orders.length) return { error: 'Choose goods to land.' }
  return { ship: ship.id, fields: { ship: ship.id, fromHarbor: dock.id, x: at.x, y: at.y, orders } }
}

export function unclaimedAt(session: Session, player: number, point: Point, locale: SupportedLocale): string {
  const { map, players, ledger } = session.state
  if (!ledger[0] || point.x < 0 || point.x >= map.width || point.y < 0 || point.y >= map.height) return ''
  const tile = point.y * map.width + point.x
  if (!players[player - 1]?.visible[tile] || map.owner[tile]) return ''
  const pile = groundStackAt(session.context, tile)
  if (!pile || pile.owner) return ''
  return t('map.unclaimed', locale, { good: t('good.' + pile.good, locale), amount: pile.amount })
}

export function inspectBuildingAt(session: Session, player: number, point: Point): number | null {
  const { width, height } = session.state.map
  if (!Number.isInteger(point.x) || !Number.isInteger(point.y) || point.x < 0 || point.y < 0 || point.x >= width || point.y >= height) return null
  const directId = session.context.index.buildingAt[point.y * width + point.x]
  if (directId) {
    const direct = session.state.buildings.get(directId)
    if (direct && direct.owner === player) return direct.id
  }
  for (const b of session.state.buildings.values()) {
    if (b.owner !== player) continue
    if (Math.abs(point.x - b.x) > 10 || Math.abs(point.y - b.y) > 10) continue
    const rule = session.context.building.get(b.type)!
    if (b.x + rule.door[0] === point.x && b.y + rule.door[1] === point.y) return b.id
    for (const [x, y] of rule.footprint) if (b.x + x === point.x && b.y + y === point.y) return b.id
    for (const [x, y] of rule.protected) if (b.x + x === point.x && b.y + y === point.y) return b.id
  }
  return null
}
