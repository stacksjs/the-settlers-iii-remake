import type { RulesProfile } from '@stacksjs/ts-game-engine/simulation/rules'
import { createSession } from '@stacksjs/ts-game-engine/simulation'
import { anchors, landscape, rules } from './engine'

export const stash = { x: 74, y: 46 }
export const lookout = { x: 69, y: 46 }
export function borderPost(profile: RulesProfile = rules, guarded = false) {
  return createSession({
    rules: profile, map: landscape(), seed: 8,
    players: [
      { name: 'Rome', civilization: 'roman', start: anchors.castle, scenario: {
        buildings: [{ type: 'castle', ...anchors.castle }],
        settlers: Array.from({ length: 12 }, (_, i) => ({ profession: 'carrier', x: 48 + i % 4, y: 46 + Math.floor(i / 4) })),
      } },
      { name: 'East', civilization: 'roman', start: { x: 80, y: 40 }, scenario: { buildings: [{ type: 'castle', x: 80, y: 40 }], settlers: guarded ? [{ profession: 'carrier', ...stash }] : [] } },
    ],
    piles: [{ good: 'plank', ...stash, amount: 6 }],
  })
}
