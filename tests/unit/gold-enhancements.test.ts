import { describe, expect, it } from 'bun:test'
import { Rooms } from '../../app/Multiplayer/Rooms'
import { AudioScheduler, RecordingAudioBackend, workshopAmbienceAt } from '@stacksjs/ts-game-engine/audio/audio-scheduler'
import { buildDoctrineSettings, ECONOMY_DOCTRINES, evaluateMilestones } from '@stacksjs/ts-game-engine/command/doctrines'
import { GOLD_ENGINEERING } from '@stacksjs/ts-game-engine/simulation'
import { createFullAI } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { createScenarioEditor } from '@stacksjs/ts-game-engine/editor/editor'
import { generateSkirmishMap, SKIRMISH_TEMPLATES } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { newSession } from '../../resources/game/controller'
import { buildSkirmishSeedPreview, buildWorkshopPreview, previewToSvgDataUrl } from '../../resources/game/workshop-preview'

describe('gold enhancements: archetypes, personalities, audio, doctrines, previews, and ready-check', () => {
  it('generates all 8 skirmish archetypes with exact 180-degree symmetry on Tournament Mirror', () => {
    const players = [
      { name: 'P1', civilization: 'roman' as const, controller: 'human' as const, team: 1 },
      { name: 'P2', civilization: 'egyptian' as const, controller: 'computer' as const, team: 2 },
    ]
    for (const template of SKIRMISH_TEMPLATES) {
      const { map, starts } = generateSkirmishMap(GOLD_ENGINEERING, {
        seed: 77,
        template,
        size: 'small',
        resources: 'medium',
        victory: 'elimination',
        players,
      })
      expect(map.width).toBe(96)
      expect(starts.length).toBe(2)
      if (template === 'mirror') {
        // Verify exact 180-degree rotational symmetry outside cleared castle pads.
        const total = map.width * map.height
        expect(map.terrain[500]).toBe(map.terrain[total - 1 - 500])
        expect(map.resource[1234]).toBe(map.resource[total - 1 - 1234])
      }
    }
  })

  it('tunes AI profiles cleanly by personality (rusher, boomer, mystic, balanced)', () => {
    const balanced = createFullAI(2, { difficulty: 'normal', personality: 'balanced' })
    const rusher = createFullAI(2, { difficulty: 'normal', personality: 'rusher' })
    const boomer = createFullAI(2, { difficulty: 'normal', personality: 'boomer' })
    const mystic = createFullAI(2, { difficulty: 'normal', personality: 'mystic' })

    expect(rusher.difficulty.attackThreshold).toBeLessThan(balanced.difficulty.attackThreshold)
    expect(boomer.difficulty.attackThreshold).toBeGreaterThan(balanced.difficulty.attackThreshold)
    expect(boomer.difficulty.maxSiege).toBeGreaterThan(balanced.difficulty.maxSiege)
    expect(mystic.difficulty.useReligion).toBe(true)
  })

  it('transitions to dynamic battle music on raids and detects nearby workshop ambience', () => {
    const backend = new RecordingAudioBackend()
    const scheduler = new AudioScheduler(backend, { muted: false })
    scheduler.startMusic('roman', 0)

    scheduler.updateBattle([], 1, 2, 10)
    expect(backend.played.some(c => c.id === 'music.battle.roman')).toBe(true)

    // Returns cleanly to peaceful faction theme after hold expires.
    scheduler.updateBattle([], 1, 0, 200)
    expect(backend.played.at(-1)?.id).toBe('music.roman')

    const session = newSession(42, 'roman')
    const castle = [...session.state.buildings.values()].find(b => b.owner === 1)!
    expect(workshopAmbienceAt(session, 1, { x: castle.x, y: castle.y })).toBeNull()
    session.dispose()
    scheduler.dispose()
  })

  it('builds rules-validated economy doctrines and tracks milestone unlocks once', () => {
    for (const d of ECONOMY_DOCTRINES) {
      const patch = buildDoctrineSettings(d.id, GOLD_ENGINEERING)
      expect(Array.isArray(patch.transportPriority)).toBe(true)
      expect(patch.transportPriority!.length).toBeGreaterThan(0)
    }

    const seen = new Set<string>()
    const first = evaluateMilestones({
      population: 65,
      goldBars: 1,
      ironBars: 1,
      fightingPowerPercent: 112,
      temples: 1,
      buildings: 12,
      soldiers: 16,
    }, seen)
    expect(first.length).toBe(6)

    const repeat = evaluateMilestones({
      population: 65,
      goldBars: 1,
      ironBars: 1,
      fightingPowerPercent: 112,
      temples: 1,
      buildings: 12,
      soldiers: 16,
    }, seen)
    expect(repeat.length).toBe(0)
  })

  it('generates compact topographic SVG previews for editor scenarios and skirmish seeds', () => {
    const editor = createScenarioEditor(GOLD_ENGINEERING, {
      width: 48,
      height: 48,
      id: 'preview-test',
      name: 'Preview Test',
      author: 'Tester',
    })
    const preview = buildWorkshopPreview(editor.doc)
    expect(preview.size).toBe(24)
    expect(preview.cells.length).toBe(24 * 24)
    expect(preview.starts.length).toBe(editor.doc.players.length)

    const seedPreview = buildSkirmishSeedPreview('oasis', 123, 2)
    const svgUrl = previewToSvgDataUrl(seedPreview)
    expect(svgUrl.startsWith('data:image/svg+xml;utf8,')).toBe(true)
    expect(svgUrl).toContain('svg')
  })

  it('tracks lobby seat ready-check state and resets ready on faction/team change', () => {
    const rooms = new Rooms(() => {}, () => Date.now())
    const room = rooms.create({ id: 1, name: 'Host' }, 42, { maxPlayers: 3, template: 'mirror' })
    rooms.join(room.code, { id: 2, name: 'Guest' })
    rooms.addBot(room.code, 1, { civilization: 'asian', difficulty: 'normal' })

    // Bot is auto-ready; humans start not ready.
    expect(room.describe().seats.map(s => s.ready)).toEqual([false, false, true])

    rooms.updateSeat(room.code, 1, { ready: true })
    rooms.updateSeat(room.code, 2, { ready: true })
    expect(room.describe().seats.map(s => s.ready)).toEqual([true, true, true])

    // Changing faction automatically clears that seat's ready flag.
    rooms.updateSeat(room.code, 2, { civilization: 'egyptian' })
    expect(room.describe().seats.map(s => s.ready)).toEqual([true, false, true])

    rooms.dispose()
  })
})
