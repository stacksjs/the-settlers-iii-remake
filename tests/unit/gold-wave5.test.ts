import { afterAll, describe, expect, it } from 'bun:test'
import { createNativeSettlement } from '../../resources/game/native-surface'
import { createSkirmishSession, type SkirmishConfig } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { computePlayerScore } from '@stacksjs/ts-game-engine/simulation/mission'
import { GOLD_ENGINEERING, restore, save } from '@stacksjs/ts-game-engine/simulation'
import { AudioScheduler, RecordingAudioBackend } from '@stacksjs/ts-game-engine/audio/audio-scheduler'
import { COLORBLIND_PLAYER_PALETTE, isColorblindMode, paletteRGB, PLAYER_PALETTE, setColorblindMode } from '@stacksjs/ts-game-engine/rendering/player-colors'
import { DEFAULT_KEYBINDS, normalizeKey, readKeybinds, resetKeybinds, saveKeybinds } from '../../resources/game/keybinds'
import { analyzeMapBalance, createScenarioEditor } from '@stacksjs/ts-game-engine/editor/editor'
import { createEditorController } from '../../resources/game/editor-ui'
import { buildEloSparklinePoints } from '../../resources/game/social'
import { Rooms } from '../../app/Multiplayer/Rooms'
import { MatchmakingQueue } from '../../app/Multiplayer/Matchmaking'
import { addWorkshopComment, listWorkshopComments, publishWorkshopMap, resetWorkshopSchemaCache } from '../../app/Workshop/Store'
import { getPublicProfile, readEloHistory, recordRankedMatchResult, resetSocialSchemaCache } from '../../app/Social/Store'

describe('gold wave 5: native isometric, victory modes, fog, tribute, UX, editor, workshop, ELO & quickmatch', () => {
  afterAll(() => {
    setColorblindMode(false)
  })

  it('renders native Craft isometric frames, runs offline AI skirmishes, and supports military orders', () => {
    const surface = createNativeSettlement({ civilization: 'roman' })
    surface.setRenderStyle('isometric')
    expect(surface.snapshot().renderStyle).toBe('isometric')

    const frame = surface.paintFrame()
    expect(frame.width).toBe(192)
    expect(frame.height).toBe(144)
    expect(frame.pixels.length).toBe(192 * 144)

    surface.startSkirmish({ civilization: 'roman', opponentCiv: 'egyptian', difficulty: 'normal' })
    const snap = surface.snapshot()
    expect(snap.skirmishActive).toBe(true)
    expect(snap.soldiers).toBeGreaterThanOrEqual(7)

    surface.advance(40)
    const afterStep = surface.snapshot()
    expect(afterStep.tick).toBeGreaterThanOrEqual(40)

    const afterRecruit = surface.recruitSoldier('swordsman')
    expect(afterRecruit.tick).toBeGreaterThanOrEqual(40)
    const afterMarch = surface.marchArmy()
    expect(afterMarch.lastAction).toContain('Marched')
    surface.dispose()
  })

  it('supports Timed Score, Temple Supremacy, and Fog of War presets across save and restore', () => {
    const base: SkirmishConfig = {
      seed: 404,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      army: 'patrol',
      victory: 'temple-supremacy',
      fog: 'revealed',
      players: [
        { name: 'Romans', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Egyptians', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    }

    const templeSession = createSkirmishSession(base)
    const p1 = templeSession.state.players[0]!
    expect(p1.visible.every(v => v === 1)).toBe(true)
    expect(p1.explored.every(v => v === 1)).toBe(true)

    // Save/restore round-trip preserves full vision eyes and mission triggers
    const restored = restore(save(templeSession), [GOLD_ENGINEERING])
    restored.advance(20)
    expect(restored.state.players[0]!.visible.every(v => v === 1)).toBe(true)
    expect(restored.state.mission?.outcome['1']).toBe('playing')

    // Reaching 150 divine manna wins Temple Supremacy
    restored.state.players[0]!.religion = { manna: 150, produced: 150, promotions: 0, levels: {}, templeLost: false }
    restored.advance(20)
    expect(restored.state.mission?.outcome['1']).toBe('won')
    expect(restored.state.mission?.outcome['2']).toBe('lost')

    // Explored fog marks terrain explored while keeping distant tiles outside live sight
    const exploredSession = createSkirmishSession({ ...base, fog: 'explored', victory: 'timed-score', timeLimitMinutes: 1 })
    const expP1 = exploredSession.state.players[0]!
    expect(expP1.explored.every(v => v === 1)).toBe(true)
    expect(expP1.visible.some(v => v === 0)).toBe(true)

    // Timed Score awards victory at the deadline tick to the leading score player
    const score1 = computePlayerScore(exploredSession.state, 1)
    const score2 = computePlayerScore(exploredSession.state, 2)
    expect(score1).toBeGreaterThan(0)
    expect(score2).toBeGreaterThan(0)
    exploredSession.state.tick = 1200
    exploredSession.advance(20)
    expect(['won', 'lost']).toContain(exploredSession.state.mission?.outcome['1'] ?? 'playing')
  })

  it('transfers physical tribute between allies while strictly conserving goods and rejecting hostile tribute', () => {
    const session = createSkirmishSession({
      seed: 77,
      template: 'continent',
      size: 'small',
      resources: 'high',
      army: 'none',
      victory: 'elimination',
      players: [
        { name: 'P1', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'P2', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Enemy', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })

    const beforeP1 = session.view(1).goods.plank ?? 0
    const beforeP2 = session.view(2).goods.plank ?? 0
    expect(beforeP1).toBeGreaterThanOrEqual(8)

    // Hostile tribute is refused
    session.enqueue({ tick: 0, player: 1, seq: 1, type: 'send-tribute', target: 3, good: 'plank', amount: 8 })
    session.advance(1)
    expect(session.state.results.at(-1)?.ok).toBe(false)

    // Allied tribute physically transfers exact planks and updates ledgers
    session.enqueue({ tick: 1, player: 1, seq: 2, type: 'send-tribute', target: 2, good: 'plank', amount: 8 })
    session.advance(1)
    expect(session.state.results.at(-1)?.ok).toBe(true)
    expect(session.view(1).goods.plank ?? 0).toBe(beforeP1 - 8)
    expect(session.view(2).goods.plank ?? 0).toBe(beforeP2 + 8)
    expect(session.state.ledger[1]?.lost?.plank).toBe(8)
    expect(session.state.ledger[2]?.gained?.plank).toBe(8)
  })

  it('supports Okabe-Ito colorblind palette, Music Jukebox override, and customizable keybinds', () => {
    setColorblindMode(false)
    expect(isColorblindMode()).toBe(false)
    expect(paletteRGB(0)).toEqual(PLAYER_PALETTE[0]!)

    setColorblindMode(true)
    expect(isColorblindMode()).toBe(true)
    expect(paletteRGB(0)).toEqual(COLORBLIND_PLAYER_PALETTE[0]!)
    setColorblindMode(false)

    const backend = new RecordingAudioBackend()
    const scheduler = new AudioScheduler(backend)
    scheduler.startMusic('roman', 0)
    expect(scheduler.getMusicTrack()).toBe('auto')
    scheduler.setMusicTrack('amazon', 10)
    expect(scheduler.getMusicTrack()).toBe('amazon')
    expect(backend.played.at(-1)?.asset).toBe('audio/music/amazon-theme')
    scheduler.setMusicTrack('battle', 20)
    expect(backend.played.at(-1)?.asset).toBe('audio/music/battle-roman')
    scheduler.dispose()

    expect(normalizeKey('K')).toBe('k')
    expect(normalizeKey('Escape')).toBeNull()
    expect(readKeybinds().overlay).toBe(DEFAULT_KEYBINDS.overlay)
    const updated = saveKeybinds({ overlay: 'q' })
    expect(updated.overlay).toBe('q')
    expect(resetKeybinds().overlay).toBe('v')
  })

  it('analyzes map balance fairness and auto-beautifies terrain inside one undoable transaction', () => {
    const controller = createEditorController()
    controller.generate('mirror', 123, 2)
    const report = analyzeMapBalance(controller.doc)
    expect(report.seats.length).toBe(2)
    expect(['A+', 'A', 'B']).toContain(report.grade)
    controller.dispose()

    const editor = createScenarioEditor(GOLD_ENGINEERING, { width: 32, height: 32, name: 'Coast Test' })
    editor.paintTerrain(16, 16, 3, 'water')
    editor.sculptElevation(10, 10, 0, 8)
    const beforeTerrain = editor.doc.terrain.slice()
    const changed = editor.autoBeautifyTerrain()
    expect(changed).toBeGreaterThan(0)
    expect(editor.doc.terrain.includes('sand')).toBe(true)
    expect(editor.canUndo).toBe(true)
    editor.undo()
    expect(editor.doc.terrain).toEqual(beforeTerrain)
  })

  it('persists Workshop map comments, records ELO match history sparklines, and pairs Quick-Match 1v1 players', async () => {
    resetWorkshopSchemaCache()
    resetSocialSchemaCache()

    const wsEditor = createEditorController()
    wsEditor.generate('mirror', 99, 2)
    const doc = wsEditor.doc
    wsEditor.dispose()
    const published = await publishWorkshopMap({ id: 9101, name: 'Cartographer' }, {
      title: 'Wave 5 Mirror Test',
      description: 'Test scenario for comments',
      tags: '1v1, mirror',
      scenarioJson: JSON.stringify(doc),
    })
    const comment = await addWorkshopComment(published.id, { id: 9102, name: 'Tactician' }, 'Great central gold ridge for fast Roman rushes!')
    expect(comment.body).toContain('central gold ridge')
    const listed = listWorkshopComments(published.id)
    expect(listed.some(c => c.id === comment.id)).toBe(true)

    const res = recordRankedMatchResult(
      [{ id: 9201, name: 'Caesar' }],
      [{ id: 9202, name: 'Pharaoh' }],
      'Tournament Mirror',
    )
    expect(res.delta).toBeGreaterThan(0)
    const history = readEloHistory(9201)
    expect(history.length).toBeGreaterThan(0)
    expect(history[0]!.result).toBe('win')
    expect(history[0]!.delta).toBe(res.delta)
    const profile = getPublicProfile(String(9201), 9201)
    expect(profile.eloHistory.length).toBeGreaterThan(0)
    const points = buildEloSparklinePoints(profile.eloHistory, profile.eloRating)
    expect(points.split(' ').length).toBeGreaterThanOrEqual(2)

    // Quick-Match 1v1 pairs two commanders within ELO window into a Tournament Mirror room
    const testRooms = new Rooms(() => {})
    const queue = new MatchmakingQueue(testRooms)
    const first = queue.enqueue({ id: 9301, name: 'Alpha' }, 'roman', 1200)
    expect(first.status).toBe('queued')
    expect(queue.size).toBe(1)

    const second = queue.enqueue({ id: 9302, name: 'Beta' }, 'egyptian', 1240)
    expect(second.status).toBe('matched')
    if (second.status === 'matched') {
      expect(second.room.seats.length).toBe(2)
      expect(second.room.setup.kind).toBe('skirmish')
      if (second.room.setup.kind === 'skirmish') expect(second.room.setup.template).toBe('mirror')
      // Polling player 1 immediately picks up their paired room
      const firstFollowup = queue.enqueue({ id: 9301, name: 'Alpha' }, 'roman', 1200)
      expect(firstFollowup.status).toBe('matched')
      if (firstFollowup.status === 'matched') expect(firstFollowup.code).toBe(second.code)
    }
    testRooms.dispose()
  })
})
