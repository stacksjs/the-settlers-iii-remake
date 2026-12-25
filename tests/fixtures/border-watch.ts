import { anchors, session } from './engine'

/** Two enemy scouts on our land, one behind the fog and a disguised thief. */
export function borderWatch() {
  return session({
    players: [
      { name: 'West', civilization: 'roman', start: anchors.castle, scenario: { buildings: [{ type: 'castle', ...anchors.castle }], settlers: [] } },
      {
        name: 'East', civilization: 'roman', start: { x: 82, y: 82 }, controller: 'computer',
        scenario: {
          buildings: [{ type: 'castle', x: 82, y: 82 }],
          settlers: [
            { profession: 'swordsman', ...anchors.west },
            { profession: 'bowman', ...anchors.east },
            { profession: 'swordsman', x: 87, y: 83 },
            { profession: 'thief', x: 35, y: 38 },
          ],
        },
      },
    ],
  })
}
