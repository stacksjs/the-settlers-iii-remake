import { expect, test } from 'bun:test'
import { snapshot } from '../../resources/game/controller'
import { nextStockLocation, stockRows } from '@stacksjs/ts-game-engine/analysis/inventory'
import { audit, createSession, PUBLISHED_RULES, restore, save } from '@stacksjs/ts-game-engine/simulation'
import { anchors, landscape, place, rules, session, until } from '../fixtures/engine'
import { loadedRoutes } from '../fixtures/trade-network'

test('the resource strip, inventory and production agree while mission goods are at sea and on the road', () => {
  const { s } = loadedRoutes()
  const copy = restore(save(s), PUBLISHED_RULES)
  try {
    for (const world of [s, copy]) {
      const before = world.checksum()
      const panel = snapshot(world, null, '', 0)
      expect(panel.goods.find(g => g.key === 'stone')?.amount).toBe(6)
      expect(panel.goods.find(g => g.key === 'gold')?.amount).toBe(5)
      expect(panel.goods.map(g => g.amount)).toEqual(panel.production.map(g => g.stock))
      expect(panel.carried).toBe(4)
      expect(panel.stock.ship).toEqual({ stone: 3 })
      expect(panel.stock.donkey).toEqual({ gold: 1 })
      expect(stockRows(panel.stock, 'stone').reduce((n, row) => n + row.amount, 0)).toBe(6)
      expect(nextStockLocation(world, 1, 'stone', 'ship', null)?.cursor.id).toBe(world.state.ships![0]!.id)
      expect(nextStockLocation(world, 1, 'gold', 'donkey', null)?.cursor.id).toBe(world.state.donkeys!.find(d => d.cargo === 'gold')!.id)
      expect(panel.stockGoals).toEqual([
        { objective: 'reserves', good: 'stone', have: 3, need: 8 },
        { objective: 'reserves', good: 'gold', have: 4, need: 6 },
      ])
      expect(world.checksum()).toBe(before)
      world.advance(600)
      const delivered = snapshot(world, null, '', 0)
      expect(delivered.carried).toBe(0)
      expect(nextStockLocation(world, 1, 'stone', 'ship', null)).toBeNull()
      expect(nextStockLocation(world, 1, 'gold', 'donkey', null)).toBeNull()
      expect(delivered.stockGoals.map(g => g.have)).toEqual([6, 5])
      expect(delivered.goods.map(g => g.amount)).toEqual(panel.goods.map(g => g.amount))
      expect(audit(world.context)).toEqual([])
    }
    expect(copy.checksum()).toBe(s.checksum())
  }
  finally { s.dispose(); copy.dispose() }
})

test('sawing a harvested log reduces mission stock without losing production credit', () => {
  const s = createSession({
    rules, seed: 1, map: landscape(),
    players: [{ name: 'Rome', civilization: 'roman', start: anchors.castle, goods: { plank: 30, stone: 26, axe: 1, saw: 1 } }],
    mission: {
      id: 'timber', version: 1,
      objectives: [{ id: 'logs', player: 1, text: 'Harvest and store logs' }],
      triggers: [{
        id: 'timber',
        when: { kind: 'all', of: [
          { kind: 'goods-at-least', player: 1, good: 'log', amount: 50 },
          { kind: 'goods-produced', player: 1, good: 'log', amount: 50 },
        ] },
        then: [{ kind: 'complete-objective', objective: 'logs' }],
      }],
    },
  })
  try {
    place(s, 'woodcutter', anchors.forest)
    place(s, 'sawmill', anchors.west)
    until(s, () => !!s.state.ledger[1]?.consumed.log, 4000, false)
    const { produced, consumed } = s.state.ledger[1]!
    const goals = snapshot(s, null, '', 1).stockGoals
    expect(goals[0]?.have).toBe(produced.log! - consumed.log!)
    expect(goals[1]?.have).toBe(produced.log!)
    expect(goals[1]?.production).toBe(true)
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
})

test('goods reserved for builders leave the free supply before pickup and stay in stock until used', () => {
  const s = session()
  try {
    place(s, 'sawmill', anchors.west)
    until(s, () => [...s.state.stacks.values()].some(st => st.good === 'plank' && st.reservedOut > 0), 400)
    const waiting = snapshot(s, null, '', 0)
    const plank = waiting.goods.find(g => g.key === 'plank')!
    expect(plank.reserved).toBeGreaterThan(0)
    expect(plank.free + plank.reserved).toBe(waiting.stock.ground.plank ?? 0)
    until(s, () => [...s.state.settlers.values()].some(p => p.cargo === 'plank'), 400)
    const moving = snapshot(s, null, '', 0)
    expect(moving.stock.transit.plank).toBeGreaterThan(0)
    expect(moving.goods.find(g => g.key === 'plank')?.amount).toBe(plank.amount)
    expect(moving.professions.find(p => p.name === 'carrier')?.working).toBeGreaterThan(0)
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
})

test('map lookup cycles visible piles, skips hidden piles and never follows another player’s goods', () => {
  const s = createSession({
    rules, seed: 8, map: landscape(),
    players: [
      { name: 'Rome', civilization: 'roman', start: anchors.castle, goods: { plank: 24 } },
      { name: 'East', civilization: 'roman', start: { x: 80, y: 40 }, goods: { gold: 5 } },
    ],
    mission: {
      id: 'private', version: 1,
      objectives: [{ id: 'east', player: 2, text: 'Monitor Rome' }, { id: 'west', player: 1, text: 'Hold planks' }],
      triggers: [{ id: 'test', when: { kind: 'goods-at-least', player: 1, good: 'plank', amount: 32 }, then: [
        { kind: 'complete-objective', objective: 'east' }, { kind: 'complete-objective', objective: 'west' },
      ] }],
    },
  })
  try {
    const panel = snapshot(s, null, '', 0)
    expect(panel.stockGoals).toEqual([{ objective: 'west', good: 'plank', have: 24, need: 32 }])
    expect(panel.goods.find(g => g.key === 'gold')?.amount).toBe(0)
    const west = s.state.players[0]!
    const piles = [...s.state.stacks.values()].filter(p => p.good === 'plank')
    expect(piles).toHaveLength(3)
    for (const p of s.state.stacks.values()) west.visible[p.tile] = 1
    expect(nextStockLocation(s, 1, 'gold', 'ground', null)).toBeNull()
    west.visible[piles[1]!.tile] = 0
    const first = nextStockLocation(s, 1, 'plank', 'ground', null)!
    const second = nextStockLocation(s, 1, 'plank', 'ground', first.cursor)!
    expect([first.cursor.id, second.cursor.id]).toEqual([piles[0]!.id, piles[2]!.id])
    expect(nextStockLocation(s, 1, 'plank', 'ground', second.cursor)).toEqual(first)
    west.visible.fill(0)
    expect(nextStockLocation(s, 1, 'plank', 'ground', first.cursor)).toBeNull()
  }
  finally { s.dispose() }
})
