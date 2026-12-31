import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { observe, stepAI } from '../../resources/game/engine'
import { createFullAI } from '../../resources/game/engine/ai-advanced'
import { REFERENCE_FACTIONS } from '../../resources/game/engine/reference-factions'
import { REFERENCE_ROMAN_EXTRAS } from '../../resources/game/engine/reference-roman-extras'
import { minimapPixels, minimapPixelsForSession } from '../../resources/game/minimap'
import { drawPatrolWaypointOverlay } from '../../resources/game/renderer-overlays'
import { scene } from '../../resources/game/scene'
import { createSkirmishSession } from '../../resources/game/skirmish-generator'

const root = resolve(import.meta.dir, '../..')

describe('Static scene caching, bundle trimming, minimap word-skipping, 1998 sprites, and tactical march paths', () => {
  test('reference-roman-extras matches reference-factions bit-for-bit and rules.ts drops the 160 KB table', () => {
    expect(REFERENCE_ROMAN_EXTRAS.dockyard).toEqual(REFERENCE_FACTIONS.roman.dockyard)
    expect(REFERENCE_ROMAN_EXTRAS.harbor).toEqual(REFERENCE_FACTIONS.roman.harbor)
    expect(REFERENCE_ROMAN_EXTRAS.donkey_farm).toEqual(REFERENCE_FACTIONS.roman.donkey_farm)
    expect(REFERENCE_ROMAN_EXTRAS.market_place).toEqual(REFERENCE_FACTIONS.roman.market_place)
    const rulesSrc = readFileSync(resolve(root, 'resources/game/engine/rules.ts'), 'utf8')
    expect(rulesSrc).toContain("from './reference-roman-extras'")
    expect(rulesSrc).not.toContain("from './reference-factions'")
    const ctrlSrc = readFileSync(resolve(root, 'resources/game/controller.ts'), 'utf8')
    expect(ctrlSrc).not.toContain("from './original-catalog'")
  })

  test('minimapPixelsForSession matches minimapPixels bit-for-bit and cross-tick staticCache preserves scene items', () => {
    const session = createSkirmishSession({
      seed: 42,
      size: 'medium',
      template: 'continent',
      resources: 'high',
      army: 'patrol',
      victory: 'elimination',
      fog: 'revealed',
      trails: true,
      players: [
        { name: 'Rome', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Egypt', civilization: 'egyptian', controller: 'computer', team: 2 },
        { name: 'Asia', civilization: 'asian', controller: 'computer', team: 3 },
        { name: 'Amazons', civilization: 'amazon', controller: 'computer', team: 4 },
      ],
    })
    const ais = [2, 3, 4].map(p => ({ ai: createFullAI(p, { difficulty: 'hard' }), seq: { next: 1 } }))
    for (let t = 0; t < 120; t++) {
      for (const a of ais) stepAI(session, a.ai, a.seq)
      session.advance(1)
    }
    const opts = { territory: 'players' as const, settlers: 'all' as const, buildings: true }
    expect(minimapPixelsForSession(session, 1, opts)).toEqual(minimapPixels(observe(session, 1), opts))

    const rows: [number, number] = [10, 45]
    const uncached = scene(session, { player: 1, rows })
    const key = 'test:vis:10-45'
    const first = scene(session, { player: 1, rows, staticCacheKey: key })
    const second = scene(session, { player: 1, rows, staticCacheKey: key })
    expect(first.length).toBe(uncached.length)
    expect(second.length).toBe(uncached.length)
    session.dispose()
  })

  test('Egyptian and Asian geologists emit their faction sprites while walking and surveying', () => {
    const session = createSkirmishSession({
      seed: 19,
      size: 'small',
      template: 'continent',
      resources: 'high',
      army: 'patrol',
      victory: 'elimination',
      fog: 'revealed',
      players: [
        { name: 'Egypt', civilization: 'egyptian', controller: 'human', team: 1 },
        { name: 'Asia', civilization: 'asian', controller: 'computer', team: 2 },
      ],
    })
    const b1 = [...session.state.buildings.values()].find(b => b.owner === 1)!
    const b2 = [...session.state.buildings.values()].find(b => b.owner === 2)!
    session.state.settlers.set(9001, {
      id: 9001, owner: 1, profession: 'geologist', tool: 'hammer',
      x: b1.x, y: b1.y, dir: 0, action: 'walking', next: -1, path: [], step: 0, stepTicks: 8,
      waited: 0, retries: 0, holding: false, workplace: 0, diagnostic: null, program: null, cargo: null, inside: 0,
    })
    session.state.settlers.set(9002, {
      id: 9002, owner: 2, profession: 'geologist', tool: 'hammer',
      x: b2.x, y: b2.y, dir: 0, action: 'working', next: -1, path: [], step: 10, stepTicks: 8,
      waited: 0, retries: 0, holding: false, workplace: 0, diagnostic: null, cargo: null, inside: 0,
      program: { kind: 'duty', ref: 0, pc: 0, steps: [{ op: 'work', ticks: 30 }] },
    })
    const items = scene(session, { player: 1, revealAll: true })
    const egyptGeo = items.find(i => i.kind === 'settler' && i.entity === 9001)
    const asianGeo = items.find(i => i.kind === 'settler' && i.entity === 9002)
    expect(egyptGeo?.sprite).toBe('egyptian/geologist')
    expect(asianGeo?.sprite).toBe('asian/specialist:geologist:work')
    session.dispose()
  })

  test('drawPatrolWaypointOverlay renders active multi-waypoint march routes and attack vectors', () => {
    const session = createSkirmishSession({
      seed: 11,
      size: 'small',
      template: 'continent',
      resources: 'high',
      army: 'patrol',
      victory: 'elimination',
      players: [
        { name: 'Rome', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Egypt', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })
    const soldier = [...session.state.settlers.values()].find(s => s.owner === 1 && s.soldier && !s.inside)!
    const w = session.state.map.width
    soldier.soldier!.order = Math.min(w * session.state.map.height - 1, (soldier.y + 3) * w + soldier.x + 2)
    soldier.soldier!.route = [Math.min(w * session.state.map.height - 1, (soldier.y + 5) * w + soldier.x + 4)]
    let lines = 0
    const fakeCtx = {
      save() {}, restore() {}, setLineDash() {}, beginPath() {}, moveTo() {}, lineTo() { lines++ }, stroke() {}, fill() {}, arc() {},
      set strokeStyle(_: string) {}, set fillStyle(_: string) {}, set lineWidth(_: number) {},
    } as unknown as CanvasRenderingContext2D
    const drawn = drawPatrolWaypointOverlay(fakeCtx, session, 1, new Set([soldier.id]), {
      toScreen: p => p, camX: 0, camY: 0, zoom: 1, frameTime: 0, reduceMotion: false,
    })
    expect(drawn).toBe(1)
    expect(lines).toBeGreaterThanOrEqual(2)
    session.dispose()
  })

  test('idle carriers, cargo structures, zero-gradient fallback, briefings compression, and SW v34 are wired', () => {
    const ren = readFileSync(resolve(root, 'resources/game/renderer.ts'), 'utf8')
    expect(ren).toContain('isIdleCarrier')
    expect(ren).toContain('${item.sprite}:structures')
    expect(ren).not.toContain('ctx!.createRadialGradient')
    const inspector = readFileSync(resolve(root, 'resources/components/game/SidebarInspector.stx'), 'utf8')
    expect(inspector).toContain('demolishRefund')
    const buildViews = readFileSync(resolve(root, 'app/Desktop/build-views.ts'), 'utf8')
    expect(buildViews).toContain("optimizeDesktopAudioMp3s(targetBriefings, '28k')")
    const sw = readFileSync(resolve(root, 'public/sw.js'), 'utf8')
    expect(Number(/settlers-iii-remake-v(\d+)/.exec(sw)?.[1] ?? 0)).toBeGreaterThanOrEqual(34)
  })
})
