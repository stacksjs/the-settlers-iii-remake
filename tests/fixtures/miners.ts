import { createSession, describeMap, GOLD_ENGINEERING, type RulesProfile } from '@stacksjs/ts-game-engine/simulation'

export const shaft = { x: 33, y: 40 }
export const vein = { x: 38, y: 40 }
export function miners(type = 'coal-mine', food = 'bread', rules: RulesProfile = GOLD_ENGINEERING, civilization = 'roman') {
  const job = rules.buildings.find(b => b.id === type)!.workflow
  if (job.kind !== 'extract' || !job.food) throw new Error('Expected a mine')
  const map = describeMap(rules, {
    width: 96, height: 96, seed: 31, base: 'grass', features: [
      { kind: 'terrain', id: 'mountain', ...shaft, radius: 3 },
      { kind: 'terrain', id: 'mountain', ...vein, radius: 1 },
      { kind: 'resource', id: job.resource, ...shaft, radius: 0, amount: 6 },
      { kind: 'resource', id: job.resource, ...vein, radius: 0, amount: 3 },
    ],
  })
  const buildings = [{ type: 'castle', x: 45, y: 44 }, { type, ...shaft }]
  const settlers = [{ profession: 'miner', x: 36, y: 44 }, { profession: 'carrier', x: 42, y: 47 }]
  const session = createSession({
    rules, map, seed: 31,
    players: [{ name: 'West ridge', civilization, start: { x: 45, y: 44 }, scenario: { buildings, settlers } }],
    piles: [{ good: food, amount: 1, x: 42, y: 48 }],
  })
  const mine = [...session.state.buildings.values()].find(b => b.type === type)!
  return { session, mine }
}
