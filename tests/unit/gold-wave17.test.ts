import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { db } from '@stacksjs/database'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { decideTraitOrders } from '@stacksjs/ts-game-engine/simulation/ai-traits'
import type { Observation } from '@stacksjs/ts-game-engine/simulation/ai'
import { deleteCloudSaveSlot, getCloudSaveSlot, resetCloudSaveSchemaCache, upsertCloudSaveSlot } from '../../app/Saves/Store'
import { DEFAULT_KEYBINDS } from '../../resources/game/keybinds'
import { resolvePlayHotkey } from '../../resources/game/play-hotkeys'
import { findUpstreamProducerTypes, traceBuildingBottleneck } from '@stacksjs/ts-game-engine/analysis/bottleneck-tracer'
import { drawBottleneckTraceOverlay } from '@stacksjs/ts-game-engine/rendering/renderer-overlays'
import { buildCampaignAtlasLayout } from '../../resources/game/campaign-atlas'
import { computeEsportsComparison, recommendBalancedBotTeam } from '../../resources/game/esports-hud'

const ROOT = resolve(import.meta.dir, '../..')
const TEST_USER = 991701

function cleanupCloudSaves(): void {
  try {
    db.unsafe('DELETE FROM "cloud_save_slots" WHERE "user_id" = ?', [TEST_USER]).execute()
  }
  catch { /* ignore */ }
}

describe('Wave 17 — Slice 1: Live AI Hooks, 8-Slot Cloud Delete, Responsive 4-Civ Demo & Radial Q/Rings', () => {
  beforeEach(() => {
    resetCloudSaveSchemaCache()
    cleanupCloudSaves()
  })
  afterAll(() => cleanupCloudSaves())

  test('decideTraitOrders emits live amphibious board/sail orders when ferries and hostile forts exist', () => {
    const obs = {
      player: 2,
      width: 96,
      height: 96,
      rules: { buildings: [{ id: 'castle', garrison: 6 }] },
      settings: {},
      view: {
        tick: 120,
        diplomacy: { 1: 'war' },
        buildings: [{ id: 10, owner: 1, type: 'castle', phase: 'active', x: 70, y: 70 }],
        ships: [
          { id: 201, owner: 2, kind: 'ferry', x: 12, y: 12, passengers: [], sailing: false },
          { id: 202, owner: 2, kind: 'ferry', x: 15, y: 15, passengers: [301, 302, 303, 304], sailing: false },
        ],
        settlers: [
          { id: 401, owner: 2, rank: 1, action: 'idle', x: 11, y: 12 },
          { id: 402, owner: 2, rank: 1, action: 'idle', x: 12, y: 13 },
        ],
        stacks: [],
      },
    } as unknown as Observation

    const orders = decideTraitOrders(obs, 'legion')
    expect(orders.some(o => o.type === 'embark-ship' && o.ship === 201)).toBe(true)
    expect(orders.some(o => o.type === 'move-ship' && o.ship === 202)).toBe(true)
  })

  test('deleteCloudSaveSlot removes a synced slot cleanly and returns false when empty', async () => {
    await upsertCloudSaveSlot(TEST_USER, {
      slot: 3,
      label: 'Nile Delta',
      mapName: 'Nile Delta',
      civilization: 'egyptian',
      tick: 500,
      payload: '{"format":"settlers-settlement","version":1}',
    })
    expect(getCloudSaveSlot(TEST_USER, 3)).not.toBeNull()
    expect(await deleteCloudSaveSlot(TEST_USER, 3)).toBe(true)
    expect(getCloudSaveSlot(TEST_USER, 3)).toBeNull()
    expect(await deleteCloudSaveSlot(TEST_USER, 3)).toBe(false)
    await expect(deleteCloudSaveSlot(TEST_USER, 0)).rejects.toThrow()
  })

  test('Q hotkey resolves radial-wheel and play.stx/RadialBuildWheel expose 2 rings and touch long-press', () => {
    const action = resolvePlayHotkey(
      { key: 'q', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false },
      { ready: true, aiming: false, online: false, hasTeamChat: false, selectedType: null, keybinds: DEFAULT_KEYBINDS },
    )
    expect(action).toEqual({ kind: 'radial-wheel' })

    const wheel = readFileSync(resolve(ROOT, 'resources/components/game/RadialBuildWheel.stx'), 'utf8')
    expect(wheel).toContain('radialCategory')
    expect(wheel).toContain("label('tab.military')")

    const play = readFileSync(resolve(ROOT, 'resources/views/play.stx'), 'utf8')
    expect(play).toContain('onMapTouchStart')
    expect(play).toContain('clearCloudSlot')
    expect(play.split('\n').length).toBeLessThan(3000)
  })
})

describe('Wave 17 — Slice 2: Interactive Bottleneck Tracer & Animated Campaign Atlas', () => {
  test('traceBuildingBottleneck traces missing inputs, worker shortages, and draws canvas trace arc', () => {
    const session = createSkirmishSession({
      seed: 1702,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      players: [
        { name: 'You', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'asian', controller: 'computer', team: 2 },
      ],
    })
    const producers = findUpstreamProducerTypes(session.rules, 'plank')
    expect(producers).toContain('sawmill')

    const fort = [...session.state.buildings.values()].find(b => b.owner === 1 && b.phase === 'active')!
    const mockSawmillId = 88001
    const mockWoodcutterId = 88002
    session.state.buildings.set(mockWoodcutterId, {
      ...fort,
      id: mockWoodcutterId,
      type: 'woodcutter',
      x: fort.x + 2,
      y: fort.y,
      phase: 'active',
      suspended: true,
      shortage: null,
      worker: 1,
    })
    session.state.buildings.set(mockSawmillId, {
      ...fort,
      id: mockSawmillId,
      type: 'sawmill',
      x: fort.x + 5,
      y: fort.y,
      phase: 'active',
      suspended: false,
      shortage: 'input',
      worker: 2,
    })

    const trace = traceBuildingBottleneck(session, 1, mockSawmillId)
    expect(trace).not.toBeNull()
    expect(trace?.missingGood).toBe('log')
    expect(trace?.upstreamBuildingId).toBe(mockWoodcutterId)
    expect(trace?.reason).toContain('paused')

    const strokes: number[] = []
    const fakeCtx = {
      save: () => {},
      restore: () => {},
      setLineDash: () => {},
      beginPath: () => {},
      moveTo: () => {},
      quadraticCurveTo: () => {},
      ellipse: () => {},
      stroke: () => { strokes.push(1) },
      strokeStyle: '',
      lineWidth: 1,
    } as unknown as CanvasRenderingContext2D

    const drawn = drawBottleneckTraceOverlay(fakeCtx, session, 1, mockSawmillId, {
      toScreen: pt => ({ x: pt.x * 10, y: pt.y * 10 }),
      zoom: 1,
      reduceMotion: false,
      frameTime: 0,
    })
    expect(drawn).toBe(true)
    expect(strokes.length).toBe(2)
  })

  test('buildCampaignAtlasLayout plots archipelago nodes and conquered sea routes deterministically', () => {
    const missions = [
      { slot: 'roman-1', label: '1. Shores of Dawn', locked: false },
      { slot: 'roman-2', label: '2. Iron Valley', locked: false },
      { slot: 'roman-3', label: '3. Eagle Citadel', locked: true },
    ]
    const layout = buildCampaignAtlasLayout(missions, 'roman-2', new Set(['roman-1']))
    expect(layout.nodes.length).toBe(3)
    expect(layout.nodes[0]!.status).toBe('done')
    expect(layout.nodes[1]!.status).toBe('active')
    expect(layout.nodes[1]!.selected).toBe(true)
    expect(layout.nodes[2]!.status).toBe('locked')
    expect(layout.routes.length).toBe(2)
    expect(layout.routes[0]!.conquered).toBe(true)
    expect(layout.routes[1]!.conquered).toBe(false)
  })
})

describe('Wave 17 — Slice 3: Esports Spectator HUD & Lobby Auto-Balance', () => {
  test('computeEsportsComparison calculates tug-of-war shares and leader badges accurately', () => {
    const cmp = computeEsportsComparison([
      { player: 1, name: 'Marcus', settlers: 60, soldiers: 30, buildings: 18, gold: 4, territory: 220 },
      { player: 2, name: 'Imhotep', settlers: 55, soldiers: 10, buildings: 20, gold: 9, territory: 280 },
    ])
    expect(cmp.totalSoldiers).toBe(40)
    expect(cmp.rows[0]!.armyShare).toBe(75)
    expect(cmp.rows[0]!.isArmyLeader).toBe(true)
    expect(cmp.rows[1]!.isGoldLeader).toBe(true)
    expect(cmp.rows[1]!.isLandLeader).toBe(true)

    expect(recommendBalancedBotTeam([{ team: 1 }])).toBe(2)
    expect(recommendBalancedBotTeam([{ team: 1 }, { team: 2 }, { team: 2 }])).toBe(1)
  })
})

describe('Wave 17 — Slice 4: Production Herald Voice Pack & Modular HomeStyles', () => {
  test('bundled production Herald MP3 manifest contains all 4 civilizations and Trial of the Gods council scene', () => {
    const manifestPath = resolve(ROOT, 'public/audio/herald/manifest.json')
    expect(existsSync(manifestPath)).toBe(true)
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { baseUrl: string, cues: Record<string, { files: { mp3?: string, vtt?: string } }> }
    expect(manifest.baseUrl).toBe('/audio/herald/')
    expect(Object.keys(manifest.cues).length).toBeGreaterThanOrEqual(16)
    for (const civ of ['roman', 'egyptian', 'asian', 'amazon']) {
      for (const cue of ['timber', 'sawmill', 'residence', 'won']) {
        const entry = manifest.cues[`herald.${civ}.${cue}`]
        expect(entry?.files.mp3).toBe(`herald.${civ}.${cue}.mp3`)
        expect(existsSync(resolve(ROOT, 'public/audio/herald', entry!.files.mp3!))).toBe(true)
      }
    }
    expect(existsSync(resolve(ROOT, 'public/audio/herald/scene.trial-of-the-gods.mp3'))).toBe(true)
    expect(existsSync(resolve(ROOT, 'public/audio/herald/scene.trial-of-the-gods.vtt'))).toBe(true)
  })

  test('index.stx stays cleanly modularized under 1250 lines with responsive 4-civ switcher and zero em-dashes', () => {
    const home = readFileSync(resolve(ROOT, 'resources/views/index.stx'), 'utf8')
    expect(home.split('\n').length).toBeLessThan(1250)
    expect(home).toContain('HomeStyles')
    expect(home).toContain('md:inline-flex')
    expect(home).toContain('Mobile demo civilization')
    expect(home).toContain('/audio/herald/scene.trial-of-the-gods.mp3')
    expect(home).not.toContain('—')
    expect(home).not.toContain('–')
  })
})
