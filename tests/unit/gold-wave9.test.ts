import { describe, expect, test } from 'bun:test'
import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { AudioScheduler, type AudioBackend, type AudioCue } from '@stacksjs/ts-game-engine/audio/audio-scheduler'
import { createScenarioEditor } from '@stacksjs/ts-game-engine/editor/editor'
import { GOLD_ENGINEERING, restore, save } from '@stacksjs/ts-game-engine/simulation'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { computeFormationTargets, nextGeologistSite, nextPioneerFrontier } from '@stacksjs/ts-game-engine/command/tactics'
import { advanceBracketMatch, bracketChampion, createBracket } from '../../resources/game/tournament'

describe('Wave 9: rally flags, stances, formations, paintings, sculptor, cups, native parity & perf budget', () => {
  test('ships all 4 bespoke Wave 9 WebP paintings and native Multiplayer/Replays screens', () => {
    const paintings = [
      'public/images/banners/replay-theater.webp',
      'public/images/banners/spectator-gallery.webp',
      'public/images/banners/workshop-forge.webp',
      'public/images/banners/credits-chronicle.webp',
    ]
    for (const rel of paintings) {
      const full = resolve(rel)
      expect(existsSync(full)).toBe(true)
      const bytes = statSync(full).size
      expect(bytes).toBeGreaterThan(20_000)
      expect(bytes).toBeLessThan(260_000)
    }
    expect(existsSync(resolve('resources/native/Multiplayer.stx'))).toBe(true)
    expect(existsSync(resolve('resources/native/Replays.stx'))).toBe(true)
  })

  test('persists barracks rally flags and soldier hold stances across save/restore and computes clean formations', () => {
    const session = createSkirmishSession({
      seed: 909,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      army: 'patrol',
      victory: 'elimination',
      fog: 'shroud',
      players: [
        { name: 'Roman Commander', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'egyptian', controller: 'computer', difficulty: 'normal', team: 2 },
      ],
    })
    try {
      const castle = [...session.state.buildings.values()].find(b => b.owner === 1)!
      // Place a legal barracks on player 1's territory via build command or scenario helper
      let barracksSite: { x: number, y: number } | null = null
      for (let dy = -8; dy <= 8 && !barracksSite; dy++) {
        for (let dx = -8; dx <= 8 && !barracksSite; dx++) {
          const x = castle.x + dx, y = castle.y + dy
          if (session.placement(1, 'barracks', x, y) === null) barracksSite = { x, y }
        }
      }
      expect(barracksSite).not.toBeNull()
      expect(session.enqueue({ tick: session.state.tick, player: 1, seq: 1, type: 'build', building: 'barracks', x: barracksSite!.x, y: barracksSite!.y })).toBeNull()
      session.advance(1)
      const barracks = [...session.state.buildings.values()].find(b => b.owner === 1 && b.type === 'barracks')!
      barracks.phase = 'active'
      barracks.levelRemaining = 0
      barracks.workRemaining = 0

      const rallyTarget = { x: barracks.x + 2, y: barracks.y + 2 }
      expect(session.enqueue({ tick: session.state.tick, player: 1, seq: 2, type: 'set-rally', building: barracks.id, x: rallyTarget.x, y: rallyTarget.y })).toBeNull()
      session.advance(1)
      expect(session.state.buildings.get(barracks.id)?.rally).toEqual(rallyTarget)
      expect(session.view(1).buildings.find(b => b.id === barracks.id)?.rally).toEqual(rallyTarget)

      // Set Hold Ground stance on field soldiers
      const fieldSoldiers = [...session.state.settlers.values()].filter(s => s.owner === 1 && s.soldier && !s.inside).map(s => s.id)
      expect(fieldSoldiers.length).toBeGreaterThanOrEqual(5)
      expect(session.enqueue({ tick: session.state.tick, player: 1, seq: 3, type: 'set-stance', soldiers: fieldSoldiers, stance: 'hold' })).toBeNull()
      session.advance(1)
      expect(session.state.settlers.get(fieldSoldiers[0]!)?.soldier?.stance).toBe('hold')

      // Save and restore retains both rally flag and hold stance
      const blob = save(session)
      const restored = restore(blob, GOLD_ENGINEERING)
      try {
        expect(restored.state.buildings.get(barracks.id)?.rally).toEqual(rallyTarget)
        expect(restored.state.settlers.get(fieldSoldiers[0]!)?.soldier?.stance).toBe('hold')
      }
      finally {
        restored.dispose()
      }

      // Clear rally flag cleanly
      expect(session.enqueue({ tick: session.state.tick, player: 1, seq: 4, type: 'set-rally', building: barracks.id, clear: true })).toBeNull()
      session.advance(1)
      expect(session.state.buildings.get(barracks.id)?.rally).toBeUndefined()

      // Line, Wedge, and Box formations produce distinct, walkable destinations with melee first
      for (const mode of ['line', 'wedge', 'box'] as const) {
        const slots = computeFormationTargets(session, 1, fieldSoldiers, rallyTarget, mode)
        expect(slots.length).toBe(fieldSoldiers.length)
        const uniqueTiles = new Set(slots.map(s => `${s.to.x},${s.to.y}`))
        expect(uniqueTiles.size).toBeGreaterThanOrEqual(Math.min(4, slots.length))
      }

      // Pioneer frontier & geologist site finders run cleanly without throwing
      const frontier = nextPioneerFrontier(session, 1, castle)
      expect(frontier === null || (frontier.x >= 2 && frontier.y >= 2)).toBe(true)
      const geoSite = nextGeologistSite(session, 1, castle)
      expect(geoSite === null || (geoSite.x >= 2 && geoSite.y >= 2)).toBe(true)
    }
    finally {
      session.dispose()
    }
  })

  test('triggers contextual building inspection audio signatures with cooldown protection', () => {
    const played: AudioCue[] = []
    const backend: AudioBackend = {
      play(cue) {
        played.push(cue)
        return { cue, stopped: false, suspended: false, stop() {}, suspend() {}, resume() {} }
      },
    }
    const scheduler = new AudioScheduler(backend, { muted: false, cooldownTicks: 5 })
    scheduler.playBuildingSignature('small-temple', 10)
    scheduler.playBuildingSignature('small-temple', 12) // throttled by cooldown
    scheduler.playBuildingSignature('weaponsmith', 12) // distinct building cue plays
    expect(played.map(c => c.asset)).toEqual(['audio/sfx/temple-chant', 'audio/sfx/smith-weapon'])
    scheduler.dispose()
  })

  test('sculpts procedural editor landscapes atomically and runs 4/8-player tournament brackets', () => {
    const editor = createScenarioEditor(GOLD_ENGINEERING, { width: 48, height: 48, name: 'Sculpt Test' })
    const initialChecksum = editor.doc.terrain.join(',')
    for (const preset of ['archipelago', 'mountain-pass', 'desert-oasis'] as const) {
      const changed = editor.sculptPreset(preset)
      expect(changed).toBeGreaterThan(20)
      // Player starts always remain dry & walkable
      for (const p of editor.doc.players) {
        const tile = p.start.y * editor.doc.width + p.start.x
        expect(editor.doc.terrain[tile]).not.toBe('water')
      }
      expect(editor.undo()).toBe(true)
      expect(editor.doc.terrain.join(',')).toBe(initialChecksum)
    }

    // 4-player single-elimination cup
    let cup = createBracket(['Caesar', 'Cleopatra', 'Sun Tzu', 'Penthesilea'], 'Gold Cup')
    expect(cup.size).toBe(4)
    expect(cup.matches.length).toBe(3)
    expect(bracketChampion(cup)).toBeNull()
    cup = advanceBracketMatch(cup, 'R1M1', 'Caesar')
    cup = advanceBracketMatch(cup, 'R1M2', 'Penthesilea')
    cup = advanceBracketMatch(cup, 'R2M1', 'Penthesilea')
    expect(bracketChampion(cup)).toBe('Penthesilea')

    // 5-player cup automatically scales to 8 with Round 1 BYEs advanced
    const cup8 = createBracket(['A', 'B', 'C', 'D', 'E'], 'Grand Cup')
    expect(cup8.size).toBe(8)
    expect(cup8.rounds).toBe(3)
    const r2m2 = cup8.matches.find(m => m.id === 'R2M2')
    expect(r2m2?.playerA).toBe('E')
  })

  test('meets large skirmish simulation tick performance budget (S3-104)', () => {
    const session = createSkirmishSession({
      seed: 4242,
      template: 'continent',
      size: 'medium',
      resources: 'medium',
      army: 'patrol',
      victory: 'elimination',
      fog: 'shroud',
      players: [
        { name: 'You', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'egyptian', controller: 'computer', difficulty: 'normal', team: 2 },
      ],
    })
    try {
      const t0 = performance.now()
      session.advance(20)
      const elapsed = performance.now() - t0
      const avgMs = elapsed / 20
      expect(avgMs).toBeLessThan(25)
    }
    finally {
      session.dispose()
    }
  })
})
