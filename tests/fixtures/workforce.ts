import { createSession, describeMap, GOLD_ENGINEERING, type RulesProfile } from '@stacksjs/ts-game-engine/simulation'

export function workforceScenario(task: 'staff' | 'deliver' | 'house' | 'survey' = 'staff', rules: RulesProfile = GOLD_ENGINEERING) {
  const start = { x: 40, y: 40 }
  const map = describeMap(rules, { width: 96, height: 96, base: 'grass', features: [
    { kind: 'object', id: 'tree', x: 24, y: 45, radius: 2, density: 0.8 },
  ] })
  const mill = task === 'deliver' || task === 'survey'
  const buildings = [{ type: 'castle', ...start }, { type: mill ? 'sawmill' : 'woodcutter', x: 28, y: 42 }]
  if (task === 'house') buildings.push({ type: 'small-residence', x: 49, y: 37 })
  const settlers = Array.from({ length: 4 }, (_, i) => ({ profession: 'carrier', x: 42 + i, y: 47 }))
  return createSession({
    rules, map, seed: 32,
    players: [{ name: 'Woodland', civilization: 'roman', start, settings: { carrierRatio: 75 }, scenario: { buildings, settlers } }],
    piles: [
      ...(task === 'survey' ? [{ good: 'hammer', amount: 1, x: 37, y: 48 }] : []),
      { good: 'shovel', amount: 2, x: 34, y: 48 },
      { good: mill ? 'log' : 'axe', amount: 1, x: 41, y: 48 },
    ],
  })
}
