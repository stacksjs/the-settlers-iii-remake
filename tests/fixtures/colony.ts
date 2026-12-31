import { createSession, describeMap, ROMAN_ENGINEERING } from '@stacksjs/ts-game-engine/simulation'
import { order, site, until } from './engine'

/** A human port with a yard, a dock and no possessions east of the strait.
 * The crew must build both vessels, equip pioneers and bring tools across. */
export function colonyPort(rules = ROMAN_ENGINEERING) {
  const map = describeMap(rules, {
    width: 96, height: 96, base: 'grass', seed: 13,
    features: [
      { kind: 'object', id: 'tree', x: 14, y: 48, radius: 3, density: 0.8 },
      { kind: 'object', id: 'stone', x: 16, y: 33, radius: 2 },
      { kind: 'object', id: 'tree', x: 72, y: 45, radius: 3, density: 0.8 },
      { kind: 'object', id: 'stone', x: 64, y: 33, radius: 2 },
      { kind: 'object', id: 'tree', x: 60, y: 57, radius: 4, density: 0.7 },
    ],
  })
  const water = rules.terrain.findIndex(t => t.id === 'water')
  for (let y = 0; y < 96; y++) map.terrain.fill(water, y * 96 + 40, y * 96 + 55)
  const buildings = [{ type: 'castle', x: 24, y: 44 }]
  function make() {
    return createSession({
      rules, map, seed: 27,
      players: [{
        name: 'West', civilization: 'roman', start: { x: 24, y: 44 },
        scenario: { buildings, settlers: [
          ...Array.from({ length: 22 }, (_, i) => ({ profession: 'carrier', x: 24 + i % 6, y: 45 + Math.floor(i / 6) })),
          { profession: 'pioneer', x: 18, y: 44 },
        ] },
      }],
      piles: [
        { good: 'plank', amount: 8, x: 30, y: 40 }, { good: 'plank', amount: 8, x: 31, y: 40 },
        { good: 'plank', amount: 8, x: 26, y: 38 }, { good: 'plank', amount: 8, x: 27, y: 38 },
        { good: 'iron', amount: 4, x: 32, y: 40 }, { good: 'stone', amount: 6, x: 35, y: 36 },
        { good: 'axe', amount: 2, x: 23, y: 37 }, { good: 'saw', amount: 2, x: 22, y: 37 },
        { good: 'pickaxe', amount: 2, x: 23, y: 38 }, { good: 'stone', amount: 8, x: 22, y: 38 },
        { good: 'shovel', amount: 4, x: 24, y: 40 }, { good: 'hammer', amount: 3, x: 29, y: 37 },
      ],
    })
  }
  for (const [type, y] of [['shipyard', 44], ['harbor', 34]] as const) {
    const probe = make()
    try { buildings.push({ type, ...site(probe, type, { x: 34, y }) }) }
    finally { probe.dispose() }
  }
  const s = make()
  const yard = [...s.state.buildings.values()].find(b => b.type === 'shipyard')!
  const dock = [...s.state.buildings.values()].find(b => b.type === 'harbor')!
  for (const kind of ['ferry', 'cargo']) order(s, 'build-ship', { building: yard.id, kind })
  until(s, () => s.state.ships?.length === 2, 5000, false)
  const ferry = s.state.ships!.find(ship => ship.kind === 'ferry')!
  const cargo = s.state.ships!.find(ship => ship.kind === 'cargo')!
  return { s, ferry, dock, cargo }
}
