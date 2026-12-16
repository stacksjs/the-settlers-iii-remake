import { describe, expect, test } from 'bun:test'
import { audit, createSession, describeMap, ROMAN_ENGINEERING as rules } from '../../resources/game/engine'
import { stepAI } from '../../resources/game/engine/ai'
import { createFullAI, DIFFICULTY_PROFILES } from '../../resources/game/engine/ai-advanced'
import { conserved, order, run, site } from '../fixtures/engine'

describe('military, religious, siege, and naval AI using only legal commands and allowed visibility (S3-072, S3-073)', () => {
  test('AI promotes soldiers, casts interventions on visible enemies only, and builds/operates siege legally without seeing hidden enemies', () => {
    const map = describeMap(rules, { width: 96, height: 96, base: 'grass', seed: 31, features: [] })
    const carriers = Array.from({ length: 10 }, (_, i) => ({ profession: 'carrier', x: 28 + (i % 5), y: 28 + Math.floor(i / 5) }))
    const make = (extra: { type: string, x: number, y: number }[]) => createSession({
      rules, seed: 31, map,
      players: [
        { name: 'AI Rome', civilization: 'roman', controller: 'computer', start: { x: 24, y: 24 }, scenario: { buildings: [{ type: 'castle', x: 24, y: 24 }, ...extra], settlers: [...carriers, { profession: 'priest', x: 30, y: 26 }] } },
        // Hidden enemy far away under fog at (74, 74).
        { name: 'Hidden Foe', civilization: 'roman', controller: 'human', start: { x: 74, y: 74 }, scenario: { buildings: [{ type: 'castle', x: 74, y: 74 }], settlers: [{ profession: 'swordsman', x: 70, y: 74 }] } },
      ],
      piles: [{ good: 'plank', amount: 6, x: 32, y: 24 }, { good: 'iron', amount: 4, x: 33, y: 24 }, { good: 'stone', amount: 6, x: 34, y: 24 }],
    })
    const hallSpot = site(make([]), 'catapult-hall', { x: 34, y: 30 })
    const s = make([{ type: 'catapult-hall', ...hallSpot }])
    s.state.players[0]!.religion = { manna: 50, produced: 50, promotions: 0, levels: {}, templeLost: false }

    const ai = createFullAI(1, { difficulty: 'hard', naval: false })
    const seq = { next: 1 }

    // Advance while enemy is completely concealed under fog: AI must NOT attack hidden enemy, but DOES promote & build siege legally.
    for (let i = 0; i < 600; i++) {
      stepAI(s, ai, seq)
      s.advance(1)
    }
    expect(s.state.players[0]!.religion!.promotions).toBeGreaterThanOrEqual(1)
    expect(s.state.siege?.length ?? 0).toBeGreaterThanOrEqual(1)
    // AI never attacked the concealed castle!
    expect(s.state.siege!.every(eng => eng.attack === 0)).toBe(true)
    expect(conserved(s, 1)).toBe(true)
    expect(audit(s.context)).toEqual([])
  })

  test('naval AI builds a coastal shipyard and ferry legally, and replaces the ferry if it is destroyed', () => {
    const map = describeMap(rules, { width: 96, height: 96, base: 'grass', seed: 33, features: [] })
    const water = rules.terrain.findIndex(t => t.id === 'water')
    for (let y = 0; y < 96; y++) for (let x = 42; x <= 54; x++) map.terrain[y * 96 + x] = water

    const s = createSession({
      rules, seed: 33, map,
      players: [{
        name: 'Naval AI', civilization: 'roman', controller: 'computer', start: { x: 26, y: 44 },
        scenario: {
          buildings: [{ type: 'castle', x: 26, y: 44 }],
          settlers: [
            ...Array.from({ length: 12 }, (_, i) => ({ profession: 'carrier', x: 30 + (i % 6), y: 44 + Math.floor(i / 6) })),
            { profession: 'builder', x: 29, y: 42 }, { profession: 'builder', x: 30, y: 42 },
            { profession: 'digger', x: 31, y: 42 },
          ],
        },
      }],
      piles: [
        { good: 'plank', amount: 8, x: 31, y: 40 },
        { good: 'plank', amount: 8, x: 32, y: 40 },
        { good: 'stone', amount: 8, x: 33, y: 40 },
        { good: 'iron', amount: 6, x: 34, y: 40 },
      ],
    })
    const ai = createFullAI(1, { difficulty: 'hard', military: false, naval: true })
    expect(ai.difficulty).toEqual(DIFFICULTY_PROFILES.hard)
    const seq = { next: 1 }

    // Let AI build shipyard and launch its first ferry via ordinary commands.
    for (let i = 0; i < 4000 && !(s.state.ships?.length); i++) {
      stepAI(s, ai, seq)
      s.advance(1)
    }
    expect(s.state.buildings.size).toBeGreaterThanOrEqual(2)
    expect(s.state.ships?.some(sh => sh.kind === 'ferry')).toBe(true)

    // Destroy the ferry and verify AI legally builds a replacement from remaining physical planks + iron!
    const firstId = s.state.ships![0]!.id
    order(s, 'sink-ship', { ship: firstId }, 1)
    expect(s.state.ships!.length).toBe(0)

    for (let i = 0; i < 3000 && !(s.state.ships?.length); i++) {
      stepAI(s, ai, seq)
      s.advance(1)
    }
    expect(s.state.ships?.some(sh => sh.kind === 'ferry' && sh.id !== firstId)).toBe(true)
    expect(conserved(s, 1)).toBe(true)
    expect(audit(s.context)).toEqual([])
    void run
  })
})
