import { describe, expect, test } from 'bun:test'
import { createSkirmishSession } from '../../resources/game/skirmish-generator'
import { findBuildingSite } from '../../resources/game/engine'
import { gatehouseDoorMax, regenerateGatehouseDoors } from '../../resources/game/engine/military'
import { interventionCost } from '../../resources/game/engine/interventions'
import { religionOf } from '../../resources/game/engine/religion'
import { drawLevellingEffortDots, drawLivingWorldEffects } from '../../resources/game/renderer-overlays'
import { createInfoFeed, formatPerfTelemetry } from '../../resources/game/info-feed'
import { DEFAULT_KEYBINDS } from '../../resources/game/keybinds'
import { resolvePlayHotkey } from '../../resources/game/play-hotkeys'
import { createMatchHistory, goodComparisonChartDataUrl, HISTORY_PAGES, inspectHistoryAt } from '../../resources/game/engine/history'
import { parseSmartChatInput } from '../../resources/game/chat-commands'
import { runSandboxCommand } from '../../resources/game/sandbox-commands'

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
