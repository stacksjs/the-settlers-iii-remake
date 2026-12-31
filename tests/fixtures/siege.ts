import { createSession, describeMap, ROMAN_ENGINEERING as roman } from '@stacksjs/ts-game-engine/simulation'

/** An active workshop, actual loose goods, one scout and two enemy forts, one beyond sight. */
export function siegeField(rules = roman) {
  const map = describeMap(rules, { width: 96, height: 96, base: 'grass', seed: 11, features: [] })
  const s = createSession({
    rules, seed: 11, map,
    players: [
      { name: 'Attacker', civilization: 'roman', start: { x: 24, y: 24 }, scenario: {
        buildings: [{ type: 'castle', x: 24, y: 24 }, { type: 'catapult-hall', x: 34, y: 32 }],
        settlers: [
          ...Array.from({ length: 12 }, (_, i) => ({ profession: 'carrier', x: 30 + i % 6, y: 30 + Math.floor(i / 6) })),
          { profession: 'thief', x: 59, y: 28 },
        ],
      } },
      { name: 'Defender', civilization: 'roman', start: { x: 76, y: 75 }, scenario: {
        buildings: [{ type: 'small-tower', x: 62, y: 28 }, { type: 'castle', x: 76, y: 75 }],
        settlers: [{ profession: 'swordsman', x: 66, y: 34 }],
      } },
    ],
    piles: [
      { good: 'plank', amount: 8, x: 32, y: 26 }, { good: 'iron', amount: 6, x: 33, y: 26 },
      { good: 'stone', amount: 8, x: 38, y: 26 }, { good: 'stone', amount: 4, x: 39, y: 26 },
    ],
  })
  const buildings = [...s.state.buildings.values()]
  const hall = buildings.find(b => b.type === 'catapult-hall')!
  const tower = buildings.find(b => b.owner === 2 && b.type === 'small-tower')!
  return { s, hall, tower }
}
