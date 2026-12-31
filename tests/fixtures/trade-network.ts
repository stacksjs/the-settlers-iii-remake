import type { MissionDefinition } from '@stacksjs/ts-game-engine/simulation'
import { createSession, describeMap, ROMAN_ENGINEERING as rules } from '@stacksjs/ts-game-engine/simulation'
import { order, site, until } from './engine'

/** Launch a cargo vessel and breed pack animals through the ordinary production chains. */
export function tradingWorld(mission?: MissionDefinition) {
  const map = describeMap(rules, { width: 96, height: 96, base: 'grass', seed: 13, features: [] })
  const water = rules.terrain.findIndex(t => t.id === 'water')
  for (let y = 0; y < 96; y++) for (let x = 40; x <= 54; x++) map.terrain[y * 96 + x] = water
  const buildings = [{ type: 'castle', x: 24, y: 44 }, { type: 'small-tower', x: 66, y: 44 }]
  const make = () => createSession({
    rules, seed: 15, map, mission,
    players: [{
      name: 'Rome', civilization: 'roman', start: { x: 24, y: 44 },
      scenario: { buildings, settlers: Array.from({ length: 18 }, (_, i) => ({ profession: 'carrier', x: 26 + (i % 6), y: 44 + Math.floor(i / 6) })) },
    }],
    piles: [
      { good: 'plank', amount: 8, x: 30, y: 40 }, { good: 'iron', amount: 4, x: 31, y: 40 },
      { good: 'stone', amount: 6, x: 35, y: 36 }, { good: 'gold', amount: 5, x: 30, y: 39 },
      { good: 'grain', amount: 4, x: 25, y: 38 }, { good: 'water', amount: 4, x: 26, y: 38 },
    ],
  })
  function add(type: string, x: number, y: number) {
    const probe = make()
    try { buildings.push({ type, ...site(probe, type, { x, y }) }) }
    finally { probe.dispose() }
  }
  add('shipyard', 34, 50)
  add('harbor', 34, 36)
  add('harbor', 60, 44)
  add('donkey-farm', 20, 34)
  add('marketplace', 27, 35)
  add('marketplace', 16, 55)
  const s = make()
  const own = (type: string) => [...s.state.buildings.values()].filter(b => b.type === type)
  order(s, 'build-ship', { building: own('shipyard')[0]!.id, kind: 'cargo' })
  until(s, () => !!s.state.ships?.length && !!s.state.donkeys?.length, 7000, false)
  return { s, ship: s.state.ships![0]!, west: own('harbor')[0]!, east: own('harbor')[1]!, market: own('marketplace')[0]!, inland: own('marketplace')[1]! }
}

/** Real cargo in both modes of transport, with a stock objective for each. */
export function loadedRoutes() {
  const world = tradingWorld({
    id: 'supplies', version: 1,
    objectives: [{ id: 'reserves', player: 1, text: 'Hold eight stone and six gold' }],
    triggers: [{ id: 'reserves', when: { kind: 'all', of: [
      { kind: 'goods-at-least', player: 1, good: 'stone', amount: 8 },
      { kind: 'goods-at-least', player: 1, good: 'gold', amount: 6 },
    ] }, then: [{ kind: 'complete-objective', objective: 'reserves' }] }],
  })
  const { s, ship, west, east, market, inland } = world
  order(s, 'sea-route', { ship: ship.id, fromHarbor: west.id, toHarbor: east.id, orders: [{ good: 'stone', amount: 3 }] })
  order(s, 'trade-route', { building: market.id, targetBuilding: inland.id, orders: [{ good: 'gold', amount: 1 }] })
  until(s, () => ship.cargo.length === 3 && s.state.donkeys!.some(d => d.cargo === 'gold'), 3000, false)
  return world
}
