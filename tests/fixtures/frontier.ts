import { createSession, describeMap, ROMAN_ENGINEERING } from '@stacksjs/ts-game-engine/simulation'

export function frontier({ island = false, rules = ROMAN_ENGINEERING, opponent = true, islandGuard = false } = {}) {
  const map = describeMap(rules, { width: 96, height: 96, base: 'grass', seed: 7, features: [] })
  if (island) {
    const water = rules.terrain.findIndex(t => t.id === 'water')
    for (let y = 0; y < 96; y++) map.terrain.fill(water, y * 96 + 42, y * 96 + 47)
  }
  const s = createSession({ rules, seed: 7, map, players: [
    { name: 'West', civilization: 'roman', start: { x: 24, y: 48 }, scenario: {
      buildings: [{ type: 'castle', x: 24, y: 48 }, { type: 'small-tower', x: 56, y: 48 }],
      settlers: [
        ...['swordsman', 'bowman', 'pikeman'].map((profession, i) => ({ profession, x: 28 + i, y: 50 })),
        ...islandGuard ? [{ profession: 'bowman', x: 61, y: 50 }] : [],
      ],
    } },
    ...opponent ? [{ name: 'East', civilization: 'roman', start: { x: 81, y: 72 }, scenario: {
      buildings: [{ type: 'castle', x: 81, y: 72 }], settlers: [],
    } }] : [],
  ] })
  if (Object.keys(s.skipped).length) throw new Error(JSON.stringify(s.skipped))
  s.advance(200)
  const castle = s.view(1).buildings.find(b => b.owner === 1 && b.type === 'castle')!
  const tower = s.view(1).buildings.find(b => b.type === 'small-tower')!
  if (castle.garrison !== 3 || (!islandGuard && tower.garrison !== 0)) throw new Error('Unexpected starting guards')
  return { s, castle, tower }
}
