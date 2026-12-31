import { createSession, describeMap, ROMAN_ENGINEERING } from '@stacksjs/ts-game-engine/simulation'
import { order, until } from './engine'

/** A patrol exchanges blows and pulls back. Both wounds come from combat. */
export function fieldHospital({ island = false, rules = ROMAN_ENGINEERING } = {}) {
  const map = describeMap(rules, { width: 96, height: 96, base: 'grass', seed: 47, features: [] })
  if (island) {
    const water = rules.terrain.findIndex(t => t.id === 'water')
    for (let y = 0; y < 96; y++) map.terrain.fill(water, y * 96 + 33, y * 96 + 37)
  }
  const s = createSession({ seed: 47, rules, map, players: [
    { name: 'West', civilization: 'roman', start: { x: 17, y: 33 }, scenario: {
      buildings: [{ type: 'castle', x: 17, y: 33 }, { type: 'healers-hut', x: 24, y: 51 }],
      settlers: [{ profession: 'healer', x: 28, y: 52 }, { profession: 'swordsman', x: 54, y: 55 }, { profession: 'pikeman', x: 23, y: 44 }],
    } },
    { name: 'East', controller: 'computer', civilization: 'roman', start: { x: 82, y: 55 }, scenario: {
      buildings: [{ type: 'castle', x: 82, y: 55 }], settlers: [{ profession: 'swordsman', x: 55, y: 55 }],
    } },
  ] })
  if (Object.keys(s.skipped).length) throw new Error(JSON.stringify(s.skipped))
  const hut = [...s.state.buildings.values()].find(b => b.type === 'healers-hut')!
  const patrol = [...s.state.settlers.values()].filter(p => p.profession === 'swordsman')
  const soldier = patrol[0]!, rival = patrol[1]!
  for (const p of patrol) {
    const error = s.enqueue({ type: 'move-soldiers', tick: 0, seq: 10, player: p.owner, soldiers: [p.id], x: p.x, y: p.y })
    if (error) throw new Error(error.reason)
  }
  until(s, () => soldier.soldier!.health < 100, 100)
  order(s, 'move-soldiers', { soldiers: [rival.id], x: 80, y: 55, mode: 'forced' }, 2)
  order(s, 'move-soldiers', { soldiers: [soldier.id], x: 48, y: 55, mode: 'forced' })
  until(s, () => soldier.soldier!.order === -2 && s.state.settlers.get(hut.worker)?.inside === hut.id, 500)
  return { s, hut, soldier, rival }
}
