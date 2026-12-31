import { describe, expect, test } from 'bun:test'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { AudioScheduler, RecordingAudioBackend } from '@stacksjs/ts-game-engine/audio/audio-scheduler'
import { DEMO_WAV_MAP, GOLD_WAV_MAP } from '@stacksjs/ts-game-engine/audio/audio-web'
import { scene } from '@stacksjs/ts-game-engine/rendering/scene'
import { elevationCombatMultiplier, nextRecruitClassForRatios, strength } from '@stacksjs/ts-game-engine/simulation/military'
import { applyFactionSiegeImpact } from '@stacksjs/ts-game-engine/simulation/siege'
import { drawAmbientWildlife, drawLogisticsHeatmapOverlay } from '@stacksjs/ts-game-engine/rendering/renderer-overlays'
import { resolvePlayHotkey } from '../../resources/game/play-hotkeys'
import { DEFAULT_KEYBINDS } from '../../resources/game/keybinds'
import { extractReplayBookmarks } from '../../resources/game/replay-viewer'
import type { Replay } from '@stacksjs/ts-game-engine/simulation'
import { computeMatchAwards, createMatchHistory, formatBattleChronicle } from '@stacksjs/ts-game-engine/simulation/history'
import { analyzeMapBalance, createScenarioEditor } from '@stacksjs/ts-game-engine/editor/editor'
import { GOLD_ENGINEERING } from '@stacksjs/ts-game-engine/simulation'
import { formatTeamFlareMessage, parseSmartChatInput, parseTeamFlareMessage } from '../../resources/game/chat-commands'
import { decideThiefGoldRaid, recommendCounterRatios } from '@stacksjs/ts-game-engine/simulation/ai-traits'
import type { Observation } from '@stacksjs/ts-game-engine/simulation/ai'
import { createSaveArchiveBundle, parseSaveArchiveBundle, triggerTactileFeedback } from '../../resources/game/save-slots'
import { createSaveCopy } from '../../resources/game/saved-games'
import { CampaignProgress } from '../../resources/game/campaigns'
import { updateVisibility } from '@stacksjs/ts-game-engine/simulation/territory'
import { diplomacyKey } from '@stacksjs/ts-game-engine/simulation/diplomacy'

describe('Wave 3 — Step 1: Original S3 Audio & Animated Tree-Cutting', () => {
  test('maps wood-chop, tree-fall, stone-chop, dig, ui-click, and combat to real original Settlers III WAVs', () => {
    expect(DEMO_WAV_MAP['sfx.wood-chop']).toBe('wood')
    expect(DEMO_WAV_MAP['sfx.tree-fall']).toBe('fallingTree')
    expect(DEMO_WAV_MAP['sfx.ui-click']).toBe('click')
    expect(DEMO_WAV_MAP['sfx.hammer']).toBe('build')
    expect(DEMO_WAV_MAP['sfx.combat-clash']).toBe('swordsmanStrike')
    expect(DEMO_WAV_MAP['sfx.stone-chop']).toBe('stone')
    expect(DEMO_WAV_MAP['sfx.dig']).toBe('dig')
    expect(DEMO_WAV_MAP['sfx.bee-buzz']).toBe('bees')
    expect(DEMO_WAV_MAP['ambience.sea']).toBe('sea')
    expect(GOLD_WAV_MAP['sfx.stone-chop']).toBe('stone')
    expect(GOLD_WAV_MAP['sfx.dig']).toBe('dig')
    expect(GOLD_WAV_MAP['sfx.bee-buzz']).toBe('bees')
    expect(GOLD_WAV_MAP['ambience.sea']).toBe('sea')
  })

  test('tracks tree chopProgress in scene() and fires spatialized wood-chop and tree-fall cues', () => {
    const session = createSkirmishSession({
      seed: 3001,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      players: [
        { name: 'Romans', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Egyptians', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })

    // Locate an explored visible tree owned near player 1
    const p1 = session.state.players[0]!
    const treeCode = session.context.objectIndex.get('tree')!
    let treeTile = -1
    for (let t = 0; t < session.state.map.object.length; t++) {
      if (session.state.map.object[t] === treeCode && p1.visible[t] === 1) {
        treeTile = t
        break
      }
    }
    expect(treeTile).toBeGreaterThanOrEqual(0)
    const tx = treeTile % session.state.map.width
    const ty = Math.floor(treeTile / session.state.map.width)

    // Assign a visible woodcutter actively chopping that tree
    const settler = [...session.state.settlers.values()].find(s => s.owner === 1 && !s.inside && !s.soldier)!
    settler.profession = 'woodcutter'
    settler.action = 'working'
    settler.x = Math.max(0, tx - 1)
    settler.y = ty
    settler.step = 18 // 18 % 15 === 3 -> axe chop beat
    settler.program = {
      kind: 'work',
      ref: treeTile,
      pc: 0,
      steps: [
        { op: 'work', ticks: 60 },
        { op: 'do', effect: 'harvest', args: { tile: treeTile, output: 'log' } },
      ],
    }

    const items = scene(session, { player: 1 })
    const treeItem = items.find(i => i.kind === 'tree' && i.tile === treeTile)
    expect(treeItem?.chopProgress).toBeCloseTo(18 / 60, 2)
    const woodcutterItem = items.find(i => i.kind === 'settler' && i.entity === settler.id)
    expect(woodcutterItem?.profession).toBe('woodcutter')
    expect(woodcutterItem?.workProgress).toBeCloseTo(18 / 60, 2)

    const backend = new RecordingAudioBackend()
    const audio = new AudioScheduler(backend)
    audio.updateWorkerSounds(session, 1, { center: { x: tx, y: ty }, mapWidth: session.state.map.width })
    expect(backend.played.some(c => c.id === 'sfx.wood-chop')).toBe(true)

    // Advance woodcutter to final felling beat -> tree-fall sound
    session.state.tick += 10
    settler.step = 59
    audio.updateWorkerSounds(session, 1, { center: { x: tx, y: ty }, mapWidth: session.state.map.width })
    expect(backend.played.some(c => c.id === 'sfx.tree-fall')).toBe(true)
  })
})

describe('Wave 3 — Step 2: High-Ground Combat, Egyptian Gems Kampfkraft & Allied Magic Eye Vision', () => {
  test('scales downhill/uphill combat damage, boosts Egyptian Kampfkraft with gems, and shares allied Magic Eye vision', () => {
    expect(elevationCombatMultiplier(10, 10, false)).toBe(1)
    expect(elevationCombatMultiplier(14, 10, false)).toBeCloseTo(1.2, 3)
    expect(elevationCombatMultiplier(15, 10, true)).toBe(1.25) // capped at +25%
    expect(elevationCombatMultiplier(6, 10, false)).toBe(0.88) // floored at -12%

    const session = createSkirmishSession({
      seed: 3002,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      combatRules: { elevationBonus: true, gemWealth: true },
      players: [
        { name: 'Egypt', civilization: 'egyptian', controller: 'human', team: 1 },
        { name: 'Rome', civilization: 'roman', controller: 'computer', team: 1 },
        { name: 'Asia', civilization: 'asian', controller: 'computer', team: 2 },
      ],
    })

    const egyptFort = [...session.state.buildings.values()].find(b => b.owner === 1)!
    const tile = egyptFort.y * session.state.map.width + egyptFort.x
    const beforeStr = strength(session.context, 1, tile)
    session.state.stacks.set(8888, {
      id: 8888,
      owner: 1,
      building: egyptFort.id,
      good: 'gems',
      amount: 16,
      capacity: 16,
      reservedIn: 0,
      reservedOut: 0,
      tile,
      role: 'storage',
    })
    const afterStr = strength(session.context, 1, tile)
    expect(afterStr).toBeGreaterThanOrEqual(beforeStr)

    // Verify allied teammate (player 2) sees tiles illuminated by player 1's Magic Eye
    expect(session.state.diplomacy?.[diplomacyKey(1, 2)]).toBe('ally')
    const remoteTile = 2 * session.state.map.width + 2
    session.state.eyes = [{ player: 1, tile: remoteTile, radius: 4, until: session.state.tick + 100 }]
    updateVisibility(session.context)
    expect(session.state.players[0]!.visible[remoteTile]).toBe(1)
    expect(session.state.players[1]!.visible[remoteTile]).toBe(1)
  })
})

describe('Wave 3 — Step 3: Barracks Recruit Ratios, Wait-for-Rank-3 & Global Garrison Policy', () => {
  test('selects underrepresented soldier class by ratio and applies recruit-policy & garrison-policy commands', () => {
    expect(nextRecruitClassForRatios(
      { swordsman: 5, pikeman: 1, bowman: 2 },
      { swordsman: 30, pikeman: 20, bowman: 50 },
      ['swordsman', 'pikeman', 'bowman'],
    )).toBe('bowman')
    expect(nextRecruitClassForRatios(
      { swordsman: 0, pikeman: 0, bowman: 0 },
      { swordsman: 0, pikeman: 0, bowman: 0 },
      ['swordsman', 'pikeman', 'bowman'],
    )).toBeNull()

    const session = createSkirmishSession({
      seed: 3003,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      players: [
        { name: 'Romans', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Egyptians', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })
    expect(session.enqueue({ type: 'recruit-policy', tick: session.state.tick, player: 1, seq: 1, waitForRank3: true, ratios: { swordsman: 30, pikeman: 20, bowman: 50 } })).toBeNull()
    expect(session.enqueue({ type: 'garrison-policy', tick: session.state.tick, player: 1, seq: 2, policy: 'border-first' })).toBeNull()
    session.advance(1)
    expect(session.state.players[0]!.settings.recruit?.waitForRank3).toBe(true)
    expect(session.state.players[0]!.settings.recruit?.ratios).toEqual({ swordsman: 30, pikeman: 20, bowman: 50 })
    expect(session.state.players[0]!.settings.garrisonPolicy).toBe('border-first')

    expect(session.enqueue({ type: 'garrison-policy', tick: session.state.tick, player: 1, seq: 3, policy: 'manual' })).toBeNull()
    session.advance(1)
    expect(session.state.players[0]!.settings.garrisonPolicy).toBe('manual')
  })
})

describe('Wave 3 — Step 4: 4-Faction Signature Siege Impacts (Catapult/Ballista/Cannon/War Gong)', () => {
  test('applies catapult door breach, ballista pierce, cannon splash, and Amazon war-gong fear shockwave', () => {
    const session = createSkirmishSession({
      seed: 3004,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      army: 'patrol',
      victory: 'elimination',
      combatRules: { gatehouseDoors: true, factionSiegeEffects: true },
      players: [
        { name: 'Amazons', civilization: 'amazon', controller: 'human', team: 1 },
        { name: 'Romans', civilization: 'roman', controller: 'computer', team: 2 },
      ],
    })
    const enemyFort = [...session.state.buildings.values()].find(b => b.owner === 2)!
    const enemySoldier = [...session.state.settlers.values()].find(s => s.owner === 2 && s.soldier)!
    enemySoldier.inside = 0
    enemySoldier.x = enemyFort.x + 1
    enemySoldier.y = enemyFort.y

    // Catapult crushes gatehouse door
    enemyFort.doorHealth = 100
    applyFactionSiegeImpact(session.context, enemyFort, 1, 'catapult', 30)
    expect(enemyFort.doorHealth).toBe(64)

    // Ballista pierces defender
    const hpBefore = enemySoldier.soldier!.health
    applyFactionSiegeImpact(session.context, enemyFort, 1, 'ballista', 25)
    expect(enemySoldier.soldier!.health).toBe(hpBefore - 18)

    // Cannon splashes nearby outdoor troops
    const hpAfterBallista = enemySoldier.soldier!.health
    applyFactionSiegeImpact(session.context, enemyFort, 1, 'cannon', 30)
    expect(enemySoldier.soldier!.health).toBe(hpAfterBallista - 12)

    // Amazon War Gong inflicts fear + attack stagger
    applyFactionSiegeImpact(session.context, enemyFort, 1, 'war-gong', 20)
    expect(enemySoldier.effects?.some(e => e.kind === 'fear')).toBe(true)
    expect(enemySoldier.soldier!.cooldown).toBeGreaterThanOrEqual(15)
  })
})

describe('Wave 3 — Step 5: Ambient Island Wildlife & Logistics Congestion Heatmap (F7)', () => {
  test('renders fog-safe wildlife, footpath/bottleneck heatmap markers, and resolves F7 hotkey', () => {
    expect(resolvePlayHotkey(
      { key: 'F7', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false },
      { ready: true, aiming: false, online: false, hasTeamChat: false, selectedType: null, keybinds: DEFAULT_KEYBINDS },
    )).toEqual({ kind: 'heatmap' })

    const session = createSkirmishSession({
      seed: 3005,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      trails: true,
      victory: 'elimination',
      players: [
        { name: 'Romans', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Egyptians', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })
    session.state.players[0]!.visible.fill(1)
    session.state.players[0]!.explored.fill(1)
    const fort = [...session.state.buildings.values()].find(b => b.owner === 1)!
    const fortTile = fort.y * session.state.map.width + fort.x
    session.state.trails![fortTile] = 10
    fort.shortage = 'tool:axe'

    const calls: string[] = []
    const fakeCtx = {
      save() {}, restore() {}, beginPath() {}, fill() { calls.push('fill') }, stroke() { calls.push('stroke') },
      arc() {}, ellipse() {}, moveTo() {}, lineTo() {}, fillStyle: '', strokeStyle: '', lineWidth: 1,
    } as unknown as CanvasRenderingContext2D
    const proj = { toScreen: (p: { x: number, y: number }) => p, zoom: 1, frameTime: 2500, reduceMotion: false }

    const wildlifeCount = drawAmbientWildlife(fakeCtx, session, 1, proj)
    expect(wildlifeCount).toBeGreaterThan(0)
    const heatMarkers = drawLogisticsHeatmapOverlay(fakeCtx, session, 1, proj)
    expect(heatMarkers).toBeGreaterThanOrEqual(2)
    expect(calls.length).toBeGreaterThan(0)

    // Markers outside the canvas still count, so what is on screen never depends on the camera, but cost no drawing.
    calls.length = 0
    const away = { ...proj, toScreen: () => ({ x: -500, y: -500 }), width: 800, height: 600 }
    expect(drawAmbientWildlife(fakeCtx, session, 1, away)).toBe(wildlifeCount)
    expect(calls).toEqual([])
  })
})

describe('Wave 3 — Step 6: Replay Highlight Bookmarks & Omniscient Fog Switcher', () => {
  test('extracts chapter bookmarks and reveals all entities when revealAll=true without mutating fog', () => {
    const mockReplay = {
      format: 'settlers-replay',
      start: { tick: 0 },
      end: 1500,
      commands: [
        { type: 'build', building: 'barracks', tick: 120, player: 1, seq: 1 },
        { type: 'attack', tick: 450, player: 1, seq: 2 },
        { type: 'cast', spell: 'magic-eye', tick: 700, player: 1, seq: 3 },
      ],
    } as unknown as Replay
    const chapters = extractReplayBookmarks(mockReplay, 10)
    expect(chapters.map(c => c.id)).toEqual(['start', 'barracks', 'clash', 'spell', 'finale'])

    const session = createSkirmishSession({
      seed: 3006,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      players: [
        { name: 'Romans', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Egyptians', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })
    const foggedItems = scene(session, { player: 1 })
    const revealedItems = scene(session, { player: 1, revealAll: true })
    expect(revealedItems.length).toBeGreaterThan(foggedItems.length)
    // Underlying player 1 fog remains untouched
    expect(session.state.players[0]!.visible.some(v => v === 0)).toBe(true)
  })
})

describe('Wave 3 — Step 7: Post-Match Commander Award Ribbons & Battle Chronicle', () => {
  test('computes deterministic MVP awards and formats shareable battle chronicle text', () => {
    const session = createSkirmishSession({
      seed: 3007,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      players: [
        { name: 'Marcus', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Imhotep', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })
    session.state.events.push({ tick: 20, player: 1, type: 'capture', text: 'Captured enemy guard tower' })
    const tracker = createMatchHistory()
    tracker.record(session)
    const awards = computeMatchAwards(tracker.points())
    expect(awards.some(a => a.id === 'supreme-commander')).toBe(true)
    expect(awards.some(a => a.id === 'fortress-breaker' && a.winnerName === 'Marcus')).toBe(true)
    const chronicle = formatBattleChronicle(tracker.points(), 'Roman Valley')
    expect(chronicle).toContain('Roman Valley')
    expect(chronicle).toContain('Fortress Breaker')
  })
})

describe('Wave 3 — Step 8: Map Editor King-of-the-Hill Sculptor & Auto-Balance Starts', () => {
  test('sculpts King of the Hill with central plateau/ore and auto-balances seats cleanly', () => {
    const editor = createScenarioEditor(GOLD_ENGINEERING, { width: 48, height: 48 })
    const sculpted = editor.sculptPreset('king-of-the-hill')
    expect(sculpted).toBeGreaterThan(50)
    expect(editor.doc.deposits.some(d => d.good === 'goldore')).toBe(true)

    const balanced = editor.autoBalanceStarts()
    expect(balanced).toBeGreaterThan(0)
    const report = analyzeMapBalance(editor.doc)
    expect(report.seats.every(s => s.trees >= 4 && s.stones >= 2 && s.ores >= 2)).toBe(true)
    expect(['A', 'B']).toContain(report.grade)
  })
})

describe('Wave 3 — Step 9: Synchronized Team Flares & Quick-Tribute Shortcuts', () => {
  test('encodes, parses, and routes /flare attack|defend|assist to team chat with map coordinates', () => {
    const msg = formatTeamFlareMessage('defend', 34, 19)
    expect(parseTeamFlareMessage(msg)).toEqual({ kind: 'defend', x: 34, y: 19 })

    const parsed = parseSmartChatInput('/flare assist', {
      settlers: 50, soldiers: 12, buildings: 10, planks: 20, stone: 20, gold: 4, iron: 6, food: 15, tileX: 28, tileY: 41,
    })
    expect(parsed.kind).toBe('send')
    if (parsed.kind === 'send') {
      expect(parsed.audience).toBe('team')
      expect(parseTeamFlareMessage(parsed.text)).toEqual({ kind: 'assist', x: 28, y: 41 })
    }
  })
})

describe('Wave 3 — Step 10: AI Counter-Unit Composition & Gold-Pile Thief Raids', () => {
  test('counters enemy swordsman-heavy armies with pikemen/bowmen and sends idle thieves to enemy gold stacks', () => {
    const obs = {
      player: 1,
      width: 64,
      height: 64,
      settings: { carrierRatio: 50 },
      view: {
        tick: 500,
        diplomacy: { '1:2': 'war' },
        buildings: [],
        settlers: [
          { id: 10, owner: 1, profession: 'thief', action: 'idle', x: 8, y: 8 },
          { id: 21, owner: 2, profession: 'swordsman', rank: 1, action: 'idle', x: 30, y: 30 },
          { id: 22, owner: 2, profession: 'swordsman', rank: 1, action: 'idle', x: 31, y: 30 },
          { id: 23, owner: 2, profession: 'swordsman', rank: 1, action: 'idle', x: 32, y: 30 },
          { id: 24, owner: 2, profession: 'bowman', rank: 1, action: 'idle', x: 33, y: 30 },
        ],
        stacks: [
          { id: 1, owner: 2, good: 'coal', amount: 6, tile: 10 * 64 + 12 },
          { id: 2, owner: 2, good: 'gold', amount: 4, tile: 20 * 64 + 25 },
        ],
        goods: {},
      },
    } as unknown as Observation

    const counter = recommendCounterRatios(obs)
    expect(counter).toEqual({ swordsman: 20, pikeman: 45, bowman: 35 })

    const raids = decideThiefGoldRaid(obs)
    expect(raids).toEqual([{ type: 'thief', thief: 10, x: 25, y: 20, steal: true }])
  })
})

describe('Wave 3 — Step 11: Portable 8-Slot Save Archive Bundle & Native Craft Haptics', () => {
  test('round-trips portable save archives and delegates tactile feedback to craft.haptics when present', () => {
    const progress = new CampaignProgress()
    const c1 = createSaveCopy('Slot 1: Rome', 'Romans · 10:00', '{"v":1}', progress)
    const c2 = createSaveCopy('Autosave - Continent', 'Romans · 15:00', '{"v":2}', progress)
    const bundle = createSaveArchiveBundle([c1, c2], 1700000000000)
    const parsed = parseSaveArchiveBundle(JSON.stringify(bundle))
    expect(parsed.format).toBe('settlers-save-archive')
    expect(parsed.copies).toHaveLength(2)
    expect(parsed.copies[0]!.name).toBe('Slot 1: Rome')
    expect(() => parseSaveArchiveBundle('{"format":"wrong"}')).toThrow()

    const events: string[] = []
    const g = globalThis as { craft?: { haptics?: { impact?: (s: string) => void, notification?: (s: string) => void, selection?: () => void } } }
    const prev = g.craft
    try {
      g.craft = {
        haptics: {
          impact: s => events.push(`impact:${s}`),
          notification: s => events.push(`notify:${s}`),
          selection: () => events.push('select'),
        },
      }
      triggerTactileFeedback('click')
      triggerTactileFeedback('place')
      triggerTactileFeedback('capture')
      triggerTactileFeedback('alert')
      expect(events).toEqual(['select', 'impact:medium', 'notify:success', 'notify:warning'])
    }
    finally {
      g.craft = prev
    }
  })
})
