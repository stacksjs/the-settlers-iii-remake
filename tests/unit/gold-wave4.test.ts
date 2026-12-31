import { describe, expect, test } from 'bun:test'
import { AudioScheduler, RecordingAudioBackend, spatializeTile } from '@stacksjs/ts-game-engine/audio/audio-scheduler'
import { CODEX_CHAINS, CODEX_SPELLS, filterCodex } from '../../resources/game/codex'
import { createSession, describeMap, ROMAN_ENGINEERING } from '@stacksjs/ts-game-engine/simulation'
import { createNativeSettlement } from '../../resources/game/native-surface'
import { advancePatrols, findDepletedMines, findWoundedFieldSoldiers, formatClock, truceRemainingSeconds } from '@stacksjs/ts-game-engine/command/tactics'
import { cameraShakeOffset, createVfxPool, supplyChainLinks } from '@stacksjs/ts-game-engine/rendering/vfx'

describe('gold wave 4: spatial audio, native surface gestures, VFX pool, tactics, and Codex', () => {
  test('computes 2D stereo panning, distance rolloff, weather ambience, UI sounds, and spell cues', () => {
    const left = spatializeTile(20 * 64 + 6, { center: { x: 20, y: 20 }, mapWidth: 64 })
    const right = spatializeTile(20 * 64 + 34, { center: { x: 20, y: 20 }, mapWidth: 64 })
    expect(left.pan).toBeLessThan(-0.2)
    expect(right.pan).toBeGreaterThan(0.2)
    expect(left.distance).toBeGreaterThan(0.2)

    const backend = new RecordingAudioBackend()
    const scheduler = new AudioScheduler(backend, { muted: false })
    const rain = scheduler.setWeather('rain', 10)
    expect(rain?.cue.id).toBe('weather.rain')
    const dusk = scheduler.setWeather('dusk', 20)
    expect(dusk?.cue.id).toBe('weather.dusk')
    expect(rain?.stopped).toBe(true)

    const flare = scheduler.playUi('flare', 30, 0.5)
    expect(flare?.cue.id).toBe('sfx.ui-flare')
    expect(flare?.cue.pan).toBe(0.5)

    const freeze = scheduler.playSpell('gorgon-freeze', 40, -0.4)
    expect(freeze?.cue.id).toBe('sfx.spell-freeze')
    const curse = scheduler.playSpell('curse-of-set', 50, 0.3)
    expect(curse?.cue.id).toBe('sfx.spell-curse')
    const bless = scheduler.playSpell('divine-heal', 60, 0)
    expect(bless?.cue.id).toBe('sfx.spell-bless')

    scheduler.dispose()
  })

  test('supports pan/zoom, tap-to-inspect/place, native audio controls, and save slots in createNativeSettlement', async () => {
    const ctrl = createNativeSettlement({ presetId: 'roman-heartland' })
    try {
      const before = ctrl.snapshot()
      expect(before.cameraZoom).toBe(1)
      expect(before.soundEnabled).toBe(false)

      const zoomed = ctrl.zoomCamera(2)
      expect(zoomed.cameraZoom).toBe(2)

      const panned = ctrl.panCamera(0.2, -0.1)
      expect(panned.cameraX).not.toBe(before.cameraX)

      const inspected = ctrl.tapSurface(0.5, 0.5)
      expect(inspected.cursorX).not.toBeNull()
      expect(inspected.inspectedTile.length).toBeGreaterThan(4)

      ctrl.setTool('woodcutter')
      const placed = ctrl.tapSurface(0.55, 0.52)
      expect(placed.buildings).toBeGreaterThanOrEqual(before.buildings)

      const withAudio = await ctrl.toggleSound()
      expect(withAudio.soundEnabled).toBe(true)
      const vol = ctrl.setAudioVolume('music', 75)
      expect(vol.musicVolume).toBe(75)

      ctrl.advance(5)
      const saved = ctrl.saveSlot('test-slot')
      expect(saved.savedSlots).toContain('test-slot')
      const savedTick = saved.tick

      ctrl.advance(10)
      expect(ctrl.snapshot().tick).toBe(savedTick + 10)
      const loaded = ctrl.loadSlot('test-slot')
      expect(loaded.tick).toBe(savedTick)
    }
    finally {
      ctrl.dispose()
    }
  })

  test('updates zero-GC VFX particle pool, respects reduceMotion on shake, and resolves supply-chain links', () => {
    const pool = createVfxPool(64)
    pool.burst('spark', 100, 80, 12)
    pool.burst('spell-freeze', 120, 90, 8)
    pool.addShake(3.5)
    expect(pool.activeCount).toBe(20)
    expect(cameraShakeOffset(pool.shake, 100, true)).toEqual({ x: 0, y: 0 })
    const liveShake = cameraShakeOffset(pool.shake, 100, false)
    expect(Math.abs(liveShake.x) + Math.abs(liveShake.y)).toBeGreaterThan(0)

    pool.step(0.1)
    expect(pool.shake).toBeLessThan(3.5)
    for (let i = 0; i < 30; i++) pool.step(0.1)
    expect(pool.activeCount).toBe(0)

    const map = describeMap(ROMAN_ENGINEERING, { width: 48, height: 48, base: 'grass', seed: 11, features: [] })
    const session = createSession({ rules: ROMAN_ENGINEERING, map, seed: 11, players: [{ name: 'Rome', civilization: 'roman', start: { x: 24, y: 24 } }] })
    try {
      session.state.buildings.set(9001, {
        id: 9001, owner: 1, type: 'woodcutter', x: 20, y: 20, phase: 'active', workArea: { x: 20, y: 20 },
        workers: [], builders: [], diggers: [], incoming: [], outgoing: [], stored: {}, delivered: {}, progress: 1,
        suspended: false, cycle: 0, stock: {},
      } as any)
      session.state.buildings.set(9002, {
        id: 9002, owner: 1, type: 'sawmill', x: 23, y: 21, phase: 'active', workArea: { x: 23, y: 21 },
        workers: [], builders: [], diggers: [], incoming: [], outgoing: [], stored: {}, delivered: {}, progress: 1,
        suspended: false, cycle: 0, stock: {},
      } as any)
      const links = supplyChainLinks(session, 1, 9002)
      expect(links.some(l => l.direction === 'upstream' && l.label === 'logs')).toBe(true)
    }
    finally {
      session.dispose()
    }
  })

  test('detects depleted mines, wounded field soldiers, A↔B patrols, truce timers, and Settlers Codex entries', () => {
    expect(truceRemainingSeconds(15, 0, 10)).toBe(900)
    expect(truceRemainingSeconds(15, 600, 10)).toBe(840)
    expect(truceRemainingSeconds(15, 10000, 10)).toBe(0)
    expect(formatClock(845)).toBe('14:05')

    expect(CODEX_SPELLS.length).toBe(32)
    expect(CODEX_CHAINS.length).toBeGreaterThanOrEqual(10)
    expect(filterCodex('jupiter').spells.length).toBe(8)
    expect(filterCodex('mead').chains.some(c => c.id === 'amazon-mead')).toBe(true)

    const map = describeMap(ROMAN_ENGINEERING, { width: 48, height: 48, base: 'grass', seed: 12, features: [] })
    const session = createSession({ rules: ROMAN_ENGINEERING, map, seed: 12, players: [{ name: 'Rome', civilization: 'roman', start: { x: 24, y: 24 } }] })
    try {
      session.state.buildings.set(9101, {
        id: 9101, owner: 1, type: 'coal-mine', x: 14, y: 14, phase: 'active', workArea: { x: 14, y: 14 },
        workers: [], builders: [], diggers: [], incoming: [], outgoing: [], stored: {}, delivered: {}, progress: 1,
        suspended: false, cycle: 0, stock: {},
      } as any)
      const dry = findDepletedMines(session, 1)
      expect(dry.some(m => m.buildingId === 9101)).toBe(true)

      // No staffed healer -> no auto-heal dispatches yet
      expect(findWoundedFieldSoldiers(session, 1)).toEqual([])

      // Patrol loop flips waypoint once squad arrives at B
      const firstSoldier = [...session.state.settlers.values()].find(s => s.owner === 1 && s.soldier && !s.inside)
      if (firstSoldier) {
        const patrols = [{ soldierIds: [firstSoldier.id], a: { x: 10, y: 10 }, b: { x: firstSoldier.x, y: firstSoldier.y }, headingToB: true }]
        const dispatches = advancePatrols(session, 1, patrols)
        expect(dispatches.length).toBe(1)
        expect(dispatches[0]!.to).toEqual({ x: 10, y: 10 })
        expect(patrols[0]!.headingToB).toBe(false)
      }
    }
    finally {
      session.dispose()
    }
  })
})
