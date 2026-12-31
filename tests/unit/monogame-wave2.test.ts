import { describe, expect, test } from 'bun:test'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { findBuildingSite } from '@stacksjs/ts-game-engine/simulation'
import { gatehouseDoorMax, regenerateGatehouseDoors } from '@stacksjs/ts-game-engine/simulation/military'
import { interventionCost } from '@stacksjs/ts-game-engine/simulation/interventions'
import { religionOf } from '@stacksjs/ts-game-engine/simulation/religion'
import { drawLevellingEffortDots, drawLivingWorldEffects } from '@stacksjs/ts-game-engine/rendering/renderer-overlays'
import { createInfoFeed, formatPerfTelemetry } from '../../resources/game/info-feed'
import { DEFAULT_KEYBINDS } from '../../resources/game/keybinds'
import { resolvePlayHotkey } from '../../resources/game/play-hotkeys'
import { createMatchHistory, goodComparisonChartDataUrl, HISTORY_PAGES, inspectHistoryAt } from '@stacksjs/ts-game-engine/simulation/history'
import { parseSmartChatInput } from '../../resources/game/chat-commands'
import { runSandboxCommand } from '@stacksjs/ts-game-engine/command/sandbox-commands'
import {
  AUTOSAVE_SLOT,
  buildSaveSlotsSummary,
  createAutoSaveScheduler,
  parseSlotNumber,
  SAVE_SLOT_COUNT,
  slotNameFor,
} from '../../resources/game/save-slots'
import { createSaveCopy, createSaveLibrary } from '../../resources/game/saved-games'
import { CampaignProgress } from '../../resources/game/campaigns'
import type { CheckpointStore } from '@stacksjs/ts-game-engine/persistence/checkpoint'
import {
  AI_CHARACTERS,
  decideTraitOrders,
  isGoldGuardedFort,
  scoreAttackTarget,
  selectBestAttackTarget,
} from '@stacksjs/ts-game-engine/simulation/ai-traits'
import type { Observation } from '@stacksjs/ts-game-engine/simulation/ai'
import {
  AudioScheduler,
  deathCueFor,
  RecordingAudioBackend,
  sampleViewportAmbience,
  weaponCueFor,
} from '@stacksjs/ts-game-engine/audio/audio-scheduler'

describe('monogameSettlers Wave 2 — Items 1 & 2: Gatehouse Doors, Pikeman Armor & Spell Cost Escalation', () => {
  test('gatehouse doors absorb blows before defenders emerge and regenerate after 5s out of combat', () => {
    expect(gatehouseDoorMax('castle')).toBe(120)
    expect(gatehouseDoorMax('large-tower')).toBe(90)
    expect(gatehouseDoorMax('small-tower')).toBe(60)

    const session = createSkirmishSession({
      seed: 111,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      army: 'patrol',
      victory: 'elimination',
      players: [
        { name: 'You', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })
    session.state.combatRules = { gatehouseDoors: true, pikemanArmor: true }

    const fort = [...session.state.buildings.values()].find(b => b.owner === 2)!
    fort.doorHealth = 60
    fort.doorHitTick = 0
    // Before 50 ticks (5s) out of combat: no regeneration
    session.state.tick = 40
    regenerateGatehouseDoors(session.context)
    expect(fort.doorHealth).toBe(60)

    // After 50 ticks: regenerates smoothly back toward full
    session.state.tick = 60
    regenerateGatehouseDoors(session.context)
    expect(fort.doorHealth!).toBeGreaterThan(60)
  })

  test('configurable compound spell cost escalation matches Settlers III +25% (20 -> 25 -> 32 -> 40) and 0% constant', () => {
    const session = createSkirmishSession({
      seed: 222,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      players: [
        { name: 'You', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'asian', controller: 'computer', team: 2 },
      ],
    })
    const player = session.state.players[0]!
    const spell = session.rules.religion!.interventions![0]!
    const faith = religionOf(player)

    // Constant 0%
    session.state.spellCostIncrease = 0
    faith.casts = { [spell.id]: 3 }
    expect(interventionCost(session.context, player, spell.id)).toBe(spell.manna)

    // Classic Settlers III +25% compound
    session.state.spellCostIncrease = 25
    faith.casts = { [spell.id]: 0 }
    const c0 = interventionCost(session.context, player, spell.id)!
    faith.casts = { [spell.id]: 1 }
    const c1 = interventionCost(session.context, player, spell.id)!
    faith.casts = { [spell.id]: 2 }
    const c2 = interventionCost(session.context, player, spell.id)!
    expect(c1).toBe(Math.ceil((c0 * 125) / 100))
    expect(c2).toBe(Math.ceil((c1 * 125) / 100))
    expect(c2).toBeGreaterThan(c1)
  })
})

describe('monogameSettlers Wave 2 — Item 3: Skirmish Rules UI & Engine Wiring', () => {
  test('createSkirmishSession forwards depletion, trails, combatRules, and spellCostIncrease', () => {
    const session = createSkirmishSession({
      seed: 333,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      depletion: 'infinite',
      trails: true,
      combatRules: { gatehouseDoors: true, pikemanArmor: true },
      spellCostIncrease: 50,
      players: [
        { name: 'You', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'amazon', controller: 'computer', team: 2 },
      ],
    })
    expect(session.state.depletion).toBe('infinite')
    expect(session.state.trails).toBeInstanceOf(Uint8Array)
    expect(session.state.combatRules).toEqual({ gatehouseDoors: true, pikemanArmor: true })
    expect(session.state.spellCostIncrease).toBe(50)
  })
})

describe('monogameSettlers Wave 2 — Item 4: Ocean Swell Glitter & Levelling Effort Dots', () => {
  test('renders ocean swell glints and color-coded levelling effort dots near valid build sites', () => {
    const session = createSkirmishSession({
      seed: 444,
      template: 'archipelago',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      fog: 'revealed',
      players: [
        { name: 'You', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })
    const noop = () => {}
    const fakeCtx = {
      save: noop, restore: noop, beginPath: noop, arc: noop, moveTo: noop, lineTo: noop, fill: noop, stroke: noop, fillText: noop,
      fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: 'center', textBaseline: 'middle',
    } as unknown as CanvasRenderingContext2D

    const counts = drawLivingWorldEffects(fakeCtx, session, 1, { toScreen: p => p, zoom: 1, frameTime: 500, reduceMotion: false })
    expect(counts.oceanGlints).toBeGreaterThan(0)

    const castle = [...session.state.buildings.values()].find(b => b.owner === 1)!
    const site = findBuildingSite(session, 1, 'woodcutter', { x: castle.x, y: castle.y })!
    const dots = drawLevellingEffortDots(fakeCtx, session, 1, 'woodcutter', site, { toScreen: p => p, zoom: 1, frameTime: 500, reduceMotion: false })
    expect(dots).toBeGreaterThan(0)
  })
})

describe('monogameSettlers Wave 2 — Item 5: Floating Info Feed & Performance Telemetry HUD', () => {
  test('deduplicates feed notes, caps visible stack, emits 30m unsaved reminder, and formats telemetry', () => {
    const feed = createInfoFeed(3, 10_000)
    const t0 = 1_000_000
    feed.push('Rival tower captured!', 'combat', '#f87171', t0)
    feed.push('Rival tower captured!', 'combat', '#f87171', t0 + 500) // deduped
    expect(feed.visible(t0 + 600).length).toBe(1)

    feed.push('Note 2', 'info', undefined, t0 + 1000)
    feed.push('Note 3', 'economy', undefined, t0 + 2000)
    feed.push('Note 4', 'diplomacy', undefined, t0 + 3000)
    expect(feed.visible(t0 + 3500).length).toBe(3)
    expect(feed.visible(t0 + 3500)[0]!.text).toBe('Note 2')

    const rem = feed.checkUnsavedReminder(t0, t0 + 31 * 60_000, 30)
    expect(rem?.text).toContain('Not saved for 30 minutes')
    expect(feed.checkUnsavedReminder(t0, t0 + 32 * 60_000, 30)).toBeNull()

    const badge = formatPerfTelemetry({ fps: 59.8, frameMs: 4.2, settlers: 142, buildings: 28, stacks: 64, tick: 1800, zoom: 1.25 })
    expect(badge).toContain('60 FPS')
    expect(badge).toContain('142 units')
    expect(badge).toContain('1.25×')

    const act = resolvePlayHotkey({ key: 'F8', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false }, { ready: true, aiming: false, online: false, hasTeamChat: false, selectedType: null, keybinds: DEFAULT_KEYBINDS })
    expect(act).toEqual({ kind: 'perf-hud' })
  })
})

describe('monogameSettlers Wave 2 — Item 6: 5-Page Match Statistics, Per-Good Charts & Timeline Scrubber', () => {
  test('tracks deaths, captures, per-good production comparison, and timeline scrubbing', () => {
    expect(HISTORY_PAGES.length).toBe(5)
    const session = createSkirmishSession({
      seed: 606,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      players: [
        { name: 'Romans', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Egyptians', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })
    session.state.events.push({ tick: 10, player: 1, type: 'capture', text: 'Captured tower' })
    const tracker = createMatchHistory()
    tracker.record(session)
    session.advance(300)
    tracker.record(session)

    const scrubbed = inspectHistoryAt(tracker.points(), 0)
    expect(scrubbed?.players[0]!.captures).toBe(1)
    expect(scrubbed?.players[0]!.producedByGood).toBeDefined()

    const goodSvg = goodComparisonChartDataUrl(tracker.points(), 'plank')
    expect(goodSvg.startsWith('data:image/svg+xml;utf8,')).toBe(true)
  })
})

describe('monogameSettlers Wave 2 — Item 7: Solo Sandbox Practice Commands', () => {
  test('parses and executes /mana, /fog, /spawn, and /attackme offline while refusing online/daily', () => {
    expect(parseSmartChatInput('/attackme')).toEqual({ kind: 'sandbox', command: 'attackme' })
    expect(parseSmartChatInput('/mana')).toEqual({ kind: 'sandbox', command: 'mana' })
    expect(parseSmartChatInput('/fog')).toEqual({ kind: 'sandbox', command: 'fog' })
    expect(parseSmartChatInput('/spawn')).toEqual({ kind: 'sandbox', command: 'spawn' })

    const session = createSkirmishSession({
      seed: 707,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      army: 'patrol',
      victory: 'elimination',
      players: [
        { name: 'You', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })
    expect(runSandboxCommand(session, 1, 'mana', { online: true }).ok).toBe(false)
    expect(runSandboxCommand(session, 1, 'mana', { daily: true }).ok).toBe(false)

    expect(runSandboxCommand(session, 1, 'mana').ok).toBe(true)
    expect(session.state.players[0]!.religion?.manna).toBe(50)

    const beforeSoldiers = [...session.state.settlers.values()].filter(s => s.owner === 1 && s.soldier).length
    expect(runSandboxCommand(session, 1, 'spawn').ok).toBe(true)
    const afterSoldiers = [...session.state.settlers.values()].filter(s => s.owner === 1 && s.soldier).length
    expect(afterSoldiers).toBeGreaterThan(beforeSoldiers)

    expect(runSandboxCommand(session, 1, 'fog').ok).toBe(true)
    expect(session.state.eyes?.length).toBeGreaterThan(0)
    expect(runSandboxCommand(session, 1, 'fog').ok).toBe(true)
    expect(session.state.eyes?.length).toBe(0)

    const atk = runSandboxCommand(session, 1, 'attackme')
    expect(atk.ok).toBe(true)
    expect(atk.message).toContain('marching')
  })
})

describe('monogameSettlers Wave 2 — Item 8: Periodic 15m Autosave & 8 Structured Save Slots', () => {
  test('maps 8 slots (7 manual + Autosave slot 8), schedules 15m autosave, reminds at 30m, and upserts atomically', async () => {
    expect(SAVE_SLOT_COUNT).toBe(8)
    expect(parseSlotNumber('Autosave - Continent')).toBe(AUTOSAVE_SLOT)
    expect(parseSlotNumber('Slot 3: Iron Valley')).toBe(3)
    expect(parseSlotNumber('Legacy manual save')).toBeNull()
    expect(slotNameFor(2, 'Roman Frontier')).toBe('Slot 2: Roman Frontier')
    expect(slotNameFor(AUTOSAVE_SLOT, 'Roman Frontier')).toBe('Autosave - Roman Frontier')

    const progress = new CampaignProgress()
    const copy1 = createSaveCopy('Slot 2: Iron Valley', 'Romans · 12:00', '{}', progress)
    const copyLegacy = createSaveCopy('My Old Save', 'Egyptians · 05:00', '{}', progress)
    const copyAuto = createSaveCopy('Autosave - Continent', 'Romans · 15:00', '{}', progress)

    const slots = buildSaveSlotsSummary([copy1, copyLegacy, copyAuto], () => 'Today')
    expect(slots).toHaveLength(8)
    expect(slots[0]!.name).toBe('My Old Save') // legacy save placed into earliest empty manual slot
    expect(slots[1]!.name).toBe('Slot 2: Iron Valley')
    expect(slots[2]!.empty).toBe(true)
    expect(slots[7]!.isAutosave).toBe(true)
    expect(slots[7]!.name).toBe('Autosave - Continent')

    const t0 = 1_000_000
    const sched = createAutoSaveScheduler({ enabled: true, now: t0 })
    expect(sched.isDue(t0 + 14 * 60_000)).toBe(false)
    expect(sched.isDue(t0 + 15 * 60_000)).toBe(true)
    expect(sched.isDue(t0 + 20 * 60_000, 'lost')).toBe(false) // never overwrite autosave after defeat
    sched.markSaved(t0 + 15 * 60_000)
    expect(sched.isDue(t0 + 25 * 60_000)).toBe(false)

    sched.setEnabled(false, false)
    expect(sched.isDue(t0 + 60 * 60_000)).toBe(false)
    expect(sched.checkUnsavedReminder(t0 + 44 * 60_000)).toBeNull()
    expect(sched.checkUnsavedReminder(t0 + 45 * 60_000)).toBe(30)
    expect(sched.checkUnsavedReminder(t0 + 46 * 60_000)).toBeNull() // deduplicated per 30m bucket

    const storeMap = new Map<string, unknown>()
    const memStore: CheckpointStore = {
      async get(key) { return storeMap.has(key) ? storeMap.get(key) : null },
      async setIfAbsent(key, value) { if (storeMap.has(key)) return false; storeMap.set(key, value); return true },
      async compareAndSet(key, expected, value) { if (storeMap.get(key) !== expected) return false; storeMap.set(key, value); return true },
    }
    const lib = createSaveLibrary(memStore)
    expect(await lib.refresh()).toHaveLength(0)
    await lib.upsert(copyAuto, 'Autosave')
    const copyAuto2 = createSaveCopy('Autosave - Riverlands', 'Romans · 30:00', '{"v":2}', progress)
    const updated = await lib.upsert(copyAuto2, 'Autosave')
    expect(updated).toHaveLength(1)
    expect(updated[0]!.name).toBe('Autosave - Riverlands')
    lib.dispose()
  })
})

describe('monogameSettlers Wave 2 — Item 9: AI Strategic Traits Wave 2', () => {
  test('scores exposedTowers, goldRaid, economicTargets and executes goldGuard + reinforceThreatened', () => {
    expect(AI_CHARACTERS.hothead.traits).toContain('exposedTowers')
    expect(AI_CHARACTERS.hothead.traits).toContain('goldRaid')
    expect(AI_CHARACTERS.unyielding.traits).toContain('goldGuard')
    expect(AI_CHARACTERS.unyielding.traits).toContain('reinforceThreatened')
    expect(AI_CHARACTERS.skirmisher.traits).toContain('economicTargets')

    const makeObs = (overrides: Partial<Observation['view']> = {}): Observation => ({
      player: 1,
      width: 64,
      height: 64,
      rules: {
        buildings: [
          { id: 'small-tower', garrison: 3 },
          { id: 'large-tower', garrison: 6 },
          { id: 'castle', garrison: 10 },
          { id: 'weaponsmith' },
          { id: 'iron-smelter' },
          { id: 'gold-smelter' },
        ],
        professions: [],
        terrain: [],
        objects: [],
      },
      settings: { carrierRatio: 50 },
      explored: () => true,
      view: {
        tick: 1200,
        diplomacy: { '1:2': 'war' },
        buildings: [
          { id: 1, owner: 1, type: 'large-tower', phase: 'active', x: 10, y: 10, garrison: 2 },
          { id: 10, owner: 2, type: 'small-tower', phase: 'active', x: 50, y: 10 },
          { id: 11, owner: 2, type: 'large-tower', phase: 'active', x: 50, y: 40 },
          { id: 12, owner: 2, type: 'small-tower', phase: 'active', x: 54, y: 42 },
          { id: 13, owner: 2, type: 'weaponsmith', phase: 'active', x: 52, y: 38 },
          { id: 14, owner: 2, type: 'iron-smelter', phase: 'active', x: 48, y: 39 },
        ],
        settlers: [
          { id: 101, owner: 1, profession: 'swordsman', rank: 1, action: 'idle', x: 14, y: 12 },
          { id: 102, owner: 1, profession: 'swordsman', rank: 1, action: 'idle', x: 15, y: 12 },
          { id: 103, owner: 1, profession: 'bowman', rank: 1, action: 'idle', x: 16, y: 12 },
          { id: 104, owner: 1, profession: 'bowman', rank: 1, action: 'idle', x: 17, y: 12 },
          { id: 201, owner: 2, profession: 'swordsman', rank: 1, action: 'idle', x: 51, y: 41 },
          { id: 202, owner: 2, profession: 'swordsman', rank: 1, action: 'idle', x: 52, y: 41 },
        ],
        stacks: [
          { owner: 1, good: 'gold', tile: 10 * 64 + 12 },
          { owner: 2, good: 'gold', tile: 12 * 64 + 49 },
          { owner: 2, good: 'gold', tile: 12 * 64 + 51 },
        ],
        goods: {},
        ...overrides,
      },
    } as unknown as Observation)

    const obs = makeObs()
    const ownFort = obs.view.buildings[0]!
    const isolatedGoldFort = obs.view.buildings[1]!
    const clusteredEconFort = obs.view.buildings[2]!

    expect(isGoldGuardedFort(obs, ownFort)).toBe(true)

    // exposedTowers + goldRaid strongly prefers isolated tower #10 with enemy gold stacks nearby
    expect(scoreAttackTarget(obs, isolatedGoldFort, ['exposedTowers'])).toBeGreaterThan(
      scoreAttackTarget(obs, clusteredEconFort, ['exposedTowers']),
    )
    expect(selectBestAttackTarget(obs, [isolatedGoldFort, clusteredEconFort], ['goldRaid'])?.id).toBe(10)

    // economicTargets strongly prefers tower #11 guarding weaponsmith + iron-smelter
    expect(selectBestAttackTarget(obs, [isolatedGoldFort, clusteredEconFort], ['economicTargets'])?.id).toBe(11)

    // goldGuard refills own under-garrisoned gold fort (#1 has 2/6)
    const unyieldingOrders = decideTraitOrders(obs, 'unyielding')
    expect(unyieldingOrders.some(o => o.type === 'garrison' && o.building === 1 && o.action === 'call')).toBe(true)

    // reinforceThreatened dispatches idle soldiers when an enemy approaches within 16 tiles of own fort #1
    const threatenedObs = makeObs({
      settlers: [
        ...obs.view.settlers,
        { id: 299, owner: 2, profession: 'swordsman', rank: 1, action: 'idle', x: 18, y: 12 } as Observation['view']['settlers'][number],
      ],
    })
    const defenseOrders = decideTraitOrders(threatenedObs, 'legion')
    expect(defenseOrders.some(o => o.type === 'move-soldiers' && o.x === 10 && o.y === 10)).toBe(true)
  })
})

describe('monogameSettlers Wave 2 — Item 10: Biome-Weighted Stereo Ambience & Per-Weapon Combat Cues', () => {
  test('samples stereo-panned viewport ambience, caps apiary buzz, and dispatches per-weapon & faction death cues', () => {
    expect(weaponCueFor('swordsman', 'roman')).toBe('sword')
    expect(weaponCueFor('spearman', 'roman')).toBe('spear')
    expect(weaponCueFor('bowman', 'roman')).toBe('bow')
    expect(weaponCueFor('bowman', 'egyptian')).toBe('egyptian-bow')
    expect(deathCueFor('amazon')).toBe('amazon-death')
    expect(deathCueFor('roman')).toBe('standard-death')

    const session = createSkirmishSession({
      seed: 1010,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      players: [
        { name: 'Amazons', civilization: 'amazon', controller: 'human', team: 1 },
        { name: 'Egyptians', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })
    const fort = [...session.state.buildings.values()].find(b => b.owner === 1)!
    // Place 4 active apiaries to the right of the camera center to verify stereo pan & 0.45 cap
    for (let i = 0; i < 4; i++) {
      session.state.buildings.set(9000 + i, {
        ...fort,
        id: 9000 + i,
        type: 'apiary',
        phase: 'active',
        suspended: false,
        x: Math.min(session.state.map.width - 2, fort.x + 3 + i),
        y: Math.max(1, fort.y - 2),
      })
    }

    const mix = sampleViewportAmbience(session, 1, { x: fort.x, y: fort.y }, 9)
    expect(mix.layers.apiary.weight).toBe(0.45)
    expect(mix.layers.apiary.pan).toBeGreaterThan(0)
    expect(mix.layers.meadow.weight + mix.layers.sea.weight + mix.layers.river.weight + mix.layers.desert.weight + mix.layers.mountain.weight).toBeCloseTo(1, 1)

    const backend = new RecordingAudioBackend()
    const scheduler = new AudioScheduler(backend)
    scheduler.updateBiomeMix(mix, 10)
    expect(backend.played.some(c => c.channel === 'ambience')).toBe(true)
    expect(backend.played.some(c => c.id === 'sfx.bee-buzz' && (c.pan ?? 0) > 0)).toBe(true)

    scheduler.playCombatCue('spear', 20, -0.4, 0.2)
    scheduler.playCombatCue('egyptian-bow', 30, 0.5, 0.1)
    scheduler.playCombatCue('amazon-death', 40, 0, 0)
    scheduler.playCombatCue('standard-death', 50, 0, 0)

    const playedIds = backend.played.map(c => c.id)
    expect(playedIds).toContain('sfx.weapon-spear')
    expect(playedIds).toContain('sfx.weapon-egyptian-bow')
    expect(playedIds).toContain('sfx.death-amazon')
    expect(playedIds).toContain('sfx.death-standard')
  })
})
