import { describeMap } from '@stacksjs/ts-game-engine/simulation'
import { anchors, order, rules, session } from './engine'

/** A pair of swordsmen east of the castle, and a lone bowman to the west. */
export function fieldOrders() {
  const s = session({
    map: describeMap(rules, { width: 96, height: 96, base: 'grass', seed: 5, features: [] }),
    players: [{ name: 'Rome', civilization: 'roman', start: anchors.castle, scenario: {
      buildings: [{ type: 'castle', ...anchors.castle }],
      settlers: [
        { profession: 'swordsman', x: 47, y: 45 },
        { profession: 'swordsman', x: 48, y: 45 },
        { profession: 'bowman', x: 36, y: 45 },
      ],
    } }],
  })
  const soldiers = [...s.state.settlers.values()]
  for (const unit of soldiers) order(s, 'move-soldiers', { soldiers: [unit.id], x: unit.x, y: unit.y })
  // Let each spawned soldier complete its initial step back onto its anchor tile so order settles to -2 before saving.
  for (let i = 0; i < 64 && soldiers.some(u => u.soldier!.order !== -2); i++) s.advance(1)
  return { s, swords: soldiers.filter(u => u.profession === 'swordsman').map(u => u.id), bow: soldiers.find(u => u.profession === 'bowman')!.id }
}
