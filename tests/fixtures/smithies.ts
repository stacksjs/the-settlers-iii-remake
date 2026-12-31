import { createSession, describeMap, GOLD_ENGINEERING, type RulesProfile } from '@stacksjs/ts-game-engine/simulation'

export function smithies(rules: RulesProfile = GOLD_ENGINEERING, supplied = true, civilization = 'roman') {
  const map = describeMap(rules, { width: 96, height: 96, seed: 23, base: 'grass', features: [] })
  const settlers = Array.from({ length: 20 }, (_, i) => ({ profession: 'carrier', x: 33 + i, y: 49 }))
  settlers.push({ profession: 'toolsmith', x: 33, y: 43 }, { profession: 'weaponsmith', x: 49, y: 43 })
  const buildings = [{ type: 'castle', x: 40, y: 40 }, { type: 'toolsmith', x: 30, y: 42 }, { type: 'weaponsmith', x: 52, y: 42 }]
  const toolWeights = { hammer: 0, shovel: 0, axe: 1, saw: 1, pickaxe: 0, scythe: 0, fishingrod: 0, sword: 1, spear: 1, bow: 0 }
  return createSession({
    rules, map, seed: 23,
    players: [{ name: 'River forge', civilization, start: { x: 40, y: 40 }, settings: { toolWeights }, scenario: { buildings, settlers } }],
    piles: supplied ? [33, 49].flatMap(x => [{ good: 'iron', x, y: 45, amount: 8 }, { good: 'coal', x, y: 46, amount: 8 }]) : [],
  })
}
