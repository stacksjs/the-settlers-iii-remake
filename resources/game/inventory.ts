import type { Session, Statistics } from './engine'
import { statistics } from './engine/statistics'

export type StockPlace = keyof Statistics['stock']
export interface StockCursor { good: string, place: StockPlace, id: number }

interface Store {
  id: number, type: string, x: number, y: number, paused: boolean
  limit: number, capacity: number
  piles: { good: string, amount: number, incoming: number }[]
}

export function storageAreas(session: Session | null, me: number): Store[] | null {
  if (!session?.rules.storageOrders) return null
  const areas = new Map<number, Store>()
  for (const b of session.state.buildings.values()) {
    if (b.owner !== me || b.phase !== 'active') continue
    const storage = session.context.building.get(b.type)?.storage
    if (!storage) continue
    areas.set(b.id, {
      id: b.id, type: b.type, x: b.x, y: b.y, paused: b.suspended,
      limit: storage.piles, capacity: storage.capacity, piles: [],
    })
  }
  if (!areas.size) return []
  for (const p of session.state.stacks.values()) {
    if (p.owner === me && p.role === 'storage')
      areas.get(p.building)?.piles.push({ good: p.good, amount: p.amount, incoming: p.reservedIn })
  }
  return [...areas.values()]
}

/** Physical room for one good, before checking routes or carrier availability.
 * Inbound orders occupy space now. A planned pickup frees space only on collection. */
export function storageFor(stores: Store[] | null, good: string) {
  if (!stores || !good) return []
  return stores.map(({ piles, ...area }) => {
    let here = 0, incoming = 0, room = (area.limit - piles.length) * area.capacity
    for (const pile of piles) {
      if (pile.good !== good) continue
      here += pile.amount
      incoming += pile.incoming
      room += area.capacity - pile.amount - pile.incoming
    }
    return { ...area, used: piles.length, here, incoming, room }
  })
}

export function storageWarning(stores: ReturnType<typeof storageFor>) {
  if (stores.some(area => area.room > 0 && !area.paused)) return ''
  return stores.some(area => area.room > 0) ? 'storage.inactive' : 'storage.full'
}

/** Inventory includes cargo. Stock goals count goods on land, while production
 * goals use the player's cumulative output even after those goods are spent. */
export function economy(session: Session | null, me: number) {
  const stats = session ? statistics(session, me) : null
  const stock: Statistics['stock'] = stats?.stock ?? { ground: {}, doorstep: {}, input: {}, construction: {}, storage: {}, transit: {}, ship: {}, donkey: {} }
  const storedList = session?.state.players[me - 1]?.settings.stored
  const stored = storedList?.length ? new Set(storedList) : null
  const ruleGoods = session?.rules.goods ?? []
  const goods: { key: string, amount: number, stored: boolean, free: number, reserved: number }[] = []
  const production: { key: string, stock: number, produced: number, consumed: number }[] = []
  for (let i = 0; i < ruleGoods.length; i++) {
    const key = ruleGoods[i]!
    const amount = stats?.total[key] ?? 0
    goods.push({
      key, amount, stored: stored !== null && stored.has(key),
      free: stats?.free[key] ?? 0, reserved: stats?.reserved[key] ?? 0,
    })
    production.push({ key, stock: amount, produced: stats?.produced[key] ?? 0, consumed: stats?.consumed[key] ?? 0 })
  }
  const professions: { name: string, count: number, working: number }[] = []
  if (stats) {
    for (const name in stats.occupations) {
      const job = stats.occupations[name]!
      professions.push({ name, count: job.total, working: job.working })
    }
    if (professions.length > 1) professions.sort((a, b) => b.count - a.count)
  }
  let carried = 0
  for (const k in stock.transit) carried += stock.transit[k]!
  for (const k in stock.ship) carried += stock.ship[k]!
  for (const k in stock.donkey) carried += stock.donkey[k]!
  return {
    goods, professions, stock, stores: storageAreas(session, me), stockGoals: stats?.goals ?? [],
    production, carried,
  }
}

export function stockRows(stock: Statistics['stock'], good: string) {
  return (Object.keys(stock) as StockPlace[]).map(place => ({ place, amount: stock[place][good] ?? 0 })).filter(row => row.amount > 0)
}

/** Resolve on activation. Counts alone cannot reveal a pile in fog or the
 * position of a foreign vessel. Repeated visits cycle in stable ID order. */
export function nextStockLocation(session: Session, me: number, good: string, place: StockPlace, last: StockCursor | null) {
  const view = session.view(me)
  const positions: { id: number, x: number, y: number }[] = []
  if (place === 'ship') {
    for (const ship of view.ships ?? []) {
      if (ship.owner === me && ship.cargo.some(item => item.owner === me && item.good === good))
        positions.push({ id: ship.id, x: ship.x, y: ship.y })
    }
  }
  else if (place === 'donkey') {
    for (const d of session.state.donkeys ?? []) {
      if (d.owner === me && (d.cargoOwner ?? d.owner) === me && d.cargo === good)
        positions.push({ id: d.id, x: d.x, y: d.y })
    }
  }
  else if (place === 'transit') {
    for (const s of view.settlers) {
      if (s.owner === me && s.cargo === good) positions.push({ id: s.id, x: s.x, y: s.y })
    }
  }
  else {
    for (const s of view.stacks) {
      if (s.owner === me && s.good === good && s.role === (place === 'doorstep' ? 'output' : place))
        positions.push({ id: s.id, x: s.tile % view.width, y: Math.floor(s.tile / view.width) })
    }
  }
  if (!positions.length) return null
  positions.sort((a, b) => a.id - b.id)
  const after = last?.good === good && last.place === place ? last.id : -1
  const index = Math.max(0, positions.findIndex(p => p.id > after))
  const { id, x, y } = positions[index]!
  return { cursor: { good, place, id }, x, y, number: index + 1, count: positions.length }
}
