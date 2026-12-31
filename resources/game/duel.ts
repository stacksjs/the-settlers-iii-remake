import type { MissionDefinition, Session } from './engine'
import { createSession, DEFAULT_START, describeMap, findStart, generateMap, ROMAN_ENGINEERING } from './engine/runtime'
import { area } from './engine/geometry'
import { homelandFeatures } from './skirmish-generator'

const rules = ROMAN_ENGINEERING

export const DUEL_SIZE = 128
/** Both sides start with a small guard so a duel can be fought from the outset, as in the rival skirmish. */
const DUEL_GUARD: Record<string, number> = { swordsman: 4, bowman: 2 }

/**
 * Two-player elimination for an online match. The same rule as the rival
 * skirmish, stated for both seats: whoever still holds a castle or tower when
 * the other has none wins, and losing both at once is a draw.
 */
export const DUEL_MISSION: MissionDefinition = {
  id: 'duel-elimination-v1', version: 1,
  objectives: [
    { id: 'eliminate-east', player: 1, text: 'Capture every enemy castle and tower. Keep at least one of your own.' },
    { id: 'eliminate-west', player: 2, text: 'Capture every enemy castle and tower. Keep at least one of your own.' },
  ],
  triggers: [
    {
      id: 'both-defeated',
      when: { kind: 'all', of: [{ kind: 'player-defeated', player: 1 }, { kind: 'player-defeated', player: 2 }] },
      then: [{ kind: 'fail-objective', objective: 'eliminate-east' }, { kind: 'fail-objective', objective: 'eliminate-west' }, { kind: 'defeat', player: 1 }, { kind: 'defeat', player: 2 }],
    },
    {
      id: 'west-wins',
      when: { kind: 'all', of: [{ kind: 'player-defeated', player: 2 }, { kind: 'not', of: { kind: 'player-defeated', player: 1 } }] },
      then: [{ kind: 'complete-objective', objective: 'eliminate-east' }, { kind: 'fail-objective', objective: 'eliminate-west' }, { kind: 'victory', player: 1 }, { kind: 'defeat', player: 2 }],
    },
    {
      id: 'east-wins',
      when: { kind: 'all', of: [{ kind: 'player-defeated', player: 1 }, { kind: 'not', of: { kind: 'player-defeated', player: 2 } }] },
      then: [{ kind: 'complete-objective', objective: 'eliminate-west' }, { kind: 'fail-objective', objective: 'eliminate-east' }, { kind: 'victory', player: 2 }, { kind: 'defeat', player: 1 }],
    },
  ],
}

/** Version one retains the original generated starts for recorded fixtures.
 * New duels rotate one resource layout around two castles. The wilderness
 * between and around them still comes from the chosen landscape seed. */
export function duelSession(seed: number, version: 1 | 2 = 2): Session {
  const map = generateMap(rules, DUEL_SIZE, DUEL_SIZE, seed)
  const west = { x: 34, y: 64 }, east = { x: 94, y: 64 }
  if (version === 1) {
    const left = findStart(rules, map, west, 10), right = findStart(rules, map, east, 10)
    if (!left || !right || Math.abs(left.x - right.x) < 40) throw new Error('This landscape has no room for two settlements. Try another seed.')
    Object.assign(west, left)
    Object.assign(east, right)
  }
  else {
    const homeland = describeMap(rules, {
      width: DUEL_SIZE, height: DUEL_SIZE, base: 'grass', seed: 1,
      features: homelandFeatures(west, 1, 1, 'roman', 'elimination'),
    })
    // Keep the same number of harvestable trees on each side, even on
    // seed zero. Both castles have space for the two mine entrances.
    const middle = (west.y + east.y) * map.width + west.x + east.x
    for (const t of area(map, west, 24)) {
      for (const layer of ['terrain', 'elevation', 'object', 'objectAmount', 'resource', 'resourceAmount'] as const) {
        map[layer][t] = map[layer][middle - t] = homeland[layer][t]!
      }
    }
  }
  const settlers = { ...DEFAULT_START.settlers, ...DUEL_GUARD }
  return createSession({
    rules, map, seed, mission: DUEL_MISSION,
    players: [{ name: 'West', civilization: 'roman', start: west, settlers }, { name: 'East', civilization: 'roman', start: east, settlers }],
    content: { id: `duel-${DUEL_SIZE}-v${version}`, digest: `seed:${seed}` },
  })
}
