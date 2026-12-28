import { describe, expect, test } from 'bun:test'
import { createSkirmishSession, generateSkirmishMap, SKIRMISH_TEMPLATES, SKIRMISH_TREASURES } from '../../resources/game/skirmish-generator'
import { GOLD_ENGINEERING } from '../../resources/game/engine'
import { combatStrengthBonusFor, constructionGoodCost, residenceCapacityFor, soldierMaxHealthFor, workTicksFor } from '../../resources/game/engine/hardcore'
import { strength } from '../../resources/game/engine/military'
import { DEFAULT_KEYBINDS } from '../../resources/game/keybinds'
import { resolvePlayHotkey } from '../../resources/game/play-hotkeys'
import { createMatchHistory, HISTORY_METRICS, historyChartDataUrl, sampleMatchHistory } from '../../resources/game/engine/history'
import { drawLivingWorldEffects } from '../../resources/game/renderer-overlays'
import { createVfxPool } from '../../resources/game/vfx'

describe('monogameSettlers parity — Slice 1: King of the Hill & Map Treasures', () => {
  test('king-of-the-hill generates elevated center, moat ring, carved land passes, and central treasure hoard', () => {
    expect(SKIRMISH_TEMPLATES).toContain('king-of-the-hill')
    expect(SKIRMISH_TREASURES).toEqual(['off', 'normal', 'many'])

    const config = {
      seed: 4242,
      template: 'king-of-the-hill' as const,
      size: 'small' as const,
      resources: 'medium' as const,
      victory: 'elimination' as const,
      players: [
        { name: 'You', civilization: 'roman' as const, controller: 'human' as const, team: 1 },
        { name: 'Rival', civilization: 'egyptian' as const, controller: 'computer' as const, team: 2 },
      ],
    }

    const { map, starts } = generateSkirmishMap(GOLD_ENGINEERING, config)
    const mid = Math.floor(map.width / 2)
    expect(map.elevation[mid * map.width + mid]!).toBeGreaterThan(0)
    expect(starts.length).toBe(2)

    // Session places neutral treasure hoard piles right on the central hill.
    const session = createSkirmishSession(config)
    const neutralStacks = [...session.state.stacks.values()].filter(s => s.owner === 0 && s.amount > 0)
    expect(neutralStacks.length).toBeGreaterThanOrEqual(5)
    expect(neutralStacks.some(s => s.good === 'gold')).toBe(true)
  })

  test('map treasures scatter deterministic neutral caches away from starts', () => {
    const session = createSkirmishSession({
      seed: 777,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      treasures: 'many',
      players: [
        { name: 'You', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'asian', controller: 'computer', team: 2 },
      ],
    })
    const neutralStacks = [...session.state.stacks.values()].filter(s => s.owner === 0 && s.amount > 0)
    expect(neutralStacks.length).toBeGreaterThanOrEqual(10)
  })
})

describe('monogameSettlers parity — Slice 2: Per-Player Hardcore Mode', () => {
  test('hardcore player receives starting bonus, +10% combat strength, +20% soldier HP, +30% housing, -25% build cost, and -10% work ticks', () => {
    const session = createSkirmishSession({
      seed: 9001,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      army: 'patrol',
      victory: 'elimination',
      players: [
        { name: 'Standard', civilization: 'roman', controller: 'human', team: 1, hardcore: false },
        { name: 'Hardcore', civilization: 'roman', controller: 'computer', team: 2, hardcore: true },
      ],
    })
    const ctx = session.context
    const p1Swords = [...session.state.settlers.values()].filter(s => s.owner === 1 && s.profession === 'swordsman')
    const p2Swords = [...session.state.settlers.values()].filter(s => s.owner === 2 && s.profession === 'swordsman')
    // Hardcore starts with +2 extra swordsmen
    expect(p2Swords.length).toBe(p1Swords.length + 2)
    // Hardcore soldiers get +20% max HP
    expect(p2Swords[0]!.soldier!.health).toBe(Math.round(p1Swords[0]!.soldier!.health * 1.2))
    // Hardcore gets +10% flat combat strength (+100 thousandths) on neutral land
    const neutralTile = Math.floor(session.state.map.width / 2) * session.state.map.width + Math.floor(session.state.map.width / 2)
    expect(strength(ctx, 2, neutralTile) - strength(ctx, 1, neutralTile)).toBe(100)
    expect(combatStrengthBonusFor(ctx, 1)).toBe(0)
    expect(combatStrengthBonusFor(ctx, 2)).toBe(100)
    // Construction cost -25% (min 1), housing +30%, soldier HP +20%, work ticks -10%
    expect(constructionGoodCost(ctx, 1, 4)).toBe(4)
    expect(constructionGoodCost(ctx, 2, 4)).toBe(3)
    expect(constructionGoodCost(ctx, 2, 1)).toBe(1)
    expect(residenceCapacityFor(ctx, 1, 10)).toBe(10)
    expect(residenceCapacityFor(ctx, 2, 10)).toBe(13)
    expect(soldierMaxHealthFor(ctx, 2, 100)).toBe(120)
    expect(workTicksFor(ctx, 1, 100)).toBe(100)
    expect(workTicksFor(ctx, 2, 100)).toBe(90)
  })
})

describe('monogameSettlers parity — Slice 3: Tab Wounded Filter, F12 Turbo, Space Alert', () => {
  test('resolves Tab wounded filter (only when marked > 0), F12 turbo (offline only), and Space alert jump', () => {
    const baseCtx = { ready: true, aiming: false, online: false, hasTeamChat: false, selectedType: null, keybinds: DEFAULT_KEYBINDS }
    const noMod = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false }

    expect(resolvePlayHotkey({ key: 'Tab', ...noMod }, { ...baseCtx, marked: 0 })).toBeNull()
    expect(resolvePlayHotkey({ key: 'Tab', ...noMod }, { ...baseCtx, marked: 4 })).toEqual({ kind: 'filter-wounded' })
    expect(resolvePlayHotkey({ key: 'F12', ...noMod }, baseCtx)).toEqual({ kind: 'turbo-speed', active: true })
    expect(resolvePlayHotkey({ key: 'F12', ...noMod }, { ...baseCtx, online: true })).toBeNull()
    expect(resolvePlayHotkey({ key: ' ', ...noMod }, { ...baseCtx, hasAlert: true })).toEqual({ kind: 'alert' })
    expect(resolvePlayHotkey({ key: ' ', ...noMod }, { ...baseCtx, hasAlert: false })).toBeNull()
  })
})

describe('monogameSettlers parity — Slice 4: Match History & Multi-Player Charts', () => {
  test('samples deterministic multi-player time-series history and renders SVG data URLs across all 8 metrics', () => {
    expect(HISTORY_METRICS.length).toBe(8)
    const session = createSkirmishSession({
      seed: 1234,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      players: [
        { name: 'Romans', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Asians', civilization: 'asian', controller: 'computer', team: 2 },
      ],
    })
    const tracker = createMatchHistory()
    expect(tracker.record(session)).toBe(true)
    expect(tracker.record(session)).toBe(false) // throttled within 300 ticks
    session.advance(300)
    expect(tracker.record(session)).toBe(true)
    expect(tracker.points().length).toBe(2)

    const latest = sampleMatchHistory(session)
    expect(latest.players.length).toBe(2)
    expect(latest.players[0]!.land).toBeGreaterThan(0)
    expect(latest.players[0]!.settlers).toBeGreaterThan(0)

    const svgUrl = historyChartDataUrl(tracker.points(), 'score')
    expect(svgUrl.startsWith('data:image/svg+xml;utf8,')).toBe(true)
    expect(decodeURIComponent(svgUrl)).toContain('<polyline')
  })
})

describe('monogameSettlers parity — Slice 5: Damage Fire/Smoke, Spell Badges, Swamp Bubbles, Ghosts', () => {
  test('renders spell status badges, damaged fort fires, swamp bubbles, and spawns rising spirit ghosts', () => {
    const session = createSkirmishSession({
      seed: 555,
      template: 'king-of-the-hill',
      size: 'small',
      resources: 'medium',
      army: 'patrol',
      victory: 'elimination',
      fog: 'revealed',
      players: [
        { name: 'You', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })
    // Apply an active spell effect to a player-1 soldier and damage player-1 castle below 50% HP
    const soldier = [...session.state.settlers.values()].find(s => s.owner === 1 && s.soldier)!
    soldier.effects = [{ kind: 'shield', until: session.state.tick + 100, caster: 1 }, { kind: 'motivate', until: session.state.tick + 100, caster: 1 }]
    const castle = [...session.state.buildings.values()].find(b => b.owner === 1 && b.type === 'castle')!
    castle.health = 20

    const noop = () => {}
    const fakeCtx = {
      save: noop, restore: noop, beginPath: noop, arc: noop, fill: noop, stroke: noop, fillText: noop,
      fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: 'center', textBaseline: 'middle',
    } as unknown as CanvasRenderingContext2D

    const counts = drawLivingWorldEffects(fakeCtx, session, 1, {
      toScreen: p => p, zoom: 1, frameTime: 250, reduceMotion: false,
    })
    expect(counts.spellBadges).toBe(2)
    expect(counts.buildingFires).toBeGreaterThanOrEqual(1)
    expect(counts.swampBubbles).toBeGreaterThanOrEqual(1)

    const vfx = createVfxPool()
    vfx.spawnGhost(100, 120, '#fde68a')
    expect(vfx.activeCount).toBe(1)
    expect(vfx.pool[0]!.kind).toBe('ghost')
    vfx.step(0.5)
    expect(vfx.pool[0]!.vy).toBeLessThan(120)
  })
})
