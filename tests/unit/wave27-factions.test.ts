import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { indexAtlasFrames, loadAsianOverlay, loadEgyptianOverlay, loadFactionOverlay, unpackPackedAtlasIndex } from '../../resources/game/assets'
import { catalogFor } from '../../resources/game/controller'
import { observe } from '../../resources/game/engine'
import { minimapPixels, minimapPixelsForSession } from '../../resources/game/minimap'
import { ORIGINAL_BUILDINGS } from '../../resources/game/original-catalog'
import { createSkirmishSession, profileForCivilization } from '../../resources/game/skirmish-generator'

const ROOT = resolve(import.meta.dir, '../..')

describe('Wave 27 — 100% Original 1998 Egyptian & Asian Faction Atlases, Homepage Demo & Perf', () => {
  for (const civ of ['egyptian', 'asian'] as const) {
    test(`${civ}-faction packed atlas & lossless WebP contain all original 1998 buildings, units, ships, and siege`, () => {
      const idxPath = resolve(ROOT, `public/images/atlas/${civ}-faction-index.packed.json`)
      const webpPath = resolve(ROOT, `public/images/atlas/${civ}-faction.webp`)
      expect(existsSync(idxPath)).toBe(true)
      expect(existsSync(webpPath)).toBe(true)

      const packed = JSON.parse(readFileSync(idxPath, 'utf8'))
      const sprites = unpackPackedAtlasIndex(packed)
      const frames = indexAtlasFrames(sprites, packed.width, packed.height)

      // Every building in ORIGINAL_BUILDINGS[civ] must have its final sprite + portrait WebP
      const bIds = Object.keys(ORIGINAL_BUILDINGS[civ])
      expect(bIds.length).toBeGreaterThanOrEqual(36)
      for (const id of bIds) {
        expect(frames.has(`building:${civ}/${id}`)).toBe(true)
        expect(existsSync(resolve(ROOT, `public/images/buildings/${civ}/${id}.webp`))).toBe(true)
      }

      // Core original 1998 settlers, soldiers, ships & faction siege engine
      expect(frames.has(`${civ}/carrier`)).toBe(true)
      expect(frames.has(`${civ}/priest`)).toBe(true)
      expect(frames.has(`${civ}/soldier:swordsman-1`)).toBe(true)
      expect(frames.has(`${civ}/soldier:bowman-3`)).toBe(true)
      expect(frames.has(`${civ}/strike:swordsman-1`)).toBe(true)
      expect(frames.has(`ship:${civ}/ferry`)).toBe(true)
      expect(frames.has(`ship:${civ}/cargo`)).toBe(true)
      expect(frames.has(civ === 'egyptian' ? 'siege:ballista' : 'siege:cannon')).toBe(true)

      // Build catalog resolves the genuine 1998 building portrait WebPs for /play
      const cat = catalogFor(profileForCivilization(civ), civ)
      const wc = cat.find(c => c.id === 'woodcutter')
      expect(wc?.image).toBe(`/images/buildings/${civ}/woodcutter.webp`)
    })
  }

  test('assets.ts exports lazy faction overlay loaders for Egyptian, Asian, and Amazon', () => {
    expect(typeof loadEgyptianOverlay).toBe('function')
    expect(typeof loadAsianOverlay).toBe('function')
    expect(typeof loadFactionOverlay).toBe('function')
  })

  test('renderer.ts packs explicit biome class in ambient flora (no cacti on grass) and adds Egyptian/Asian fort bowman slots', () => {
    const src = readFileSync(resolve(ROOT, 'resources/game/renderer.ts'), 'utf8')
    expect(src).toContain('(kc << 8) | frame')
    expect(src).toContain('\'egyptian/castle\':')
    expect(src).toContain('\'asian/castle\':')
    expect(src).toContain('loadFactionOverlay')
  })

  test('index.stx and SiteHeader.stx wire faction-aware demo toolbar, zoom controls, advisor preloading, and non-overflowing nav', () => {
    const home = readFileSync(resolve(ROOT, 'resources/views/index.stx'), 'utf8')
    expect(home).toContain('demoBuildingSprite(item.id, demoCiv())')
    expect(home).toContain('zoomDemo(')
    expect(home).toContain('/images/buildings/${civ}/${key}.webp')
    expect(home).not.toMatch(/[—–]/)

    const header = readFileSync(resolve(ROOT, 'resources/components/SiteHeader.stx'), 'utf8')
    // Keep desktop nav concise (removed Modes/Simulation/Blog/Credits from top bar into More dropdown)
    expect(header).not.toContain('href="/#simulation" class="hidden xl:inline-flex')
  })

  test('minimapPixelsForSession terrain cache matches minimapPixels bit-for-bit on repeated reuse redraws', () => {
    const session = createSkirmishSession({
      seed: 2701,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      players: [
        { name: 'You', civilization: 'egyptian', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'asian', controller: 'computer', team: 2 },
      ],
    })
    session.advance(3)
    const opts = { territory: 'players' as const, settlers: 'all' as const, buildings: true }
    const expected = minimapPixels(observe(session, 1), opts)
    const buf = new Uint8ClampedArray(expected.length)
    const first = minimapPixelsForSession(session, 1, opts, undefined, buf)
    expect(Buffer.compare(Buffer.from(first), Buffer.from(expected))).toBe(0)
    // Second call hits the cached terrain layer and must still match bit-for-bit
    const second = minimapPixelsForSession(session, 1, opts, undefined, buf)
    expect(Buffer.compare(Buffer.from(second), Buffer.from(expected))).toBe(0)
    session.dispose()
  })
})
