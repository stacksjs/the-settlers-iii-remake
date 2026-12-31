import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import desktopConfig from '../../config/desktop'
import mobileConfig from '../../config/mobile'
import { findIdleUnitLocations, nextAutoPromoteProfession, planFleetRecallOrders } from '../../resources/game/controller-tactics'
import { formatUtcMidnightCountdown, msUntilUtcMidnight } from '../../resources/game/daily-challenge'
import { createSession, findStart, generateMap, ROMAN_ENGINEERING } from '@stacksjs/ts-game-engine/simulation'
import type { Observation } from '@stacksjs/ts-game-engine/simulation/ai'
import { decideTributeDiplomacy, evaluateTributeGoodwill } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { DEFAULT_KEYBINDS } from '../../resources/game/keybinds'
import { triggerNativeNotificationHaptic } from '../../resources/game/native-surface'
import { resolvePlayHotkey } from '../../resources/game/play-hotkeys'
import { drawMinimapTacticalBeacons, drawPatrolWaypointOverlay, drawSupplyChainOverlay } from '@stacksjs/ts-game-engine/rendering/renderer-overlays'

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
    quadraticCurveTo: () => ops.push('quadraticCurveTo'),
    arc: () => ops.push('arc'),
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

describe('Gold Wave 13 — Native routing, visual overlays, tactics, AI diplomacy, SEO & CI', () => {
  test('mobile and desktop Craft configs register all 8 native screens including Workshop and Highscores', () => {
    const mobileIosRoutes = Object.keys(mobileConfig.ios?.nativeScreens ?? {})
    const mobileAndroidRoutes = Object.keys(mobileConfig.android?.nativeScreens ?? {})
    const desktopRoutes = Object.keys(desktopConfig.macos?.nativeScreens ?? {})
    for (const route of ['/', '/economy', '/campaigns', '/multiplayer', '/replays', '/workshop', '/highscores', '/settings']) {
      expect(mobileIosRoutes).toContain(route)
      expect(mobileAndroidRoutes).toContain(route)
      expect(desktopRoutes).toContain(route)
    }
    expect(mobileConfig.ios?.tabs?.length).toBe(5)
    expect(mobileConfig.ios?.tabs?.some(t => t.id === '/highscores')).toBe(true)
  })

  test('triggerNativeNotificationHaptic delegates safely to Craft haptics when present and ignores absence', () => {
    const calls: string[] = []
    const g = globalThis as { craft?: { haptics?: { notification?: (k: string) => void } } }
    const prev = g.craft
    try {
      delete g.craft
      expect(() => triggerNativeNotificationHaptic('success')).not.toThrow()
      g.craft = { haptics: { notification: (k: string) => calls.push(k) } }
      triggerNativeNotificationHaptic('success')
      triggerNativeNotificationHaptic('warning')
      triggerNativeNotificationHaptic('error')
      expect(calls).toEqual(['success', 'warning', 'error'])
    }
    finally {
      if (prev === undefined) delete g.craft
      else g.craft = prev
    }
  })

  test('drawMinimapTacticalBeacons renders dual-ring intruder alerts and Barracks Rally Flag diamond', () => {
    const { ctx, ops } = createMockCanvasContext()
    drawMinimapTacticalBeacons(ctx, 96, 2, 2, [{ x: 10, y: 12 }, { x: 20, y: 24 }], { x: 30, y: 32 })
    expect(ops.filter(o => o === 'arc').length).toBe(4)
    expect(ops.filter(o => o === 'lineTo').length).toBe(3)
    expect(ops.includes('fill')).toBe(true)
  })

  test('drawSupplyChainOverlay and drawPatrolWaypointOverlay handle empty and active selections cleanly', () => {
    const map = generateMap(ROMAN_ENGINEERING, 64, 64, 42)
    const start = findStart(ROMAN_ENGINEERING, map, { x: 32, y: 32 })!
    const session = createSession({ seed: 42, map, rules: ROMAN_ENGINEERING, players: [{ name: 'Rome', civilization: 'roman', controller: 'human', start }] })
    const { ctx, ops } = createMockCanvasContext()
    const proj = { toScreen: (p: { x: number, y: number }) => p, zoom: 1, frameTime: 100, reduceMotion: false }

    expect(drawSupplyChainOverlay(ctx, session, 1, null, proj)).toBe(0)
    expect(drawPatrolWaypointOverlay(ctx, session, 1, new Set(), proj)).toBe(0)

    const soldiers = [...session.state.settlers.values()].filter(s => s.owner === 1 && s.soldier)
    if (soldiers[0]) {
      soldiers[0].inside = 0
      soldiers[0].soldier!.patrol = [10 * 64 + 10, 14 * 64 + 14]
      const drawn = drawPatrolWaypointOverlay(ctx, session, 1, new Set([soldiers[0].id]), proj)
      expect(drawn).toBe(1)
      expect(ops.filter(o => o === 'arc').length).toBe(2)
    }
  })

  test('nextAutoPromoteProfession, planFleetRecallOrders, findIdleUnitLocations, and W hotkey work deterministically', () => {
    const map = generateMap(ROMAN_ENGINEERING, 64, 64, 101)
    const start = findStart(ROMAN_ENGINEERING, map, { x: 32, y: 32 })!
    const session = createSession({ seed: 101, map, rules: ROMAN_ENGINEERING, players: [{ name: 'Rome', civilization: 'roman', controller: 'human', start }] })

    // Initially manna is 0 -> no promotion
    expect(nextAutoPromoteProfession(session, 1)).toBeNull()
    const p1 = session.state.players[0]!
    const nextThreshold = session.view(1).religion?.next ?? 10
    p1.religion = { manna: nextThreshold + 5, produced: nextThreshold + 5, promotions: 0, levels: {}, templeLost: false }
    const prof = nextAutoPromoteProfession(session, 1)
    expect(prof).toBeTruthy()
    expect(['swordsman', 'pikeman', 'bowman']).toContain(prof!)

    // Idle unit finder detects idle geologist & donkey
    session.state.settlers.set(99901, {
      id: 99901, owner: 1, profession: 'geologist', tool: 'hammer', x: 12, y: 12, dir: 0, action: 'idle',
      next: 12 * 64 + 12, path: [], step: 0, stepTicks: 0, waited: 0, retries: 0, holding: true, cargo: null, program: null,
      workplace: 0, inside: 0, diagnostic: null,
    })
    session.state.donkeys = [{ id: 88801, owner: 1, x: 14, y: 14, dir: 0, health: 100, marketplace: 0, leg: 'idle', next: 14 * 64 + 14, path: [], step: 0, stepTicks: 0, cargo: null }]
    const idle = findIdleUnitLocations(session, 1)
    expect(idle.some(u => u.kind === 'geologist' && u.id === 99901)).toBe(true)
    expect(idle.some(u => u.kind === 'donkey' && u.id === 88801)).toBe(true)

    // Fleet recall returns empty when no ships exist
    expect(planFleetRecallOrders(session, 1)).toEqual([])

    // W hotkey resolves to idle-unit
    const act = resolvePlayHotkey(
      { key: 'w', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false },
      { ready: true, aiming: false, online: false, hasTeamChat: false, selectedType: null, keybinds: DEFAULT_KEYBINDS },
    )
    expect(act).toEqual({ kind: 'idle-unit' })
  })

  test('evaluateTributeGoodwill and decideTributeDiplomacy reward generous tribute with alliance offers', () => {
    const events = [
      { player: 2, type: 'diplomacy', text: 'Received 6 gold tribute from Rome' },
      { player: 2, type: 'diplomacy', text: 'Received 8 bread tribute from Rome' },
      { player: 1, type: 'diplomacy', text: 'Sent 8 bread tribute to Egypt' },
    ]
    const summary = evaluateTributeGoodwill(events, 2)
    expect(summary.totalGoods).toBe(14)
    expect(summary.shipments).toBe(2)
    expect(summary.bySender.Rome).toEqual({ goods: 14, shipments: 2 })

    const fakeObs = {
      player: 2,
      rules: ROMAN_ENGINEERING,
      view: {
        events,
        diplomacy: { '1:2': 'peace' },
        diplomacyOffers: { made: {}, received: {} },
      },
    } as unknown as Observation

    expect(decideTributeDiplomacy(fakeObs)).toEqual([{ type: 'diplomacy', target: 1, status: 'ally' }])

    // Does not emit when already offered or still at war
    const alreadyOffered = {
      ...fakeObs,
      view: { ...fakeObs.view, diplomacyOffers: { made: { '1': 'ally' }, received: {} } },
    } as unknown as Observation
    expect(decideTributeDiplomacy(alreadyOffered)).toEqual([])
  })

  test('UTC midnight countdown, SEO files, manifest shortcut, unused logo cleanup, and homepage/replay upgrades', () => {
    const sampleDate = new Date(Date.UTC(2026, 11, 28, 22, 30, 15))
    expect(msUntilUtcMidnight(sampleDate)).toBe((1 * 3600 + 29 * 60 + 45) * 1000)
    expect(formatUtcMidnightCountdown(sampleDate)).toBe('01h 29m 45s')

    const robots = readFileSync(join(ROOT, 'public/robots.txt'), 'utf8')
    expect(robots).toContain('Sitemap: https://settlers-remake.app/sitemap.xml')

    const sitemap = readFileSync(join(ROOT, 'public/sitemap.xml'), 'utf8')
    expect(sitemap).toContain('https://settlers-remake.app/replays')
    expect(sitemap).toContain('https://settlers-remake.app/highscores')

    const manifest = JSON.parse(readFileSync(join(ROOT, 'public/manifest.webmanifest'), 'utf8')) as { shortcuts: Array<{ url: string }> }
    expect(manifest.shortcuts.some(s => s.url === '/play?daily=1')).toBe(true)

    expect(existsSync(join(ROOT, 'public/images/logo.png'))).toBe(false)

    const indexHtml = readFileSync(join(ROOT, 'resources/views/index.stx'), 'utf8')
    expect(indexHtml).toContain('"@type": "VideoGame"')
    expect(indexHtml).toContain('/play?daily=1')
    expect(indexHtml).toContain('dailyCountdown()')

    const replaysHtml = readFileSync(join(ROOT, 'resources/views/replays.stx'), 'utf8')
    expect(replaysHtml).toContain('podiumLaurelDataUrl')
    expect(replaysHtml).toContain('civFilter')
    expect(replaysHtml).toContain('copyCatalogLink')
    expect(replaysHtml).not.toContain('—')

    const smoke = readFileSync(join(ROOT, 'scripts/deploy-smoke.ts'), 'utf8')
    expect(smoke).toContain('/replays')
    expect(smoke).toContain('/api/guilds?limit=1')
    expect(smoke).toContain('/images/advisors/roman-herald.webp')
    expect(smoke).toContain('/images/og/settlers-home.jpg')
  })
})
