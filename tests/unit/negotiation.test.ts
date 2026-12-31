import { expect, test } from 'bun:test'
import { audit, createSession, describeMap, PUBLISHED_RULES, record, restore, ROMAN_ENGINEERING as rules, save, verify } from '@stacksjs/ts-game-engine/simulation'
import { relation } from '@stacksjs/ts-game-engine/simulation/diplomacy'
import { newShipment, shipmentOrder, tradeNetwork } from '../../resources/game/trade-planner'
import { conserved, order, until } from '../fixtures/engine'

function channel() {
  const map = describeMap(rules, { width: 96, height: 96, base: 'grass', seed: 13, features: [] })
  const water = rules.terrain.findIndex(t => t.id === 'water')
  for (let y = 0; y < 96; y++) map.terrain.fill(water, y * 96 + 40, y * 96 + 55)
  const s = createSession({ rules, seed: 5, map, players: [
    { name: 'West', civilization: 'roman', controller: 'human', start: { x: 24, y: 44 }, scenario: {
      buildings: [{ type: 'castle', x: 24, y: 44 }, { type: 'shipyard', x: 34, y: 50 }, { type: 'harbor', x: 34, y: 36 }],
      settlers: Array.from({ length: 18 }, (_, i) => ({ profession: 'carrier', x: 26 + (i % 6), y: 44 + Math.floor(i / 6) })),
    } },
    { name: 'East', civilization: 'roman', controller: 'human', start: { x: 72, y: 44 }, scenario: {
      buildings: [{ type: 'castle', x: 72, y: 44 }, { type: 'harbor', x: 60, y: 44 }], settlers: [],
    } },
  ], piles: [
    { good: 'plank', amount: 8, x: 30, y: 40 }, { good: 'iron', amount: 4, x: 31, y: 40 },
    { good: 'stone', amount: 6, x: 35, y: 36 },
  ] })
  expect(s.skipped).toEqual({})
  return s
}

test('an alliance can be declined at peace, saved offers can be withdrawn and a late reply cannot reopen them', () => {
  const s = channel()
  try {
    order(s, 'diplomacy', { target: 2, status: 'peace' })
    order(s, 'diplomacy', { target: 1, status: 'peace' }, 2)
    order(s, 'diplomacy', { target: 2, status: 'ally' })
    const decline = { target: 1, action: 'decline', status: 'peace', offer: 'ally', offered: null }
    order(s, 'negotiate', decline, 2)
    expect(s.state.diplomacyOffers).toBeUndefined()
    expect(relation(s.state, 1, 2)).toBe('peace')
    expect(s.view(1).events.some(e => e.text.includes('declined'))).toBe(true)
    order(s, 'diplomacy', { target: 2, status: 'ally' })
    const copy = restore(save(s), PUBLISHED_RULES)
    try {
      const tape = record(copy)
      const tick = copy.state.tick
      expect(tape.enqueue({ tick, player: 1, seq: 50, type: 'negotiate', target: 2, action: 'withdraw', status: 'peace', offered: 'ally', offer: null })).toBeNull()
      expect(tape.enqueue({ tick: tick + 1, player: 2, seq: 51, type: 'negotiate', ...decline, action: 'accept' })).toBeNull()
      tape.advance(80)
      expect(copy.state.results.find(r => r.seq === 51)?.ok).toBe(false)
      expect(copy.state.diplomacyOffers).toBeUndefined()
      expect(relation(copy.state, 1, 2)).toBe('peace')
      expect(verify(tape.replay(), PUBLISHED_RULES)).toMatchObject({ ok: true, checksum: copy.checksum() })
    }
    finally { copy.dispose() }
  }
  finally { s.dispose() }
})

test('war recalls an allied shipment and peace during its return cannot restart a cancelled delivery', () => {
  const s = channel()
  try {
    const structures = [...s.state.buildings.values()]
    const [from, to] = structures.filter(b => b.type === 'harbor')
    order(s, 'build-ship', { building: structures.find(b => b.type === 'shipyard')!.id, kind: 'cargo' })
    until(s, () => !!s.state.ships?.length, 7000, false)
    order(s, 'diplomacy', { status: 'ally', target: 2 })
    order(s, 'diplomacy', { status: 'ally', target: 1 }, 2)
    const ship = s.state.ships![0]!
    order(s, 'sea-route', { ship: ship.id, fromHarbor: from!.id, toHarbor: to!.id, orders: [{ good: 'stone', amount: -1 }] })
    until(s, () => ship.x >= 47 && ship.cargo.length > 0, 5000, false)
    order(s, 'diplomacy', { target: 2, status: 'war' })
    expect(ship.route).toMatchObject({ leg: 'to-origin', orders: [] })
    const copy = restore(save(s), PUBLISHED_RULES)
    try {
      for (const world of [s, copy]) {
        order(world, 'diplomacy', { target: 1, status: 'peace', seq: 70 }, 2)
        order(world, 'diplomacy', { target: 2, status: 'peace', seq: 71 })
        world.advance(2000)
        expect(world.state.ships![0]!.route).toBeUndefined()
        expect(world.state.ships![0]!.cargo).toEqual([])
        expect(world.view(1).goods.stone).toBe(6)
        expect(world.view(2).goods.stone ?? 0).toBe(0)
        expect(conserved(world)).toBe(true)
        expect(audit(world.context)).toEqual([])
      }
      expect(copy.checksum()).toBe(s.checksum())
    }
    finally { copy.dispose() }
  }
  finally { s.dispose() }
})

test('claiming a neutral stop does not redirect goods already on the road to a different player', () => {
  const map = describeMap(rules, { width: 112, height: 112, base: 'grass', seed: 7, features: [] })
  const s = createSession({ rules, seed: 4, map, players: [
    { name: 'West', civilization: 'roman', start: { x: 20, y: 44 }, scenario: {
      buildings: [{ type: 'castle', x: 20, y: 44 }, { type: 'marketplace', x: 31, y: 44 }, { type: 'donkey-farm', x: 21, y: 32 }],
      settlers: Array.from({ length: 16 }, (_, i) => ({ profession: 'carrier', x: 20 + i % 5, y: 46 + Math.floor(i / 5) })),
    } },
    { name: 'East', civilization: 'roman', start: { x: 90, y: 44 }, scenario: {
      buildings: [{ type: 'castle', x: 90, y: 44 }], settlers: [{ profession: 'pioneer', x: 66, y: 44 }],
    } },
  ], piles: [{ good: 'grain', amount: 4, x: 25, y: 36 }, { good: 'water', amount: 4, x: 26, y: 36 }, { good: 'iron', amount: 1, x: 28, y: 44 }] })
  try {
    expect(s.skipped).toEqual({})
    order(s, 'diplomacy', { target: 2, status: 'ally' })
    order(s, 'diplomacy', { target: 1, status: 'ally' }, 2)
    const market = [...s.state.buildings.values()].find(b => b.type === 'marketplace')!
    const tile = 44 * 112 + 65
    expect(s.state.map.owner[tile]).toBe(0)
    const shipment = { building: market.id, x: 65, y: 44, orders: [{ good: 'iron', amount: 1 }] }
    order(s, 'trade-route', shipment)
    until(s, () => !!s.state.donkeys?.some(d => d.cargo === 'iron'), 6000, false)
    order(s, 'specialists', { profession: 'pioneer', x: 65, y: 44, count: 1 }, 2)
    until(s, () => s.state.map.owner[tile] === 2, 500, false)
    until(s, () => !s.state.donkeys?.some(d => d.cargo === 'iron'), 2000, false)
    expect(s.view(2).goods.iron ?? 0).toBe(0)
    expect(s.view(1).goods.iron).toBe(1)
    expect(market.tradeRoute).toMatchObject({ recipient: 1, paused: true, orders: [{ remaining: 1 }] })
    const damaged = structuredClone(save(s))
    damaged.state.buildings.find(b => b.id === market.id)!.tradeRoute!.recipient = 99
    expect(() => restore(damaged, PUBLISHED_RULES)).toThrow(/recipient/)
    expect(() => order(s, 'trade-route', { building: market.id, paused: false })).toThrow(/recipient/)
    const copy = restore(save(s), PUBLISHED_RULES)
    try {
      order(copy, 'trade-route', { building: market.id, cancel: true })
      const draft = { ...newShipment(market.id), orders: shipment.orders, destination: { x: 65, y: 44 }, recipient: { id: 1, name: 'West' } }
      const command = shipmentOrder(tradeNetwork(copy, 1), draft)
      if ('error' in command) throw new Error(command.error)
      expect(() => order(copy, command.type, command.fields)).toThrow(/recipient/)
      order(copy, 'trade-route', { ...shipment, expectedRecipient: 2 })
      until(copy, () => copy.view(2).goods.iron === 1, 2000, false)
      expect(conserved(copy, 1)).toBe(true)
      expect(conserved(copy, 2)).toBe(true)
      expect(audit(copy.context)).toEqual([])
    }
    finally { copy.dispose() }
  }
  finally { s.dispose() }
})
