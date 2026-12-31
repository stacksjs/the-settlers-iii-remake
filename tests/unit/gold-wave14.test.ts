import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { deedProgressSummary, evaluateDeedUnlocks, ROYAL_DEEDS } from '../../resources/game/achievements'
import { buildSeedChallengeUrl, renderBattleCardSvg } from '../../resources/game/battle-card'
import { clockTime } from '../../resources/game/controller-diagnostics'
import { nextUrgentMissingTool } from '../../resources/game/controller-tactics'
import { createSession, findStart, generateMap, ROMAN_ENGINEERING } from '@stacksjs/ts-game-engine/simulation'
import { captureNativeSettlementPngDataUrl, createNativeSettlement, installNativeLifecycleAutosave } from '../../resources/game/native-surface'
import { evaluatePlacementYield } from '@stacksjs/ts-game-engine/analysis/placement-yield'
import { buildCommandPaletteItems } from '../../resources/game/play-palette'
import { encodeArgbFramebufferToPng, encodeArgbFramebufferToPngDataUrl } from '@stacksjs/ts-game-engine/rendering/png-encode'
import { drawLivingWorldEffects, drawPlacementWorkingAreaRing } from '@stacksjs/ts-game-engine/rendering/renderer-overlays'

const ROOT = join(import.meta.dir, '../..')

function createMockCanvasContext() {
  const ops: string[] = []
  const ctx = {
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    lineDashOffset: 0,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save: () => ops.push('save'),
    restore: () => ops.push('restore'),
    beginPath: () => ops.push('beginPath'),
    closePath: () => ops.push('closePath'),
    moveTo: () => ops.push('moveTo'),
    lineTo: () => ops.push('lineTo'),
    arc: () => ops.push('arc'),
    ellipse: () => ops.push('ellipse'),
    stroke: () => ops.push('stroke'),
    fill: () => ops.push('fill'),
    fillRect: () => ops.push('fillRect'),
    strokeRect: () => ops.push('strokeRect'),
    fillText: (text: string) => ops.push(`fillText:${text}`),
    measureText: (text: string) => ({ width: text.length * 6 }),
    setLineDash: () => ops.push('setLineDash'),
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops }
}

describe('Gold Wave 14 — Native PNG/Daily, Achievements, Auto-Toolsmith, Overlays, Battle Cards & Modularization', () => {
  test('pure PNG encoder outputs valid PNG signature, dimensions, and base64 data URL from ARGB framebuffer', () => {
    const pixels = new Uint32Array([0xFFFF0000, 0xFF00FF00, 0xFF0000FF, 0xFFFFFFFF])
    const png = encodeArgbFramebufferToPng(pixels, 2, 2)
    expect(Array.from(png.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
    // Width = 2, Height = 2 in big-endian inside IHDR (bytes 16..23)
    expect(png[19]).toBe(2)
    expect(png[23]).toBe(2)
    const dataUrl = encodeArgbFramebufferToPngDataUrl(pixels, 2, 2)
    expect(dataUrl.startsWith('data:image/png;base64,iVBORw0KGgo')).toBe(true)
  })

  test('native settlement captures live PNG data URL, loads Daily Trial, and saves on lifecycle background event', () => {
    const settlement = createNativeSettlement({ presetId: 'roman-heartland' })
    try {
      const pngUrl = captureNativeSettlementPngDataUrl(settlement)
      expect(pngUrl.startsWith('data:image/png;base64,iVBORw0KGgo')).toBe(true)

      const dailySnap = settlement.loadDailyTrial()
      expect(dailySnap.skirmishActive).toBe(true)
      expect(dailySnap.seed).toBeGreaterThanOrEqual(100_000)

      const listeners: Record<string, () => void> = {}
      const g = globalThis as { craft?: { app?: { on?: (ev: string, fn: () => void) => () => void } } }
      const prev = g.craft
      let savedCalls = 0
      const origSaveSlot = settlement.saveSlot
      settlement.saveSlot = ((name: string) => { savedCalls++; return origSaveSlot(name) }) as typeof settlement.saveSlot
      try {
        g.craft = {
          app: {
            on: (ev, fn) => {
              listeners[ev] = fn
              return () => { delete listeners[ev] }
            },
          },
        }
        const uninstall = installNativeLifecycleAutosave(settlement)
        expect(typeof listeners.background).toBe('function')
        listeners.background!()
        expect(savedCalls).toBe(1)
        uninstall()
        expect(listeners.background).toBeUndefined()
      }
      finally {
        settlement.saveSlot = origSaveSlot
        if (prev === undefined) delete g.craft
        else g.craft = prev
      }
    }
    finally {
      settlement.dispose()
    }
  })

  test('Royal Deeds evaluates classic Settlers III milestones and summarizes progress accurately', () => {
    expect(ROYAL_DEEDS.length).toBeGreaterThanOrEqual(16)
    const earned = evaluateDeedUnlocks({
      buildings: 12,
      population: 85,
      goldBars: 24,
      soldiers: 25,
      maxSoldierRank: 3,
      mannaProduced: 130,
      ships: 2,
      siegeEngines: 1,
      territoryTiles: 1600,
      hasSawmill: true,
      hasStonecutter: true,
      hasIronSmelter: true,
      hasTemple: true,
      outcome: 'won',
      dailyStreak: 4,
      campaignsCompleted: 6,
    })
    expect(earned).toContain('first-timber')
    expect(earned).toContain('golden-treasury')
    expect(earned).toContain('champion-rank')
    expect(earned).toContain('daily-streak-3')
    expect(earned).toContain('campaign-veteran')

    const progress = deedProgressSummary(Object.fromEntries(earned.map(id => [id, '2026-12-28T00:00:00Z'])))
    expect(progress.unlockedCount).toBe(earned.length)
    expect(progress.points).toBeGreaterThan(200)
    expect(progress.maxPoints).toBeGreaterThanOrEqual(progress.points)
  })

  test('nextUrgentMissingTool detects missing craftable tool when active toolsmith exists', () => {
    const map = generateMap(ROMAN_ENGINEERING, 64, 64, 42)
    const start = findStart(ROMAN_ENGINEERING, map, { x: 32, y: 32 })!
    const session = createSession({ seed: 42, map, rules: ROMAN_ENGINEERING, players: [{ name: 'Rome', civilization: 'roman', controller: 'human', start }] })

    // Without a toolsmith, guard stays silent
    expect(nextUrgentMissingTool(session, 1)).toBeNull()

    // Add an active toolsmith and an unstaffed stonecutter with 0 pickaxes in stock
    const keep = [...session.state.buildings.values()][0]!
    session.state.buildings.set(99001, {
      ...keep, id: 99001, type: 'toolsmith', x: start.x + 2, y: start.y, phase: 'active',
      suspended: false, worker: 1, shortage: null, cycle: 0,
    })
    session.state.buildings.set(99002, {
      ...keep, id: 99002, type: 'stonecutter', x: start.x + 4, y: start.y, phase: 'active',
      suspended: false, worker: 0, shortage: null, cycle: 0,
    })
    // Drain any starting pickaxes so stock is 0
    for (const st of session.state.stacks.values()) {
      if (st.owner === 1 && st.good === 'pickaxe') st.amount = 0
    }
    expect(nextUrgentMissingTool(session, 1)).toBe('pickaxe')
  })

  test('placement yield grades, working-area ring, and living-world overlays render cleanly', () => {
    const map = generateMap(ROMAN_ENGINEERING, 64, 64, 42)
    const start = findStart(ROMAN_ENGINEERING, map, { x: 32, y: 32 })!
    const session = createSession({ seed: 42, map, rules: ROMAN_ENGINEERING, players: [{ name: 'Rome', civilization: 'roman', controller: 'human', start }] })
    const proj = { toScreen: (p: { x: number, y: number }) => p, zoom: 1, frameTime: 500, reduceMotion: false }

    const y = evaluatePlacementYield(session, 1, 'woodcutter', start)
    expect(y).not.toBeNull()
    expect(['S', 'A', 'B', 'C']).toContain(y!.grade)
    expect(y!.radius).toBeGreaterThan(0)

    const { ctx: ringCtx, ops: ringOps } = createMockCanvasContext()
    expect(drawPlacementWorkingAreaRing(ringCtx, session, 1, 'woodcutter', start, proj)).toBe(true)
    expect(ringOps.includes('ellipse')).toBe(true)
    expect(ringOps.some(o => o.startsWith('fillText:'))).toBe(true)

    session.state.settlers.set(99201, {
      id: 99201, owner: 1, profession: 'swordsman', tool: 'sword', x: start.x, y: start.y, dir: 0, action: 'idle',
      next: start.y * 64 + start.x, path: [], step: 0, stepTicks: 0, waited: 0, retries: 0, holding: true, cargo: null, program: null,
      workplace: 0, inside: 0, diagnostic: null,
      soldier: { rank: 3, health: 160, order: -1, attack: 0, garrison: 0, cooldown: 0 },
    })
    const groups = new Map<number, number>([[99201, 1]])
    const keep = [...session.state.buildings.values()][0]!
    session.state.buildings.set(99100, {
      ...keep, id: 99100, type: 'healer', x: start.x, y: start.y, phase: 'active',
      suspended: false, worker: 1, shortage: null, cycle: 12,
    })
    const { ctx: fxCtx, ops: fxOps } = createMockCanvasContext()
    const stats = drawLivingWorldEffects(fxCtx, session, 1, proj, groups)
    expect(stats.championAuras).toBeGreaterThanOrEqual(1)
    expect(stats.groupBadges).toBeGreaterThanOrEqual(1)
    expect(stats.healerPulses).toBe(1)
    expect(fxOps.includes('fillText:+HP')).toBe(true)
    expect(fxOps.includes('fillText:1')).toBe(true)
  })

  test('battle card SVG, seed challenge URLs, command palette sync, diagnostics & TopCommandBar modularization hold', () => {
    const url = buildSeedChallengeUrl('https://settlers-remake.app', { seed: 777123, civilization: 'egyptian', mode: 'skirmish', template: 'mirror' })
    expect(url).toBe('https://settlers-remake.app/play?seed=777123&civ=egyptian&mode=skirmish&template=mirror')
    expect(buildSeedChallengeUrl('https://settlers-remake.app/', { seed: 1, mode: 'daily' })).toBe('https://settlers-remake.app/play?daily=1')

    const svg = renderBattleCardSvg({
      outcome: 'won',
      commander: 'Augustus <Imperator>',
      civilization: 'roman',
      mapName: 'Mirror Arena',
      seed: 777123,
      score: 18450,
      duration: '14:22',
      settlers: 112,
      buildings: 28,
      soldiers: 34,
      goldBars: 22,
      territoryTiles: 1940,
    })
    expect(svg).toContain('width="1200" height="630"')
    expect(svg).toContain('VICTORY CHRONICLE')
    expect(svg).toContain('Augustus &lt;Imperator&gt;')
    expect(svg).toContain('18,450')
    expect(svg).toContain('settlers-remake.app')

    const noop = () => {}
    const palette = buildCommandPaletteItems([], 'auto', {
      label: (_k, en) => en ?? '',
      chooseBuilding: noop,
      draftSpecialists: noop,
      toggleStatusOverlay: noop,
      jumpAlert: noop,
      setRallyPoint: noop,
      startPatrolTool: noop,
      toggleAutoHealWounded: noop,
      toggleAutoPromote: noop,
      toggleAutoToolsmith: noop,
      recallFleet: noop,
      jumpIdleUnit: noop,
      demolishDepletedMines: noop,
      openCodex: noop,
      applyDoctrine: noop,
    }, 20)
    expect(palette.some(p => p.key === 'act:autopromote')).toBe(true)
    expect(palette.some(p => p.key === 'act:autotool')).toBe(true)

    expect(clockTime(125)).toBe('2:05')
    expect(existsSync(join(ROOT, 'resources/components/game/TopCommandBar.stx'))).toBe(true)
    expect(readFileSync(join(ROOT, 'resources/views/play.stx'), 'utf8')).toContain("@include('../components/game/TopCommandBar')")
    expect(readFileSync(join(ROOT, 'resources/views/multiplayer.stx'), 'utf8')).toContain('rollHostSeed')
  })
})
