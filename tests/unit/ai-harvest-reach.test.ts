import { expect, test } from 'bun:test'
import { createSession, describeMap, economicAI, observe, ROMAN_ENGINEERING as rules, stepAI } from '../../resources/game/engine'

/** A woodcutter on open grass, a stand of trees placed by the caller, and optionally a forester beside the stand. */
function settlement(trees: { x: number, y: number } | null, options: { forester?: { x: number, y: number } } = {}) {
  const map = describeMap(rules, { width: 128, height: 96, seed: 9, base: 'grass', features: trees ? [{ kind: 'object', id: 'tree', ...trees, radius: 2 }] : [] })
  const s = createSession({ rules, map, seed: 9, players: [
    { name: 'Rome', civilization: 'roman', start: { x: 40, y: 40 }, scenario: { buildings: [{ type: 'castle', x: 40, y: 40 }, { type: 'woodcutter', x: 30, y: 40 }, ...(options.forester ? [{ type: 'forester', ...options.forester }] : [])], settlers: [
      ...Array.from({ length: 12 }, (_, i) => ({ profession: 'carrier', x: 36 + i % 6, y: 47 + Math.floor(i / 6) })),
      { profession: 'woodcutter', x: 31, y: 43 },
      ...(options.forester ? [{ profession: 'forester', x: options.forester.x + 1, y: options.forester.y + 3 }] : []),
    ] } },
  ], piles: [{ good: 'axe', amount: 1, x: 38, y: 51 }] })
  expect(s.skipped).toEqual({})
  return s
}
const hut = (s: ReturnType<typeof settlement>) => [...s.state.buildings.values()].find(b => b.type === 'woodcutter')!
const turned = (s: ReturnType<typeof settlement>) => economicAI(1).decide(observe(s, 1)).filter(c => c.type === 'work-area')

test('a woodcutter with nothing in reach is turned toward the trees its forester has grown further off', () => {
  // The hut reaches 7 tiles; the stand is 12 away, inside the 21 a working area may be moved, and in the forester's 6.
  const s = settlement({ x: 20, y: 28 }, { forester: { x: 16, y: 23 } })
  s.advance(400)
  expect(hut(s).shortage).toBe('no-resources')
  expect(s.state.ledger[1]!.produced.log ?? 0).toBe(0)
  const orders = turned(s)
  expect(orders.length).toBe(1)
  expect(orders[0]).toMatchObject({ building: hut(s).id })
  const ai = economicAI(1), sequence = { next: 1 }
  for (let i = 0; i < 3000 && (s.state.ledger[1]!.produced.log ?? 0) === 0; i++) { stepAI(s, ai, sequence); s.advance(1) }
  expect(s.state.ledger[1]!.produced.log ?? 0).toBeGreaterThan(0)
  expect(ai.results).toEqual([])
  // Once trees stand in the working area it is left where it is.
  expect(turned(s)).toEqual([])
})

test('it is not turned without a forester, toward trees out of range, or toward trees no forester of its own grew', () => {
  const none = settlement({ x: 20, y: 28 }); none.advance(400)
  expect(hut(none).shortage).toBe('no-resources')
  expect(turned(none)).toEqual([])

  // On its own land and beside a forester, but 24 tiles from the hut: a working area moves 21 at most.
  const far = settlement({ x: 54, y: 52 }, { forester: { x: 58, y: 57 } }); far.advance(400)
  expect(far.state.map.owner[52 * 128 + 54]).toBe(1)
  expect(hut(far).shortage).toBe('no-resources')
  expect(turned(far)).toEqual([])

  // In range, but the forester stands elsewhere and did not grow them.
  const wild = settlement({ x: 20, y: 28 }, { forester: { x: 58, y: 57 } }); wild.advance(400)
  expect(hut(wild).shortage).toBe('no-resources')
  expect(turned(wild)).toEqual([])
})
