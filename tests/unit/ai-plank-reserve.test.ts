import { expect, test } from 'bun:test'
import { createSession, describeMap, economicAI, observe, ROMAN_ENGINEERING as rules } from '../../resources/game/engine'
import { PLANK_RESERVE } from '../../resources/game/engine/ai'

/** A castle and a charcoal maker on open grass, with the given number of planks lying free in piles of eight. */
function settlement(planks: number, sawmill = false) {
  const map = () => describeMap(rules, { width: 128, height: 96, seed: 9, base: 'grass', features: [] })
  const piles = Array.from({ length: Math.ceil(planks / 8) }, (_, i) => ({ good: 'plank', amount: Math.min(8, planks - i * 8), x: 36 + i * 2, y: 52 }))
  // The hut is larger than a woodcutter's: the first of these sites it fits on is used.
  for (const hut of [...(sawmill ? [] : [{ x: 31, y: 44 }]), { x: 47, y: 44 }, { x: 46, y: 34 }, { x: 32, y: 34 }, { x: 28, y: 40 }, { x: 50, y: 40 }]) {
    const s = createSession({ rules, map: map(), seed: 9, players: [
      { name: 'Rome', civilization: 'roman', start: { x: 40, y: 40 }, scenario: { buildings: [{ type: 'castle', x: 40, y: 40 }, { type: 'charcoal-maker', ...hut }, ...(sawmill ? [{ type: 'sawmill', x: 31, y: 44 }] : [])], settlers: [
        ...Array.from({ length: 12 }, (_, i) => ({ profession: 'carrier', x: 36 + i % 6, y: 47 + Math.floor(i / 6) })),
        { profession: 'charcoal-burner', x: hut.x + 1, y: hut.y + 3 },
      ] } },
    ], piles })
    if (!Object.keys(s.skipped).length) return s
  }
  throw new Error('no site for the charcoal maker')
}
const burner = (s: ReturnType<typeof settlement>) => [...s.state.buildings.values()].find(b => b.type === 'charcoal-maker')!
const pauses = (s: ReturnType<typeof settlement>) => economicAI(1).decide(observe(s, 1)).filter(c => c.type === 'suspend').map(c => [c.building, c.suspended])

test('a computer player stands its charcoal maker down while few planks are free (S3-071)', () => {
  const s = settlement(PLANK_RESERVE - 2)
  expect(burner(s).phase).toBe('active')
  expect(pauses(s)).toEqual([[burner(s).id, true]])
  // The order is the ordinary one a player gives, and the engine accepts it.
  s.enqueue({ type: 'suspend', building: burner(s).id, suspended: true, tick: s.state.tick, player: 1, seq: 1 })
  s.advance(1)
  expect(burner(s).suspended).toBe(true)
  // Stood down, it is not ordered again.
  expect(pauses(s)).toEqual([])
})

test('it leaves the charcoal maker working while planks are in stock', () => {
  const s = settlement(PLANK_RESERVE + 6)
  expect(pauses(s)).toEqual([])
})

test('it sets the charcoal maker to work again only once twice the reserve is free', () => {
  const between = settlement(PLANK_RESERVE + 6)
  burner(between).suspended = true
  expect(pauses(between)).toEqual([])
  const stocked = settlement(PLANK_RESERVE * 2 + 4)
  burner(stocked).suspended = true
  expect(pauses(stocked)).toEqual([[burner(stocked).id, false]])
})

test('it sets the charcoal maker to work when the sawmill has planks nobody takes', () => {
  // Few planks are free, but the sawmill's doorstep is full: nothing else wants them, and holding the hut back
  // would leave the sawmill and every woodcutter standing.
  const s = settlement(PLANK_RESERVE - 2, true)
  const mill = [...s.state.buildings.values()].find(b => b.type === 'sawmill')!
  mill.shortage = 'output-full'
  expect(pauses(s)).toEqual([])
  burner(s).suspended = true
  expect(pauses(s)).toEqual([[burner(s).id, false]])
})
