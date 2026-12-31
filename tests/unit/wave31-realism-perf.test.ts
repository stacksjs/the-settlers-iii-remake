import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { computeFightingPower } from '../../resources/game/analytics'
import { cueForEvent, spellSoundKeyFor } from '../../resources/game/audio-scheduler'
import { collectMinimapBattleSpots } from '../../resources/game/controller-minimap'
import { describeRestartLandscape } from '../../resources/game/controller-saves'
import { GOLD_ENGINEERING, stepAI } from '../../resources/game/engine'
import { createFullAI } from '../../resources/game/engine/ai-advanced'
import { materialKey } from '../../resources/game/engine/landscapes'
import { DEFAULT_KEYBINDS } from '../../resources/game/keybinds'
import { resolvePlayHotkey } from '../../resources/game/play-hotkeys'
import { REFERENCE_TERRAIN } from '../../resources/game/reference-terrain'
import { createSkirmishSession } from '../../resources/game/skirmish-generator'
import { createTerrainMaterials } from '../../resources/game/terrain-materials'
import { paintTriangle } from '../../resources/game/terrain-raster'

const root = resolve(import.meta.dir, '../..')

describe('Wave 31 — Desktop Gzip Integrity, Terrain Raster & Logistics Speedups, Full 1998 Audio, Combat VFX & RTS UX', () => {
  test('terrain-materials pools one willReadFrequently scratch canvas and matches sampler bit-for-bit', () => {
    const pos0 = REFERENCE_TERRAIN.positions[0]!
    const rx0 = pos0[0] * 32, ry0 = pos0[1] * 32, texSize = pos0[2] * 32
    const texData = new Uint8ClampedArray(texSize * texSize * 4)
    for (let i = 0; i < texData.length; i += 4) {
      texData[i] = (i * 7 + 31) & 255
      texData[i + 1] = (i * 13 + 71) & 255
      texData[i + 2] = (i * 17 + 113) & 255
      texData[i + 3] = 255
    }
    let created = 0, readFreq = 0
    const mockDoc = {
      createElement() {
        created++
        let w = 0, h = 0
        return {
          get width() { return w }, set width(v) { w = v },
          get height() { return h }, set height(v) { h = v },
          getContext(_t: string, opts?: { willReadFrequently?: boolean }) {
            if (opts?.willReadFrequently) readFreq++
            return {
              drawImage() {},
              fillRect() {},
              set fillStyle(_: string) {},
              getImageData(_x: number, _y: number, iw: number, ih: number) { return { data: texData.subarray(0, iw * ih * 4) } },
            }
          },
        }
      },
    } as unknown as Document
    const frames = new Map([[materialKey(0), [{ x: 0, y: 0, width: texSize, height: texSize, offsetX: 0, offsetY: 0 }]]])
    const mats = createTerrainMaterials(mockDoc, { image: {} as HTMLImageElement, frames } as never)
    const grass = GOLD_ENGINEERING.terrain[0]!
    const W = 48, H = 48
    const fast = new Uint32Array(W * H), ref = new Uint32Array(W * H)
    let rng = 98765
    const rand = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return rng / 4294967296 }
    for (let i = 0; i < 60; i++) {
      const va = { x: rand() * W, y: rand() * H, u: rx0 + rand() * (texSize - 2), v: ry0 + rand() * (texSize - 2), light: i % 3 === 0 ? 1 : i % 3 === 1 ? 0.5 : 0.4 + rand() * 0.7 }
      const vb = { x: rand() * W, y: rand() * H, u: rx0 + rand() * (texSize - 2), v: ry0 + rand() * (texSize - 2), light: i % 3 === 0 ? 1 : i % 3 === 1 ? 0.5 : 0.4 + rand() * 0.7 }
      const vc = { x: rand() * W, y: rand() * H, u: rx0 + rand() * (texSize - 2), v: ry0 + rand() * (texSize - 2), light: i % 3 === 0 ? 1 : i % 3 === 1 ? 0.5 : 0.4 + rand() * 0.7 }
      fast.fill(0); ref.fill(0)
      mats.paintTrusted(fast, W, H, grass, va, vb, vc, 0)
      paintTriangle(ref, W, H, va, vb, vc, mats.sampler(grass, va, vb, vc, 0))
      expect(fast).toEqual(ref)
    }
    fast.fill(0)
    mats.paintDarkTrusted(fast, W, H, { x: 2, y: 2, u: 0, v: 0, light: 0 }, { x: 40, y: 4, u: 0, v: 0, light: 0 }, { x: 4, y: 40, u: 0, v: 0, light: 0 })
    expect(fast.some(v => v !== 0)).toBe(true)
    expect(created).toBe(1)
    expect(readFreq).toBe(1)
    mats.dispose()
  })

  test('logistics request coalescing preserves exact 4P Hard-AI simulation determinism', () => {
    const session = createSkirmishSession({
      seed: 42,
      size: 'large',
      template: 'continent',
      resources: 'high',
      army: 'patrol',
      victory: 'elimination',
      fog: 'shroud',
      treasures: 'normal',
      depletion: 'normal',
      players: [
        { name: 'P1', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'P2', civilization: 'egyptian', controller: 'computer', team: 2 },
        { name: 'P3', civilization: 'asian', controller: 'computer', team: 3 },
        { name: 'P4', civilization: 'amazon', controller: 'computer', team: 4 },
      ],
    })
    const ais = [2, 3, 4].map(p => ({ ai: createFullAI(p, { difficulty: 'hard' }), seq: { next: 1 } }))
    for (let t = 0; t < 250; t++) {
      for (const a of ais) stepAI(session, a.ai, a.seq)
      session.advance(1)
    }
    const checksumA = session.checksum()
    session.dispose()
    const sessionB = createSkirmishSession({
      seed: 42,
      size: 'large',
      template: 'continent',
      resources: 'high',
      army: 'patrol',
      victory: 'elimination',
      fog: 'shroud',
      treasures: 'normal',
      depletion: 'normal',
      players: [
        { name: 'P1', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'P2', civilization: 'egyptian', controller: 'computer', team: 2 },
        { name: 'P3', civilization: 'asian', controller: 'computer', team: 3 },
        { name: 'P4', civilization: 'amazon', controller: 'computer', team: 4 },
      ],
    })
    const aisB = [2, 3, 4].map(p => ({ ai: createFullAI(p, { difficulty: 'hard' }), seq: { next: 1 } }))
    for (let t = 0; t < 250; t++) {
      for (const a of aisB) stepAI(sessionB, a.ai, a.seq)
      sessionB.advance(1)
    }
    expect(sessionB.checksum()).toBe(checksumA)
    sessionB.dispose()
  })

  test('audio-scheduler wires raid, spell-specific, siege weapon, exhausted mine, harbor, thief, and Amazon death cues', () => {
    expect(spellSoundKeyFor('Freeze Foes')).toBe('spell-freeze')
    expect(spellSoundKeyFor('Curse of the Desert')).toBe('spell-curse')
    expect(spellSoundKeyFor('Eye of Horus')).toBe('magic-eye')
    expect(spellSoundKeyFor('Convert Barbarians')).toBe('spell-transform')
    expect(spellSoundKeyFor('Forest Growth')).toBe('spell-chime')
    expect(spellSoundKeyFor('Blessing of Jupiter')).toBe('spell-bless')
    expect(cueForEvent({ tick: 10, player: 1, type: 'building-attacked', text: 'Your Small Tower gate is under attack!' }, 'en')?.id).toBe('voice.raid')
    expect(cueForEvent({ tick: 10, player: 1, type: 'cursed', text: 'A bowman was turned into a pioneer' }, 'en')?.id).toBe('sfx.spell-curse')
    expect(cueForEvent({ tick: 10, player: 1, type: 'exhausted', text: 'Iron Mine has exhausted its deposit' }, 'en')?.id).toBe('sfx.earth-rumble')
    expect(cueForEvent({ tick: 10, player: 1, type: 'priest', text: 'A priest arrived at the large temple' }, 'en')?.id).toBe('sfx.temple-chant')
    expect(cueForEvent({ tick: 10, player: 1, type: 'ship-embark', text: '5 settlers embarked aboard ferry' }, 'en')?.id).toBe('sfx.harbor-bell')
    expect(cueForEvent({ tick: 10, player: 1, type: 'thief-taken', text: 'Your thief took gold' }, 'en')?.id).toBe('sfx.thief-steal')
    expect(cueForEvent({ tick: 10, player: 1, type: 'death', text: 'A swordsman fell' }, 'en', 'amazon')?.id).toBe('sfx.death-amazon')
    expect(cueForEvent({ tick: 10, player: 1, type: 'death', text: 'A swordsman fell' }, 'en', 'roman')?.id).toBe('sfx.death-standard')
    expect(cueForEvent({ tick: 10, player: 1, type: 'siege-hit', text: 'Cannon hit enemy tower' }, 'en')?.id).toBe('sfx.cannon-impact')
    expect(cueForEvent({ tick: 10, player: 1, type: 'siege-hit', text: 'War Gong shook the fortress' }, 'en')?.id).toBe('sfx.war-gong')
    expect(cueForEvent({ tick: 10, player: 1, type: 'intervention', text: 'Frost: froze 4 foes' }, 'en')?.id).toBe('sfx.spell-freeze')
  })

  test('minimap battle spots, Kampfkraft formula, Shift+Tab hotkey, desktop gzip integrity, and SW v33 hold', () => {
    const session = createSkirmishSession({
      seed: 7,
      size: 'small',
      template: 'continent',
      resources: 'high',
      army: 'patrol',
      victory: 'elimination',
      combatRules: { gemWealth: true },
      players: [
        { name: 'Egypt', civilization: 'egyptian', controller: 'human', team: 1 },
        { name: 'Rome', civilization: 'roman', controller: 'computer', team: 2 },
      ],
    })
    const fp = computeFightingPower(session, 1)
    expect(fp.gemWealthActive).toBe(true)
    expect(fp.formula).toContain(`Base ${fp.basePercent}%`)
    expect(fp.formula).toContain(`${fp.homePercent}% home`)
    const b1 = [...session.state.buildings.values()].find(b => b.owner === 1)!
    const tile = b1.y * session.state.map.width + b1.x
    session.state.events.push({ tick: session.state.tick, player: 1, type: 'building-attacked', text: 'Gate under attack', tile })
    const spots = collectMinimapBattleSpots(session, 1)
    expect(spots.length).toBe(1)
    expect(spots[0]).toEqual({ x: b1.x, y: b1.y })
    session.dispose()

    const noMod = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false }
    const ctx = { ready: true, aiming: false, online: false, hasTeamChat: false, selectedType: null, keybinds: DEFAULT_KEYBINDS, marked: 0 }
    expect(resolvePlayHotkey({ key: 'Tab', ...noMod }, ctx)).toBeNull()
    expect(resolvePlayHotkey({ key: 'Tab', ...noMod, shiftKey: true }, ctx)).toEqual({ kind: 'idle-unit' })
    expect(describeRestartLandscape('amazons')).not.toContain('placeholder')

    const buildViews = readFileSync(resolve(root, 'app/Desktop/build-views.ts'), 'utf8')
    expect(buildViews).toContain('gzipDesktopTextAssets')
    expect(buildViews).toContain('assertNoDuplicateGzipPairs')
    const renderer = readFileSync(resolve(root, 'resources/game/renderer.ts'), 'utf8')
    expect(renderer).toContain("case 'sign':")
    expect(renderer).toContain("item.sprite === 'siege:war-gong'")
    expect(renderer).toContain("item.sprite === 'siege:cannon'")
    expect(renderer).toContain("ev.type === 'demolished'")
    const sw = readFileSync(resolve(root, 'public/sw.js'), 'utf8')
    expect(Number(/settlers-iii-remake-v(\d+)/.exec(sw)?.[1] ?? 0)).toBeGreaterThanOrEqual(33)
  })
})
