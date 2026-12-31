import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fullChecksum } from '../../resources/game/engine/digest'
import { economicAI, findBuildingSite, stepAI } from '../../resources/game/engine/runtime'
import { createSkirmishSession } from '../../resources/game/skirmish-generator'

const root = resolve(import.meta.dir, '../..')

describe('Wave 30 — AI/Placement Speedup, Deduplicated Atlases, 1998 Chips/Waterfalls/Vortex, 4-Civ Deaths & Faction HUD', () => {
  test('findBuildingSite() with owned-bounds & walked stamps preserves exact 4P Hard-AI determinism and checksums', () => {
    const sm = createSkirmishSession({
      seed: 42,
      template: 'continent',
      size: 'medium',
      resources: 'high',
      army: 'patrol',
      victory: 'elimination',
      players: [
        { name: 'Rome', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Egypt', civilization: 'egyptian', controller: 'computer', team: 2, difficulty: 'normal' },
        { name: 'Asia', civilization: 'asian', controller: 'computer', team: 3, difficulty: 'normal' },
        { name: 'Amazons', civilization: 'amazon', controller: 'computer', team: 4, difficulty: 'normal' },
      ],
    })
    sm.advance(300)
    expect(sm.checksum()).toBe('32d35da0')
    const b1 = [...sm.state.buildings.values()].find(b => b.owner === 1)!
    const site = findBuildingSite(sm, 1, 'woodcutter', { x: b1.x, y: b1.y })
    expect(site).not.toBeNull()
    expect(sm.placement(1, 'woodcutter', site!.x, site!.y)).toBeNull()
    sm.dispose()

    const s = createSkirmishSession({
      seed: 42,
      template: 'continent',
      size: 'large',
      resources: 'high',
      army: 'patrol',
      victory: 'elimination',
      trails: true,
      players: [
        { name: 'P1', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'P2', civilization: 'egyptian', controller: 'computer', team: 2, difficulty: 'hard' },
        { name: 'P3', civilization: 'asian', controller: 'computer', team: 3, difficulty: 'hard' },
        { name: 'P4', civilization: 'amazon', controller: 'computer', team: 4, difficulty: 'hard' },
      ],
    })
    const ais = [2, 3, 4].map(p => ({ ai: economicAI(p), seq: { next: 1 } }))
    for (let i = 0; i < 300; i++) {
      for (const e of ais) stepAI(s, e.ai, e.seq)
      s.advance(1)
    }
    expect(s.checksum()).toBe(fullChecksum(s.state))
    s.dispose()
  })

  test('world-vfx, amazon-extras & specialists atlases ship 1998 wood/stone/magic chips, Amazon steam & stay compact', () => {
    const vfx = JSON.parse(readFileSync(resolve(root, 'public/images/atlas/world-vfx-index.packed.json'), 'utf8')) as { width: number, height: number, groups: (string | number)[][] }
    const vfxKeys = new Set(vfx.groups.map(g => String(g[0])))
    for (const key of ['vfx:wood-chips', 'vfx:stone-chips', 'vfx:magic-sparks', 'vfx:steam-amazon', 'vfx:spell-vortex', 'vfx:waterfall']) {
      expect(vfxKeys.has(key)).toBe(true)
    }
    const amazon = JSON.parse(readFileSync(resolve(root, 'public/images/atlas/amazon-extras-index.packed.json'), 'utf8')) as { width: number, height: number, groups: (string | number)[][] }
    expect(amazon.height).toBeLessThanOrEqual(3100)
    expect(amazon.groups.length).toBeGreaterThanOrEqual(250)
    const spec = JSON.parse(readFileSync(resolve(root, 'public/images/atlas/specialists-index.packed.json'), 'utf8')) as { width: number, height: number, groups: (string | number)[][] }
    expect(spec.height).toBeLessThanOrEqual(1100)
    expect(spec.groups.length).toBeGreaterThanOrEqual(130)
  })

  test('renderer wires waterfalls, spell vortex, chip sprites, 4-civ death/ghosts, rank-up sparkles & pooled software tinting', () => {
    const src = readFileSync(resolve(root, 'resources/game/renderer.ts'), 'utf8')
    expect(src).toContain("lookupDirect('vfx:waterfall')")
    expect(src).toContain("lookupDirect('vfx:spell-vortex')")
    expect(src).toContain("'vfx:wood-chips'")
    expect(src).toContain("'vfx:stone-chips'")
    expect(src).toContain("'vfx:magic-sparks'")
    expect(src).toContain("'vfx:steam-amazon'")
    expect(src).toContain('willReadFrequently: true')
    expect(src).toContain('lastSoldierRank')
    expect(src).toContain("state.players[pos.owner - 1]?.civilization ?? 'roman'")
    expect(src).not.toContain('ctx!.createLinearGradient(px, py, px, py - beamH)')
  })

  test('play.stx uses direct current-profiles import, PlayShellStyles themes all 4 civs & SW is v32', () => {
    const playStx = readFileSync(resolve(root, 'resources/views/play.stx'), 'utf8')
    expect(playStx).toContain("from '../game/engine/current-profiles'")
    expect(playStx).not.toContain("from '../game/engine'")
    const styles = readFileSync(resolve(root, 'resources/components/game/PlayShellStyles.stx'), 'utf8')
    expect(styles).toContain('.game-shell[data-civ="egyptian"] .advisor')
    expect(styles).toContain('.game-shell[data-civ="asian"] .map-controls')
    expect(styles).toContain('.game-shell[data-civ="amazon"] .resource-strip')
    const sw = readFileSync(resolve(root, 'public/sw.js'), 'utf8')
    expect(Number(/settlers-iii-remake-v(\d+)/.exec(sw)?.[1] ?? 0)).toBeGreaterThanOrEqual(32)
  })
})
