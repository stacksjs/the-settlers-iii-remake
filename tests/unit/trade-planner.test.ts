import { expect, test } from 'bun:test'
import { audit, PUBLISHED_RULES, record, restore, save, verify } from '@stacksjs/ts-game-engine/simulation'
import { loadingStock, newShipment, shipmentOrder, tradeNetwork } from '../../resources/game/trade-planner'
import { conserved, order, until } from '../fixtures/engine'
import { tradingWorld } from '../fixtures/trade-network'

test('recalling a loaded cargo ship after departure cancels recurring supply, returns goods, and replays across a save', () => {
  const { s, ship, west, east } = tradingWorld()
  try {
    order(s, 'sea-route', { ship: ship.id, fromHarbor: west.id, toHarbor: east.id, orders: [{ good: 'stone', amount: -1 }] })
    until(s, () => ship.x >= 47 && ship.cargo.length > 0, 5000, false)
    const recorder = record(s)
    expect(recorder.enqueue({ type: 'recall-cargo', player: 1, ship: ship.id, tick: s.state.tick, seq: 50 })).toBeNull()
    recorder.advance(1)
    expect(ship.route?.leg).toBe('to-origin')
    expect(ship.route?.orders).toEqual([])
    const copy = restore(JSON.parse(JSON.stringify(save(s))), PUBLISHED_RULES)
    try {
      recorder.advance(600)
      copy.advance(600)
      expect(ship.route).toBeUndefined()
      expect(ship.cargo).toEqual([])
      expect(ship.x).toBeLessThan(45)
      expect([...s.state.stacks.values()].filter(st => st.good === 'stone' && st.tile % 96 < 40).reduce((n, st) => n + st.amount, 0)).toBe(6)
      expect(s.checksum()).toBe(copy.checksum())
      expect(verify(recorder.replay(), PUBLISHED_RULES)).toMatchObject({ ok: true, checksum: s.checksum() })
      expect(conserved(s)).toBe(true)
      expect(audit(s.context)).toEqual([])
    }
    finally { copy.dispose() }
  }
  finally { s.dispose() }
})

test('a ship caught between tiles when its dock is demolished can unload at a replacement dock after restoring', () => {
  const { s, ship, west, east, market } = tradingWorld()
  try {
    order(s, 'sea-route', { ship: ship.id, fromHarbor: west.id, toHarbor: east.id, orders: [{ good: 'stone', amount: 3 }] })
    until(s, () => ship.x >= 44 && ship.next >= 0 && ship.step === 0 && ship.cargo.length > 0, 3000, false)
    order(s, 'demolish', { building: west.id })
    const copy = restore(JSON.parse(JSON.stringify(save(s))), PUBLISHED_RULES)
    try {
      const boat = copy.state.ships![0]!
      until(copy, () => !boat.route, 500, false)
      expect(boat.cargo.length).toBeGreaterThan(0)
      const cargo = boat.cargo.length
      const recover = (harbor: number) => order(copy, 'recall-cargo', { ship: boat.id, recoverAt: harbor })
      expect(() => recover(market.id)).toThrow(/dock/)
      recover(east.id)
      until(copy, () => !boat.route, 600, false)
      expect(boat.cargo).toEqual([])
      expect([...copy.state.stacks.values()].filter(p => p.tile % 96 >= 55 && p.good === 'stone').reduce((n, p) => n + p.amount, 0)).toBe(cargo)
      expect(conserved(copy)).toBe(true)
      expect(audit(copy.context)).toEqual([])
    }
    finally { copy.dispose() }
  }
  finally { s.dispose() }
})

test('a dock can have dispatch counts but never a consumer share, negative count or unsupported good', () => {
  const { s, ship, west, east } = tradingWorld()
  try {
    order(s, 'sea-route', { ship: ship.id, fromHarbor: west.id, toHarbor: east.id, orders: [{ good: 'stone', amount: 5 }] })
    until(s, () => !!s.state.players[0]!.delivered?.stone?.harbor, 1000, false)
    const copy = restore(save(s), PUBLISHED_RULES)
    try { expect(copy.checksum()).toBe(s.checksum()) }
    finally { copy.dispose() }
    const edited = save(s)
    edited.state.players[0]!.settings.distribution = { stone: { harbor: 1 } }
    expect(() => restore(edited, PUBLISHED_RULES)).toThrow(/distribution/)
    const invalid: Record<string, Record<string, number>>[] = [{ stone: { harbor: -1 } }, { stone: { castle: 1 } }, { missing: { harbor: 1 } }]
    for (const delivered of invalid) {
      const bad = save(s)
      bad.state.players[0]!.delivered = delivered
      expect(() => restore(bad, PUBLISHED_RULES)).toThrow(/delivery counts/)
    }
  }
  finally { s.dispose() }
})

test('planning keeps drafts separate from the world and rechecks ship and market availability', () => {
  const { s, ship, west, east, market, inland } = tradingWorld()
  try {
    const before = s.checksum(), net = tradeNetwork(s, 1)
    const orders = [{ good: 'stone', amount: 2 }, { good: 'gold', amount: -1 }]
    expect(loadingStock(s, 1, west.id)).toMatchObject({ stone: 6, gold: 5 })
    const plan = { ...newShipment(west.id, ship.id), destination: east.id, orders }
    const land = { ...newShipment(market.id), destination: inland.id, orders, waypoints: [{ x: 31, y: 50 }] }
    for (const invalid of [
      { ...plan, destination: west.id }, { ...plan, destination: inland.id },
      { ...plan, ship: -1 }, { ...plan, orders: [...orders, ...orders] }, { ...plan, orders: [] },
      { ...plan, waypoints: land.waypoints }, { ...land, waypoints: Array(9).fill({ x: 1, y: 2 }) },
      ...[0, -2, 1.5, 10001, NaN].map(amount => ({ ...land, orders: [{ good: 'plank', amount }] })),
    ]) expect(shipmentOrder(net, invalid)).toHaveProperty('error')
    expect(shipmentOrder(net, { ...plan, destination: { x: 55, y: 40 } })).toMatchObject({ type: 'sea-route', fields: { x: 55, y: 40 } })
    expect(s.checksum()).toBe(before)
    for (const draft of [land, plan]) {
      const command = shipmentOrder(net, draft)
      if ('error' in command) throw new Error(command.error)
      order(s, command.type, command.fields)
      expect(shipmentOrder(tradeNetwork(s, 1), draft)).toHaveProperty('error')
      expect(() => order(s, command.type, command.fields)).toThrow(/already/)
    }
    expect(tradeNetwork(s, 1).routes).toHaveLength(2)
    order(s, 'recall-cargo', { ship: ship.id })
    expect(ship.route).toBeUndefined()
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
})

test('a moving donkey whose marketplace disappeared survives the checkpoint and puts down its load', () => {
  const { s, market, inland } = tradingWorld()
  try {
    order(s, 'trade-route', { building: market.id, targetBuilding: inland.id, orders: [{ good: 'gold', amount: 1 }] })
    until(s, () => s.state.donkeys!.some(d => d.cargo === 'gold' && d.next >= 0 && !d.step), 2000, false)
    order(s, 'demolish', { building: market.id })
    const copy = restore(save(s), PUBLISHED_RULES)
    try {
      copy.advance(500)
      s.advance(500)
      expect(copy.checksum()).toBe(s.checksum())
      expect(copy.state.donkeys!.every(d => !d.cargo && d.marketplace !== market.id)).toBe(true)
      expect(conserved(copy)).toBe(true)
      expect(audit(copy.context)).toEqual([])
    }
    finally { copy.dispose() }
  }
  finally { s.dispose() }
})
