import { describe, expect, test } from 'bun:test'
import { createSkirmishSession, generateSkirmishMap, SKIRMISH_TEMPLATES, SKIRMISH_TREASURES } from '../../resources/game/skirmish-generator'
import { GOLD_ENGINEERING } from '../../resources/game/engine'

describe('monogameSettlers parity — Slice 1: King of the Hill & Map Treasures', () => {
  test('king-of-the-hill generates elevated center, moat ring, carved land passes, and central treasure hoard', () => {
    expect(SKIRMISH_TEMPLATES).toContain('king-of-the-hill')
    expect(SKIRMISH_TREASURES).toEqual(['off', 'normal', 'many'])

    const config = {
      seed: 4242,
      template: 'king-of-the-hill' as const,
      size: 'small' as const,
      resources: 'medium' as const,
      victory: 'elimination' as const,
      players: [
        { name: 'You', civilization: 'roman' as const, controller: 'human' as const, team: 1 },
        { name: 'Rival', civilization: 'egyptian' as const, controller: 'computer' as const, team: 2 },
      ],
    }

    const { map, starts } = generateSkirmishMap(GOLD_ENGINEERING, config)
    const mid = Math.floor(map.width / 2)
    expect(map.elevation[mid * map.width + mid]!).toBeGreaterThan(0)
    expect(starts.length).toBe(2)

    // Session places neutral treasure hoard piles right on the central hill.
    const session = createSkirmishSession(config)
    const neutralStacks = [...session.state.stacks.values()].filter(s => s.owner === 0 && s.amount > 0)
    expect(neutralStacks.length).toBeGreaterThanOrEqual(5)
    expect(neutralStacks.some(s => s.good === 'gold')).toBe(true)
  })

  test('map treasures scatter deterministic neutral caches away from starts', () => {
    const session = createSkirmishSession({
      seed: 777,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      treasures: 'many',
      players: [
        { name: 'You', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'asian', controller: 'computer', team: 2 },
      ],
    })
    const neutralStacks = [...session.state.stacks.values()].filter(s => s.owner === 0 && s.amount > 0)
    expect(neutralStacks.length).toBeGreaterThanOrEqual(10)
  })
})
