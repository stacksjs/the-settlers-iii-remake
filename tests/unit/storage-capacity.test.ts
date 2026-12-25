import { expect, test } from 'bun:test'
import { audit, checksum, createSession, GOLD_ENGINEERING, PUBLISHED_RULES, restore, save, type Session } from '../../resources/game/engine'
import { economy, storageFor, storageWarning } from '../../resources/game/inventory'
import { statistics } from '../../resources/game/engine/statistics'
import { anchors, conserved, landscape, order, place, run, session, until } from '../fixtures/engine'

const goods = { plank: 1, stone: 1, log: 1, water: 1, grain: 1, fish: 1, bread: 1, coal: 1 }
const priority = ['coal', 'fish', 'water', 'bread', 'grain', 'log']
const settlers = { carrier: 14, digger: 2, builder: 3 }
const piles = (s: Session) => [...s.state.stacks.values()].filter(p => p.role === 'storage')
function store(s: Session, stored = Object.keys(goods)) {
  const transportPriority = [...priority, ...s.state.players[0]!.settings.transportPriority.filter(g => !priority.includes(g))]
  order(s, 'settings', { settings: { stored, transportPriority } })
}

test('eight simultaneous requests reserve only six piles in priority order, including across reload', () => {
  const s = session({ goods, settlers })
  store(s)
  expect(piles(s).map(p => p.good)).toEqual(priority)
  expect(piles(s).every(p => p.amount === 0 && p.reservedIn === 1)).toBe(true)
  expect(audit(s.context)).toEqual([])
  const copy = restore(JSON.parse(JSON.stringify(save(s))), s.rules)
  run(s, 200)
  copy.advance(200)
  expect(checksum(s.state)).toBe(checksum(copy.state))
  expect(statistics(s, 1).stock.ground).toEqual({ plank: 1, stone: 1 })
  expect(statistics(s, 1).total).toEqual(goods)
  expect(audit(copy.context)).toEqual([])
})

test('a paused storage area accepts no new orders, then uses only its own six physical piles', () => {
  const s = session({ goods: { ...goods, plank: 3, stone: 3, axe: 1, hammer: 1, shovel: 1, saw: 1, sword: 1, bow: 1 }, settlers })
  const id = place(s, 'storage', anchors.north)
  until(s, () => s.state.buildings.get(id)!.phase === 'active', 6000)
  order(s, 'suspend', { building: id, suspended: true })
  store(s, Object.keys(s.state.ledger[1]!.created))
  run(s, 250)
  expect(piles(s).filter(p => p.building === id)).toHaveLength(0)
  order(s, 'suspend', { building: id, suspended: false })
  until(s, () => piles(s).some(p => p.building === id && p.reservedIn > 0), 40)
  order(s, 'suspend', { building: id, suspended: true })
  run(s, 400)
  const area = piles(s).filter(p => p.building === id)
  expect(area).toHaveLength(6)
  expect(new Set(area.map(p => p.tile)).size).toBe(6)
  expect(area.every(p => p.amount > 0 && !p.reservedIn)).toBe(true)
  expect(conserved(s)).toBe(true)
  expect(audit(s.context)).toEqual([])
}, 15000)

test('inventory distinguishes a matching pile, a new pile and goods still in transit without leaking another seat', () => {
  const s = session({ players: [
    { name: 'Rome', civilization: 'roman', start: { x: 24, y: 24 }, goods, settlers },
    { name: 'Neighbor', civilization: 'roman', start: { x: 70, y: 70 }, goods, settlers },
  ] })
  const panel = () => economy(s, 1).stores!
  expect(panel()).toHaveLength(1)
  expect(storageFor(panel(), 'coal')[0]).toMatchObject({ room: 48, here: 0, incoming: 0, used: 0 })
  store(s)
  const before = s.checksum()
  expect(storageFor(panel(), 'coal')[0]).toMatchObject({ room: 7, here: 0, incoming: 1, used: 6 })
  expect(storageFor(panel(), 'plank')[0]).toMatchObject({ room: 0, here: 0, incoming: 0, used: 6 })
  expect(storageFor(economy(s, 2).stores!, 'coal')[0]).toMatchObject({ room: 48, used: 0 })
  expect(s.checksum()).toBe(before)
  run(s, 200)
  expect(storageFor(panel(), 'coal')[0]).toMatchObject({ room: 7, here: 1, incoming: 0 })
})

test('a construction pickup frees its pile only when the last good leaves, then the next surplus can come in', () => {
  const s = session({ goods, settlers: { carrier: 14, builder: 2, digger: 2 } })
  order(s, 'settings', { settings: { stored: Object.keys(goods) } })
  run(s, 220)
  const spaces = () => storageFor(economy(s, 1).stores, 'coal')
  const stone = piles(s).find(p => p.good === 'stone')!
  expect(storageWarning(spaces())).toBe('storage.full')
  place(s, 'storage', anchors.north)
  until(s, () => stone.reservedOut === 1 && piles(s).length === 6, 40)
  expect(stone.amount).toBe(1)
  expect(storageWarning(spaces())).toBe('storage.full')
  expect(piles(s).some(p => p.good === 'fish')).toBe(true)
  until(s, () => !s.state.stacks.has(stone.id), 40)
  expect(spaces()[0]).toMatchObject({ room: 8, used: 5 })
  expect(storageWarning(spaces())).toBe('')
  until(s, () => spaces()[0]!.incoming === 1, 20)
  expect(spaces()[0]).toMatchObject({ room: 7, used: 6 })
  run(s, 100)
  expect(spaces()[0]).toMatchObject({ room: 7, used: 6, here: 1, incoming: 0 })
  expect(audit(s.context)).toEqual([])
})

test('storage limits are checked independently of the ledger in live worlds and saves', () => {
  const s = session({ goods, settlers })
  store(s)
  const pile = piles(s)[0]!
  pile.capacity++
  expect(audit(s.context).join()).toContain('invalid capacity')
  expect(() => restore(save(s), s.rules)).toThrow('invalid capacity')
  pile.capacity--
  const loose = [...s.state.stacks.values()].find(p => p.role === 'ground' && !p.reservedOut)!
  loose.role = 'storage'
  loose.building = pile.building
  expect(conserved(s)).toBe(true)
  expect(audit(s.context).join()).toContain('exceeds its pile limit')
  expect(() => restore(save(s), s.rules)).toThrow('exceeds its pile limit')
})

test('older Gold games still reproduce their original storage and reservations', () => {
  const legacy = PUBLISHED_RULES.find(r => r.id === GOLD_ENGINEERING.id && r.version === '0.15.0')!
  const s = createSession({ rules: legacy, seed: 1, map: landscape(), players: [{ name: 'Rome', civilization: 'roman', start: anchors.castle, goods, settlers }] })
  store(s)
  expect(piles(s)).toHaveLength(8)
  expect(economy(s, 1).stores).toBeNull()
  const copy = restore(save(s), legacy)
  run(s, 120)
  copy.advance(120)
  expect(checksum(s.state)).toBe(checksum(copy.state))
  expect(audit(copy.context)).toEqual([])
})
