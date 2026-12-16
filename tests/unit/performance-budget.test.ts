import { describe, expect, test } from 'bun:test'
import { audit } from '../../resources/game/engine/audit'
import { restore, save } from '../../resources/game/engine/save'
import { scene } from '../../resources/game/scene'
import { createSkirmishSession } from '../../resources/game/skirmish-generator'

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
    expect(bootMs).toBeLessThan(3000)

    // Measure 60 simulation ticks (3 full game seconds at 20 TPS).
    const simStart = performance.now()
    session.advance(60)
    const simMs = performance.now() - simStart
    const avgTickMs = simMs / 60
    // Budget: keep per-tick simulation comfortably under 50ms even on 160x160 4-player worlds in JS.
    expect(avgTickMs).toBeLessThan(50)

    // Incremental checksum after initial warm-up should be fast.
    session.checksum()
    session.advance(1)
    const hashStart = performance.now()
    const digest = session.checksum()
    const hashMs = performance.now() - hashStart
    expect(digest.length).toBeGreaterThanOrEqual(8)
    expect(hashMs).toBeLessThan(150)

    // Viewport-culled scene projection (typical 40-row viewport).
    const sceneStart = performance.now()
    const items = scene(session, { player: 1, rows: [20, 60], columns: () => [20, 70] })
    const sceneMs = performance.now() - sceneStart
    expect(items.length).toBeGreaterThan(0)
    expect(sceneMs).toBeLessThan(100)

    // Save and restore round-trip on 160x160 world.
    const saveStart = performance.now()
    const envelope = save(session)
    const restored = restore(envelope, session.rules)
    const saveRestoreMs = performance.now() - saveStart
    expect(restored.checksum()).toBe(digest)
    expect(saveRestoreMs).toBeLessThan(2000)
    expect(audit(restored.context)).toEqual([])

    session.dispose()
    restored.dispose()
  })
})
