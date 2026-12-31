import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { computeEconomyRates, computeFightingPower, diagnoseSupplyChains } from '../../resources/game/analytics'
import { newSession } from '../../resources/game/controller'
import { garrisons } from '../../resources/game/garrisons'
import { ensureLocaleLoaded, GAME_MESSAGES, t } from '../../resources/game/i18n'
import { alphaLut, drawLivingWorldEffects, drawMagicEyeOverlay, rgbaAt, type ScreenProjector } from '../../resources/game/renderer-overlays'
import { tradeNetwork } from '../../resources/game/trade-planner'

const ROOT = resolve(import.meta.dir, '../..')

function createMockCtx() {
  const noop = () => {}
  let ellipses = 0
  let arcs = 0
  let fills = 0
  let strokes = 0
  const ctx = {
    save: noop,
    restore: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    fillRect: noop,
    strokeRect: noop,
    fillText: noop,
    setLineDash: noop,
    measureText: () => ({ width: 24 }),
    ellipse: () => { ellipses++ },
    arc: () => { arcs++ },
    fill: () => { fills++ },
    stroke: () => { strokes++ },
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineDashOffset: 0,
    textAlign: 'center',
    textBaseline: 'middle',
  } as unknown as CanvasRenderingContext2D
  return {
    ctx,
    counts: () => ({ ellipses, arcs, fills, strokes }),
  }
}

describe('HUD analytics optimization, zero-churn renderer LUTs, 1998 world visuals, and lazy locale packs', () => {
  test('analytics, tradeNetwork early-exit, and garrisons produce exact live figures', () => {
    const s = newSession(42, 'roman')
    const fp = computeFightingPower(s, 1)
    expect(fp.homePercent).toBeGreaterThanOrEqual(50)
    expect(fp.foreignPercent).toBeGreaterThanOrEqual(40)
    expect(fp.homeGroundBonusPercent).toBe(Math.max(0, fp.homePercent - fp.foreignPercent))

    const chains = diagnoseSupplyChains(s, 1)
    expect(chains.map(c => c.id)).toEqual(['timber', 'tools', 'weapons', 'food', 'gold'])
    expect(chains[0]?.status).toBe('missing')

    const rates = computeEconomyRates(s, 1)
    expect(Array.isArray(rates)).toBe(true)

    // No active harbors, marketplaces, donkeys, ships, or pioneer plots on fresh start -> fast empty trade network
    const trade = tradeNetwork(s, 1)
    expect(trade.origins).toEqual([])
    expect(trade.terminals).toEqual([])
    expect(trade.routes).toEqual([])
    expect(trade.donkeys).toBe(0)
    expect(trade.width).toBe(s.state.map.width)
    expect(trade.height).toBe(s.state.map.height)

    // Fresh castle has an active garrisonable fort with capacity; player with zero active forts hits early-exit cleanly
    const forts = garrisons(s, 1)
    expect(forts.length).toBeGreaterThanOrEqual(1)
    expect(forts[0]!.total).toBeGreaterThan(0)
    expect(forts[0]!.roles.length).toBe(2)
    expect(garrisons(s, 99)).toEqual([])
    s.dispose()
  })

  test('alphaLut/rgbaAt clamp cleanly and renderer hot paths contain zero dynamic per-frame rgba templates', () => {
    const lut = alphaLut('255, 224, 138', 32)
    expect(lut.length).toBe(32)
    expect(rgbaAt(lut, -1)).toBe('rgba(255, 224, 138, 0.000)')
    expect(rgbaAt(lut, 2)).toBe('rgba(255, 224, 138, 1.000)')
    expect(rgbaAt(lut, 0.5)).toMatch(/^rgba\(255, 224, 138, 0\.\d{3}\)$/)

    const rendererSrc = readFileSync(resolve(ROOT, 'resources/game/renderer.ts'), 'utf8')
    const overlaysSrc = readFileSync(resolve(ROOT, 'resources/game/renderer-overlays.ts'), 'utf8')
    const dynamicRgba = (src: string) => src
      .split('\n')
      .filter(line => /rgba\([^)]*\$\{/.test(line) && !line.includes('Array.from('))
    expect(dynamicRgba(rendererSrc)).toEqual([])
    expect(dynamicRgba(overlaysSrc)).toEqual([])
  })

  test('drawMagicEyeOverlay renders active owner eyes with arcane radius & duration arc and skips enemy/expired eyes', () => {
    const s = newSession(42, 'roman')
    const { width } = s.state.map
    const ownTile = 48 * width + 48
    const enemyTile = 44 * width + 44
    s.state.eyes = [
      { player: 1, tile: ownTile, radius: 10, until: s.state.tick + 200 },
      { player: 1, tile: ownTile + 1, radius: 8, until: s.state.tick }, // expired
      { player: 2, tile: enemyTile, radius: 10, until: s.state.tick + 200 }, // foreign
    ]
    const { ctx, counts } = createMockCtx()
    const proj: ScreenProjector = {
      toScreen: p => p,
      zoom: 1,
      frameTime: 5000,
      reduceMotion: false,
      width: 1280,
      height: 720,
      camX: 0,
      camY: 0,
    }
    const drawn = drawMagicEyeOverlay(ctx, s, 1, proj)
    expect(drawn).toBe(1)
    expect(counts().ellipses).toBe(1)
    expect(counts().arcs).toBe(1)
    expect(counts().strokes).toBe(2)
    s.dispose()
  })

  test('drawLivingWorldEffects supports viewport row culling and renders 3-tier damaged building fire/smoke', () => {
    const s = newSession(42, 'roman')
    const castle = [...s.state.buildings.values()].find(b => b.owner === 1)!
    castle.health = 15 // Tier 3 (<20% HP) critical damage
    const { ctx, counts } = createMockCtx()
    const fullProj: ScreenProjector = {
      toScreen: p => p,
      zoom: 1,
      frameTime: 4000,
      reduceMotion: false,
    }
    const fullRes = drawLivingWorldEffects(ctx, s, 1, fullProj)
    expect(fullRes.buildingFires).toBe(1)
    expect(counts().fills).toBeGreaterThanOrEqual(4) // smoke + main flame + inner core + secondary flame

    // Row bounds far outside the castle cull it cleanly
    const culledProj: ScreenProjector = {
      ...fullProj,
      yMin: 0,
      yMax: 4,
    }
    const culledRes = drawLivingWorldEffects(ctx, s, 1, culledProj)
    expect(culledRes.buildingFires).toBe(0)
    s.dispose()
  })

  test('non-English locale packs exist on disk, hydrate synchronously in Bun, and SW v35 caches /data/', async () => {
    for (const locale of ['de', 'fr', 'pl'] as const) {
      const file = resolve(ROOT, `public/data/i18n-${locale}.json`)
      expect(existsSync(file)).toBe(true)
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>
      expect(Object.keys(parsed).length).toBeGreaterThan(50)
      expect(await ensureLocaleLoaded(locale)).toBe(true)
      expect(Object.keys(GAME_MESSAGES[locale]).length).toBe(Object.keys(parsed).length)
    }
    expect(t('building.sawmill', 'de')).toBe('Sägewerk')
    expect(t('building.sawmill', 'fr')).toBe('Scierie')

    const sw = readFileSync(resolve(ROOT, 'public/sw.js'), 'utf8')
    expect(sw).toMatch(/const CACHE_NAME = 'settlers-iii-remake-v3[5-9]'/)
    expect(sw).toContain("pathname.startsWith('/data/')")
  })
})
