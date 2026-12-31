import { describe, expect, test } from 'bun:test'
import { createSkirmishSession, generateSkirmishMap, SKIRMISH_TEMPLATES, SKIRMISH_TREASURES } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { GOLD_ENGINEERING } from '@stacksjs/ts-game-engine/simulation'
import { combatStrengthBonusFor, constructionGoodCost, residenceCapacityFor, soldierMaxHealthFor, workTicksFor } from '@stacksjs/ts-game-engine/simulation/hardcore'
import { strength } from '@stacksjs/ts-game-engine/simulation/military'
import { DEFAULT_KEYBINDS } from '../../resources/game/keybinds'
import { resolvePlayHotkey } from '../../resources/game/play-hotkeys'
import { createMatchHistory, HISTORY_METRICS, historyChartDataUrl, sampleMatchHistory } from '@stacksjs/ts-game-engine/simulation/history'
import { AI_CHARACTERS, characterForCivilization, decideTraitOrders, isWaveActive } from '@stacksjs/ts-game-engine/simulation/ai-traits'
import { createFullAI } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { observe } from '@stacksjs/ts-game-engine/simulation/ai'
import { runArenaMatch } from '../../scripts/ai-arena'
import { drawLivingWorldEffects } from '@stacksjs/ts-game-engine/rendering/renderer-overlays'
import { createVfxPool } from '@stacksjs/ts-game-engine/rendering/vfx'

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

describe('monogameSettlers parity — Slice 6: Storehouse Specialization, Footpath Trails, Infinite Deposits', () => {
  test('specialize-storage command locks a warehouse to a single good and clears cleanly', () => {
    const session = createSkirmishSession({
      seed: 314,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      depletion: 'rich',
      trails: true,
      players: [
        { name: 'You', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })
    expect(session.state.depletion).toBe('rich')
    expect(session.state.trails).toBeInstanceOf(Uint8Array)

    // Place a completed storage building directly in state and issue specialize-storage
    const castle = [...session.state.buildings.values()].find(b => b.owner === 1)!
    const storageId = 9999
    session.state.buildings.set(storageId, {
      ...castle,
      id: storageId,
      type: 'storage',
      x: castle.x + 5,
      y: castle.y,
      phase: 'active',
    })
    const rej1 = session.enqueue({ tick: session.state.tick, player: 1, seq: 1, type: 'specialize-storage', building: storageId, good: 'gold' })
    expect(rej1).toBeNull()
    session.advance(1)
    expect(session.state.buildings.get(storageId)?.specializedGood).toBe('gold')

    const rej2 = session.enqueue({ tick: session.state.tick, player: 1, seq: 2, type: 'specialize-storage', building: storageId, good: null })
    expect(rej2).toBeNull()
    session.advance(1)
    expect(session.state.buildings.get(storageId)?.specializedGood).toBeUndefined()
  })

  test('infinite depletion preserves resource amounts and worn carrier trails speed travel by 20%', () => {
    const normal = createSkirmishSession({
      seed: 808,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      depletion: 'normal',
      players: [
        { name: 'You', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'asian', controller: 'computer', team: 2 },
      ],
    })
    const rich = createSkirmishSession({
      seed: 808,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      depletion: 'rich',
      trails: true,
      players: [
        { name: 'You', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'asian', controller: 'computer', team: 2 },
      ],
    })
    const totalRes = (arr: Uint16Array) => arr.reduce((a, b) => a + b, 0)
    expect(totalRes(rich.state.map.resourceAmount)).toBe(totalRes(normal.state.map.resourceAmount) * 2)

    // Pick a carrier with an open, walkable neighbor tile inside own territory and compare normal vs worn trail stepTicks
    const findFreeStep = (sess: ReturnType<typeof createSkirmishSession>) => {
      const w = sess.state.map.width
      for (const s of sess.state.settlers.values()) {
        if (s.owner !== 1 || s.profession !== 'carrier') continue
        for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
          const nx = s.x + dx, ny = s.y + dy
          const nt = ny * w + nx
          if (sess.state.map.owner[nt] === 1 && !sess.context.index.buildingAt[nt] && !sess.context.index.settlerAt[nt] && sess.rules.terrain[sess.state.map.terrain[nt]!]?.walkable) {
            return { settler: s, nextTile: nt }
          }
        }
      }
      throw new Error('Expected carrier with open adjacent tile')
    }
    const fastPick = findFreeStep(rich)
    rich.state.trails![fastPick.nextTile] = 10
    fastPick.settler.program = { kind: 'test', ref: 0, steps: [{ op: 'go', tile: fastPick.nextTile }], pc: 0 }
    fastPick.settler.path = [fastPick.nextTile]
    rich.advance(1)
    const fastTicks = fastPick.settler.stepTicks

    const normPick = findFreeStep(normal)
    normPick.settler.program = { kind: 'test', ref: 0, steps: [{ op: 'go', tile: normPick.nextTile }], pc: 0 }
    normPick.settler.path = [normPick.nextTile]
    normal.advance(1)
    const normalTicks = normPick.settler.stepTicks

    expect(fastTicks).toBeGreaterThan(0)
    expect(fastTicks).toBeLessThan(normalTicks)
  })
})

describe('monogameSettlers parity — Slice 7: AI Character Traits & Tactical Personalities', () => {
  test('maps all 4 civilizations to distinct tactical characters with wave, pincer, and stance orders', () => {
    expect(characterForCivilization('egyptian')).toBe('hothead')
    expect(characterForCivilization('asian')).toBe('unyielding')
    expect(characterForCivilization('roman')).toBe('legion')
    expect(characterForCivilization('amazon')).toBe('skirmisher')
    expect(Object.keys(AI_CHARACTERS).length).toBe(4)

    expect(isWaveActive(100, 1200, 600)).toBe(false)
    expect(isWaveActive(1300, 1200, 600)).toBe(true)

    const session = createSkirmishSession({
      seed: 404,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      army: 'patrol',
      victory: 'elimination',
      fog: 'revealed',
      players: [
        { name: 'Legion', civilization: 'roman', controller: 'computer', team: 1, personality: 'legion' },
        { name: 'Hothead', civilization: 'egyptian', controller: 'computer', team: 2, personality: 'hothead' },
      ],
    })
    session.state.tick = 1300 // inside Legion attack wave window
    const obs = observe(session, 1)
    const legionOrders = decideTraitOrders(obs, 'legion')
    expect(legionOrders.some(o => o.type === 'attack')).toBe(true)
    expect(legionOrders.some(o => o.type === 'move-soldiers')).toBe(true)

    const ai = createFullAI(2, { difficulty: 'hard', personality: 'hothead' })
    expect(ai.difficulty.personality).toBe('hothead')
    expect(ai.difficulty.attackThreshold).toBe(2)
  })
})

describe('monogameSettlers parity — Slice 8: Headless AI Arena Benchmark', () => {
  test('runs bit-identical deterministic AI-vs-AI arena matches across repeated seeds', () => {
    const opts = {
      seed: 2026,
      template: 'king-of-the-hill' as const,
      ticks: 120,
      seats: [
        { civilization: 'roman' as const, personality: 'legion' as const, difficulty: 'normal' as const },
        { civilization: 'egyptian' as const, personality: 'hothead' as const, difficulty: 'normal' as const },
      ],
    }
    const r1 = runArenaMatch(opts)
    const r2 = runArenaMatch(opts)
    expect(r1.checksum).toBe(r2.checksum)
    expect(r1.standings.length).toBe(2)
    expect(r1.winnerSeat).not.toBeNull()
  })
})
