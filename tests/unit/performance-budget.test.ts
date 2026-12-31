import { describe, expect, test } from 'bun:test'
import { projectSeat } from '../../app/Multiplayer/SeatView'
import { createFullAI } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { stepAI } from '@stacksjs/ts-game-engine/simulation'
import { audit } from '@stacksjs/ts-game-engine/simulation/audit'
import { restore, save } from '@stacksjs/ts-game-engine/simulation/save'
import { scene } from '@stacksjs/ts-game-engine/rendering/scene'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

describe('large-world simulation, checksum, scene culling, and save performance budgets (S3-104)', () => {
  test('160x160 4-player skirmish meets bounded simulation tick, incremental checksum, scene projection, and save/restore budgets', () => {
    const bootStart = performance.now()
    const session = createSkirmishSession({
      seed: 4242,
      template: 'continent',
      size: 'large', // 160x160 = 25,600 tiles
      resources: 'high',
      victory: 'elimination',
      players: [
        { name: 'Romans', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Egyptians', civilization: 'egyptian', controller: 'computer', team: 2 },
        { name: 'Asians', civilization: 'asian', controller: 'computer', team: 2 },
        { name: 'Amazons', civilization: 'amazon', controller: 'computer', team: 1 },
      ],
    })
    const bootMs = performance.now() - bootStart
    expect(session.state.map.width).toBe(160)
    expect(session.state.map.height).toBe(160)
    expect(bootMs).toBeLessThan(2000)

    // Measure 60 simulation ticks (3 full game seconds at 20 TPS).
    const simStart = performance.now()
    session.advance(60)
    const simMs = performance.now() - simStart
    const avgTickMs = simMs / 60
    expect(avgTickMs).toBeLessThan(25)

    // Incremental checksum after initial warm-up should be fast.
    session.checksum()
    session.advance(1)
    const hashStart = performance.now()
    const digest = session.checksum()
    const hashMs = performance.now() - hashStart
    expect(digest.length).toBeGreaterThanOrEqual(8)
    expect(hashMs).toBeLessThan(40)

    // Viewport-culled scene projection (typical 40-row viewport).
    const sceneStart = performance.now()
    const items = scene(session, { player: 1, rows: [20, 60], columns: () => [20, 70] })
    const sceneMs = performance.now() - sceneStart
    expect(items.length).toBeGreaterThan(0)
    expect(sceneMs).toBeLessThan(35)

    // Save and restore round-trip on 160x160 world.
    const saveStart = performance.now()
    const envelope = save(session)
    const restored = restore(envelope, session.rules)
    const saveRestoreMs = performance.now() - saveStart
    expect(restored.checksum()).toBe(digest)
    expect(saveRestoreMs).toBeLessThan(1200)
    expect(audit(restored.context)).toEqual([])

    session.dispose()
    restored.dispose()
  })

  test('active 160x160 4-player skirmish with live AI pathfinding, construction, and seat projection stays within tight budgets', () => {
    const session = createSkirmishSession({
      seed: 9001,
      template: 'continent',
      size: 'large',
      resources: 'high',
      army: 'patrol',
      victory: 'elimination',
      players: [
        { name: 'Romans', civilization: 'roman', controller: 'computer', team: 1 },
        { name: 'Egyptians', civilization: 'egyptian', controller: 'computer', team: 2 },
        { name: 'Asians', civilization: 'asian', controller: 'computer', team: 3 },
        { name: 'Amazons', civilization: 'amazon', controller: 'computer', team: 4 },
      ],
    })
    const ais = [1, 2, 3, 4].map(p => ({ ai: createFullAI(p, { difficulty: 'normal' }), seq: { next: 1 } }))
    const ticks = 240
    const activeStart = performance.now()
    for (let t = 0; t < ticks; t++) {
      for (const bot of ais) stepAI(session, bot.ai, bot.seq)
      session.advance(1)
    }
    const aiOrders = ais.reduce((sum, bot) => sum + (bot.seq.next - 1), 0)
    const activeMs = performance.now() - activeStart
    const avgActiveTickMs = activeMs / ticks
    // Confirm the world was genuinely active (buildings queued, settlers moving).
    expect(aiOrders).toBeGreaterThan(0)
    expect(session.state.buildings.size).toBeGreaterThan(4)
    expect(avgActiveTickMs).toBeLessThan(25)

    // Multiplayer fog-of-war seat projection budget on active 160x160 world.
    const seatStart = performance.now()
    const projected = projectSeat(session, 1, [])
    const seatMs = performance.now() - seatStart
    expect(projected.land.length).toBeGreaterThan(0)
    expect(seatMs).toBeLessThan(40)

    // Viewport-culled scene projection on active world.
    const sceneStart = performance.now()
    const items = scene(session, { player: 1, rows: [10, 50], columns: () => [10, 60] })
    const sceneMs = performance.now() - sceneStart
    expect(items.length).toBeGreaterThan(0)
    expect(sceneMs).toBeLessThan(35)

    expect(audit(session.context)).toEqual([])
    session.dispose()
  })
})
