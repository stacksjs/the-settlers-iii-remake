import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { planBattleFormation } from '@stacksjs/ts-game-engine/command/formations'
import { planBlueprintSites, SUPPLY_BLUEPRINTS } from '@stacksjs/ts-game-engine/command/supply-blueprints'
import { DEFAULT_KEYBINDS } from '../../resources/game/keybinds'
import { resolvePlayHotkey } from '../../resources/game/play-hotkeys'
import { symmetryPoints } from '@stacksjs/ts-game-engine/editor/editor'
import { resolveCycleAtmosphere } from '@stacksjs/ts-game-engine/rendering/renderer-atmosphere'
import { SHORE_LANDING_AMOUNT, tradeRouteOrder } from '../../resources/game/controller-helpers'

const ROOT = resolve(import.meta.dir, '../..')

describe('Wave 18 — Slice 1: Battle Formations, Supply Blueprints, Priest Hotbar & Net Flow HUD', () => {
  test('planBattleFormation places melee in front rank and bowmen in rear rank facing the enemy', () => {
    const plan = planBattleFormation(
      [
        { id: 1, profession: 'swordsman' },
        { id: 2, profession: 'pikeman' },
        { id: 3, profession: 'bowman' },
        { id: 4, profession: 'bowman' },
      ],
      { x: 20, y: 20 },
      { x: 40, y: 20 },
      64,
      64,
    )
    expect(plan.length).toBe(4)
    const front = plan.filter(p => p.rank === 'front')
    const rear = plan.filter(p => p.rank === 'rear')
    expect(front.length).toBe(2)
    expect(rear.length).toBe(2)
    // Facing east (+x): melee front rank should be further east than bowmen rear rank
    expect(front[0]!.x).toBeGreaterThan(rear[0]!.x)
  })

  test('planBlueprintSites finds non-overlapping valid plots for Lumber Trio near the castle', () => {
    expect(SUPPLY_BLUEPRINTS.length).toBe(4)
    const session = createSkirmishSession({
      seed: 1801,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      players: [
        { name: 'You', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })
    const fort = [...session.state.buildings.values()].find(b => b.owner === 1 && b.phase === 'active')!
    const plots = planBlueprintSites(session, 1, 'lumber-trio', { x: fort.x, y: fort.y }, 20)
    expect(plots.length).toBeGreaterThanOrEqual(2)
    for (let i = 0; i < plots.length; i++) {
      for (let j = i + 1; j < plots.length; j++) {
        expect(Math.hypot(plots[i]!.x - plots[j]!.x, plots[i]!.y - plots[j]!.y)).toBeGreaterThanOrEqual(4)
      }
    }
  })

  test('Shift+1..4 hotkeys map to quick-cast slots 0..3 and PriestHotbar + TopCommandBar net flow are wired', () => {
    const keys = ['!', '@', '#', '$']
    for (let i = 0; i < keys.length; i++) {
      const act = resolvePlayHotkey(
        { key: keys[i]!, ctrlKey: false, metaKey: false, altKey: false, shiftKey: true, repeat: false },
        { ready: true, aiming: false, online: false, hasTeamChat: false, selectedType: null, keybinds: DEFAULT_KEYBINDS },
      )
      expect(act).toEqual({ kind: 'quick-cast', slot: i as 0 | 1 | 2 | 3 })
    }

    const play = readFileSync(resolve(ROOT, 'resources/views/play.stx'), 'utf8')
    expect(play).toContain('PriestHotbar')
    expect(play).toContain('quickCastSpell')
    expect(play).toContain('rateFor')
    expect(play.split('\n').length).toBeLessThan(3000)

    const topBar = readFileSync(resolve(ROOT, 'resources/components/game/TopCommandBar.stx'), 'utf8')
    expect(topBar).toContain('rateFor(item.key)')
  })
})

describe('Wave 18 — Slice 2: Editor Symmetry/PNG, Workshop JSON & Replay Chapters/Clips', () => {
  test('symmetryPoints supports East-West (mirror-x) and North-South (mirror-y) reflections', () => {
    const ew = symmetryPoints(64, 64, 10, 20, 'mirror-x')
    expect(ew).toEqual([{ x: 10, y: 20 }, { x: 53, y: 20 }])

    const ns = symmetryPoints(64, 64, 10, 20, 'mirror-y')
    expect(ns).toEqual([{ x: 10, y: 20 }, { x: 10, y: 43 }])
  })

  test('editor, workshop, and replays wire Mirror E-W, Export PNG, offline JSON, chapters, and 6s WebM clips', () => {
    const editor = readFileSync(resolve(ROOT, 'resources/views/editor.stx'), 'utf8')
    expect(editor).toContain('mirror-x')
    expect(editor).toContain('exportMapCardPng')

    const workshop = readFileSync(resolve(ROOT, 'resources/views/workshop.stx'), 'utf8')
    expect(workshop).toContain('downloadMapJson')

    const replays = readFileSync(resolve(ROOT, 'resources/views/replays.stx'), 'utf8')
    expect(replays).toContain('captureReplayClip')
    expect(replays).toContain('playback()?.bookmarks')
  })
})

describe('Wave 18 — Slice 3: Extended 36-Cue Production Voice Pack & Core Modularization', () => {
  test('production manifest serves 36 cues across Heralds, EN/DE/FR tactical alerts, and deity prologues', () => {
    const manifestPath = resolve(ROOT, 'public/audio/herald/manifest.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { baseUrl: string, cues: Record<string, { files: { mp3?: string } }> }
    expect(manifest.baseUrl).toBe('/audio/herald/')
    expect(Object.keys(manifest.cues).length).toBe(36)
    for (const id of ['alert.en.under-attack', 'alert.de.victory', 'alert.fr.diplomacy', 'prologue.base-roman', 'prologue.amazons']) {
      const mp3 = manifest.cues[id]?.files.mp3
      expect(mp3).toBe(`${id}.mp3`)
      expect(existsSync(resolve(ROOT, 'public/audio/herald', mp3!))).toBe(true)
    }
  })

  test('extracted renderer-atmosphere and controller-helpers modules remain pure and re-exported', () => {
    expect(resolveCycleAtmosphere(320)).toBe('dusk')
    expect(SHORE_LANDING_AMOUNT).toBe(8)
    expect(tradeRouteOrder(5, { x: 10, y: 12 }, [{ good: 'plank', amount: 4 }])).toEqual({
      building: 5,
      x: 10,
      y: 12,
      orders: [{ good: 'plank', amount: 4 }],
    })
  })
})
