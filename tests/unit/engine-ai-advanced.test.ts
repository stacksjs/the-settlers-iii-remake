import { describe, expect, test } from 'bun:test'
import { audit, createSession, describeMap, ROMAN_ENGINEERING as rules } from '@stacksjs/ts-game-engine/simulation'
import { stepAI } from '@stacksjs/ts-game-engine/simulation/ai'
import { createFullAI, DIFFICULTY_PROFILES } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { neighbours } from '@stacksjs/ts-game-engine/simulation/geometry'
import { CAMPAIGN_BY_SLOT } from '../../resources/game/campaigns'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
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

  test('with water between them, the computer player ferries a landing party across and takes an undefended castle', () => {
    // The map and opponent of the campaign's first island mission, played as an elimination match.
    const spec = CAMPAIGN_BY_SLOT.get('base-roman-03')!
    expect([spec.template, spec.opponents.length]).toEqual(['archipelago', 1])
    const s = createSkirmishSession({ seed: spec.seed, template: spec.template, size: spec.size, resources: spec.resources, victory: 'elimination', players: [
      { name: 'Player', civilization: spec.civilization, controller: 'human', team: 1 },
      { name: spec.opponents[0]!.name, civilization: spec.opponents[0]!.civilization, controller: 'computer', team: 2, difficulty: spec.opponents[0]!.difficulty },
    ] })
    const { map } = s.state, walkable = new Set(s.rules.terrain.flatMap((t, i) => t.walkable ? [i] : []))
    const castle = [...s.state.buildings.values()].find(b => b.owner === 1 && b.type === 'castle')!
    const island = new Set([...map.owner.keys()].filter(t => map.owner[t] === 1 && walkable.has(map.terrain[t]!))), open = [...island]
    while (open.length) for (const next of neighbours(map, open.pop()!)) if (!island.has(next) && walkable.has(map.terrain[next]!)) { island.add(next); open.push(next) }
    const rival = [...s.state.buildings.values()].find(b => b.owner === 2 && b.type === 'castle')!
    expect([...map.owner.keys()].some(t => map.owner[t] === 2 && island.has(t))).toBe(false)
    expect(castle.id).not.toBe(rival.id)

    const ai = createFullAI(2, { difficulty: spec.opponents[0]!.difficulty }), sequence = { next: 1 }
    const landed = () => [...s.state.settlers.values()].some(p => p.owner === 2 && p.soldier && !p.aboard && island.has(p.y * map.width + p.x))
    let landing = -1
    for (let i = 0; i < 60_000 && [...s.state.buildings.values()].some(b => b.owner === 1 && b.type === 'castle'); i++) {
      stepAI(s, ai, sequence); s.advance(1)
      if (landing < 0 && i % 20 === 0 && landed()) landing = s.state.tick
    }
    const ok = (type: string) => s.state.results.some(r => r.player === 2 && r.type === type && r.ok)
    // Only recent results are kept, so the ferry itself stands for the order that built it.
    expect(s.state.ships?.some(ship => ship.owner === 2 && ship.kind === 'ferry')).toBe(true)
    expect(['embark-ship', 'move-ship', 'disembark-ship', 'attack'].filter(type => !ok(type))).toEqual([])
    expect(landing).toBeGreaterThan(0)
    expect([...s.state.buildings.values()].some(b => b.owner === 1 && b.type === 'castle')).toBe(false)
    expect(s.state.results.filter(r => r.player === 2 && !r.ok && ['build-ship', 'embark-ship', 'move-ship', 'disembark-ship', 'move-soldiers', 'attack'].includes(r.type))).toEqual([])

    // The island it took is settled as well: pioneers cross behind the soldiers, planks are landed for them, and
    // what stands there is built by people who are there. Its home stays the island it started on.
    const military = new Set(s.rules.buildings.filter(b => b.military).map(b => b.id))
    const settled = () => [...s.state.buildings.values()].filter(b => b.owner === 2 && !military.has(b.type) && island.has(b.y * map.width + b.x))
    for (let i = 0; i < 6000 && !settled().some(b => b.phase === 'active'); i++) { stepAI(s, ai, sequence); s.advance(1) }
    expect(settled().filter(b => b.phase === 'active').length).toBe(1)
    expect(['woodcutter', 'storage']).toContain(settled().find(b => b.phase === 'active')!.type)
    expect([...s.state.settlers.values()].filter(p => p.owner === 2 && !p.soldier && !p.aboard && island.has(p.y * map.width + p.x)).length).toBeGreaterThanOrEqual(3)
    expect([...s.state.buildings.values()].filter(b => b.owner === 2 && b.type === 'castle').length).toBe(2)

    // The colony then grows from goods landed for each building, until it fells and saws its own wood.
    // A woodcutter that has felled the few trees in its reach is torn down again, so what stood is noted as it stands.
    const stood = new Set<string>()
    for (let i = 0; i < 16_000 && !stood.has('sawmill'); i++) {
      stepAI(s, ai, sequence); s.advance(1)
      if (i % 40 === 0) for (const b of settled()) if (b.phase === 'active') stood.add(b.type)
    }
    expect(['small-residence', 'woodcutter', 'sawmill'].filter(type => !stood.has(type))).toEqual([])
    expect(audit(s.context)).toEqual([])
  }, 400_000)
})
