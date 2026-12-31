import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { db } from '@stacksjs/database'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { arm, autoRetreatWounded } from '@stacksjs/ts-game-engine/simulation/military'
import { planAmphibiousInvasion, shouldBuildCharcoalBackup } from '@stacksjs/ts-game-engine/simulation/ai-traits'
import type { Observation } from '@stacksjs/ts-game-engine/simulation/ai'
import { resolveCycleAtmosphere } from '@stacksjs/ts-game-engine/rendering/renderer'
import { drawGrowthAndWorldDetails } from '@stacksjs/ts-game-engine/rendering/renderer-overlays'
import { HOME_DEMO_ADVISORS, homeAdvisorForCiv } from '../../resources/game/home-onboarding'
import { recordCanvasHighlightClip, selectHighlightMimeType } from '../../resources/game/highlight-clip'
import { getCloudSaveSlot, listCloudSaves, resetCloudSaveSchemaCache, upsertCloudSaveSlot } from '../../app/Saves/Store'

const ROOT = resolve(import.meta.dir, '../..')
const TEST_USER_A = 991601
const TEST_USER_B = 991602

function cleanupCloudSaves(): void {
  try {
    db.unsafe('DELETE FROM "cloud_save_slots" WHERE "user_id" IN (?, ?)', [TEST_USER_A, TEST_USER_B]).execute()
  }
  catch { /* table not created yet */ }
}

describe('Wave 16 — Slice 1: PlayShellStyles modularization & play.stx guardrail', () => {
  test('play.stx stays cleanly below 2950 lines and includes PlayShellStyles + RadialBuildWheel', () => {
    const playSource = readFileSync(resolve(ROOT, 'resources/views/play.stx'), 'utf8')
    const lineCount = playSource.split('\n').length
    expect(lineCount).toBeLessThan(2950)
    expect(playSource).toContain('PlayShellStyles')
    expect(playSource).toContain('RadialBuildWheel')

    const shellStyles = readFileSync(resolve(ROOT, 'resources/components/game/PlayShellStyles.stx'), 'utf8')
    expect(shellStyles).toContain('[data-hud-skin="classic"]')
    expect(shellStyles).toContain('.masthead')
  })
})

describe('Wave 16 — Slice 2: 4-Civ Live Homepage Advisors & Live Pulse', () => {
  test('every civilization resolves a distinct advisor with portrait, settlementTitle, and greeting', () => {
    expect(Object.keys(HOME_DEMO_ADVISORS)).toEqual(['roman', 'egyptian', 'asian', 'amazon'])
    const portraits = new Set<string>()
    for (const civ of ['roman', 'egyptian', 'asian', 'amazon'] as const) {
      const advisor = homeAdvisorForCiv(civ)
      expect(advisor.civ).toBe(civ)
      expect(advisor.name.length).toBeGreaterThan(3)
      expect(advisor.title.length).toBeGreaterThan(3)
      expect(advisor.settlementTitle).toContain('Settlement')
      expect(advisor.portrait).toStartWith('/images/advisors/')
      expect(advisor.greeting.length).toBeGreaterThan(5)
      portraits.add(advisor.portrait)
    }
    expect(portraits.size).toBe(4)
    expect(homeAdvisorForCiv('unknown-civ').name).toBe(HOME_DEMO_ADVISORS.roman.name)
  })

  test('homepage wires 4-civ switcher, sound toggle, live pulse badge, and keeps zero em-dashes', () => {
    const home = readFileSync(resolve(ROOT, 'resources/views/index.stx'), 'utf8')
    expect(home).toContain('selectDemoCiv')
    expect(home).toContain('toggleDemoSound')
    expect(home).toContain('/api/pulse')
    expect(home).toContain('getActiveVoiceLevel')
    expect(home).not.toContain('—')
    expect(home).not.toContain('–')
  })
})

describe('Wave 16 — Slice 3: Wounded Auto-Retreat, Charcoal Backup & Amphibious Invasion AI', () => {
  test('auto-retreat command validates 0 | 30 | 50 and routes critically wounded soldiers back to fort or healer', () => {
    const session = createSkirmishSession({
      seed: 1601,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      army: 'patrol',
      victory: 'elimination',
      players: [
        { name: 'You', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })
    const p1 = session.state.players[0]!
    let seq = 1
    const issue = (percent: number) => {
      const rej = session.enqueue({ type: 'auto-retreat', player: 1, tick: session.state.tick, seq: seq++, percent })
      expect(rej).toBeNull()
      session.advance(1)
      return session.state.results.at(-1)!
    }

    expect(issue(30).ok).toBe(true)
    expect(p1.settings.autoRetreatPercent).toBe(30)
    expect(issue(50).ok).toBe(true)
    expect(p1.settings.autoRetreatPercent).toBe(50)
    expect(issue(0).ok).toBe(true)
    expect(p1.settings.autoRetreatPercent).toBeUndefined()
    expect(issue(75).ok).toBe(false)

    // Enable 50% threshold and wound an idle field soldier well away from the castle
    expect(issue(50).ok).toBe(true)
    const fort = [...session.state.buildings.values()].find(b => b.owner === 1 && b.phase === 'active')!
    let soldier = [...session.state.settlers.values()].find(s => s.owner === 1 && s.soldier && !s.inside && !s.soldier.garrison)
    if (!soldier) {
      const carrier = [...session.state.settlers.values()].find(s => s.owner === 1 && !s.inside && !s.soldier)!
      arm(session.context, carrier, 'swordsman', 1)
      soldier = carrier
    }
    expect(soldier).toBeDefined()
    soldier.x = Math.min(session.state.map.width - 2, fort.x + 8)
    soldier.y = fort.y
    soldier.soldier!.health = 4
    soldier.soldier!.forced = undefined

    const retreated = autoRetreatWounded(session.context)
    expect(retreated).toBeGreaterThanOrEqual(1)
    expect(Boolean(soldier.soldier!.forced)).toBe(true)
  })

  test('shouldBuildCharcoalBackup triggers on coal-scarce islands with active timber & smelter demand', () => {
    const baseObs = {
      player: 1,
      rules: { buildings: [{ id: 'charcoal-maker' }] },
      view: {
        buildings: [
          { id: 1, owner: 1, type: 'woodcutter', phase: 'active', x: 10, y: 10 },
          { id: 2, owner: 1, type: 'sawmill', phase: 'active', x: 12, y: 10 },
          { id: 3, owner: 1, type: 'iron-smelter', phase: 'active', x: 14, y: 10 },
        ],
        stacks: [],
      },
    } as unknown as Observation

    expect(shouldBuildCharcoalBackup(baseObs)).toBe(true)

    const withCoalMine = {
      ...baseObs,
      view: {
        ...baseObs.view,
        buildings: [...baseObs.view.buildings, { id: 4, owner: 1, type: 'coal-mine', phase: 'active', x: 18, y: 10 }],
      },
    } as unknown as Observation
    expect(shouldBuildCharcoalBackup(withCoalMine)).toBe(false)

    const withoutCharcoalRule = {
      ...baseObs,
      rules: { buildings: [{ id: 'woodcutter' }] },
    } as unknown as Observation
    expect(shouldBuildCharcoalBackup(withoutCharcoalRule)).toBe(false)
  })

  test('planAmphibiousInvasion boards idle shore troops and sails loaded ferries toward distant enemy forts', () => {
    const mockObs = {
      player: 2,
      view: {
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
      },
    } as unknown as Observation

    const commands = planAmphibiousInvasion(mockObs)
    expect(commands.some(c => c.type === 'embark-ship' && c.ship === 201)).toBe(true)
    expect(commands.some(c => c.type === 'move-ship' && c.ship === 202)).toBe(true)
  })
})

describe('Wave 16 — Slice 4: Living-World Overlays & Dynamic Weather Cycle', () => {
  test('resolveCycleAtmosphere cycles smoothly across daylight, dusk, and mist', () => {
    expect(resolveCycleAtmosphere(0)).toBe('daylight')
    expect(resolveCycleAtmosphere(200)).toBe('daylight')
    expect(resolveCycleAtmosphere(320)).toBe('dusk')
    expect(resolveCycleAtmosphere(430)).toBe('mist')
    expect(resolveCycleAtmosphere(480)).toBe('daylight')
  })

  test('drawGrowthAndWorldDetails draws crop sprouts, ore nuggets, and fort shields cleanly', () => {
    const session = createSkirmishSession({
      seed: 1604,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      players: [
        { name: 'You', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'amazon', controller: 'computer', team: 2 },
      ],
    })
    const fort = [...session.state.buildings.values()].find(b => b.owner === 1)!
    const viewer = session.state.players[0]!
    const sproutTile = fort.y * session.state.map.width + fort.x
    const oreTile = fort.y * session.state.map.width + Math.min(session.state.map.width - 1, fort.x + 1)
    viewer.visible[sproutTile] = 1
    viewer.explored[oreTile] = 1
    session.state.growth.push([session.state.tick + 120, sproutTile])
    viewer.signs.push({ tile: oreTile, good: 'iron-ore', amount: 18, until: session.state.tick + 500 })

    const calls: string[] = []
    const fakeCtx = {
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      arc: () => { calls.push('arc') },
      ellipse: () => { calls.push('ellipse') },
      fill: () => { calls.push('fill') },
      stroke: () => { calls.push('stroke') },
      fillRect: () => { calls.push('fillRect') },
      strokeRect: () => {},
      fillText: () => { calls.push('fillText') },
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: 'left',
    } as unknown as CanvasRenderingContext2D

    const counts = drawGrowthAndWorldDetails(fakeCtx, session, 1, {
      toScreen: pt => ({ x: pt.x * 10, y: pt.y * 10 }),
      zoom: 1,
      reduceMotion: false,
      frameTime: 0,
    })
    expect(counts.growthSprouts).toBeGreaterThanOrEqual(1)
    expect(counts.oreNuggets).toBeGreaterThanOrEqual(1)
    expect(counts.fortShields).toBeGreaterThanOrEqual(1)
    expect(calls.length).toBeGreaterThan(0)
  })
})

describe('Wave 16 — Slice 5 & 6: Cloud Save Slots, Highlight Clips, Radial Wheel & PWA v2', () => {
  beforeEach(() => {
    resetCloudSaveSchemaCache()
    cleanupCloudSaves()
  })
  afterAll(() => cleanupCloudSaves())

  test('cloud save store upserts, lists, fetches, isolates users, and validates slot/payload bounds', async () => {
    const saved = await upsertCloudSaveSlot(TEST_USER_A, {
      slot: 1,
      label: 'Roman Riverfront',
      mapName: 'Roman Riverfront',
      civilization: 'roman',
      tick: 1200,
      payload: '{"format":"settlers-settlement","version":1}',
    })
    expect(saved.slot).toBe(1)
    expect(saved.civilization).toBe('roman')

    const listA = listCloudSaves(TEST_USER_A)
    expect(listA.length).toBe(1)
    expect(listA[0]!.label).toBe('Roman Riverfront')
    expect(listCloudSaves(TEST_USER_B).length).toBe(0)

    const fetched = getCloudSaveSlot(TEST_USER_A, 1)
    expect(fetched?.payload).toContain('settlers-settlement')
    expect(getCloudSaveSlot(TEST_USER_A, 2)).toBeNull()

    await expect(upsertCloudSaveSlot(TEST_USER_A, { slot: 9, payload: '{}' })).rejects.toThrow()
    await expect(upsertCloudSaveSlot(TEST_USER_A, { slot: 1, payload: '' })).rejects.toThrow()
  })

  test('highlight clip recorder degrades gracefully in headless environments without MediaRecorder', async () => {
    const mime = selectHighlightMimeType()
    expect(mime === null || mime.startsWith('video/webm')).toBe(true)
    expect(await recordCanvasHighlightClip(null, 6000)).toBeNull()
  })

  test('watch.stx, MapControlsBar.stx, and public/sw.js wire Jump-to-Battle, Wheel trigger, and v2 precaching', () => {
    const watch = readFileSync(resolve(ROOT, 'resources/views/watch.stx'), 'utf8')
    expect(watch).toContain('Jump to Battle')
    expect(watch).toContain('captureWatchClip')

    const bar = readFileSync(resolve(ROOT, 'resources/components/game/MapControlsBar.stx'), 'utf8')
    expect(bar).toContain('openRadialWheel')

    const sw = readFileSync(resolve(ROOT, 'public/sw.js'), 'utf8')
    expect(sw).toMatch(/settlers-iii-remake-v([5-9]|[1-9]\d+)/)
    expect(sw).toContain('/images/cursors/s3-pointer.png')
    expect(sw).toContain('/images/')
    expect(sw).toContain('/audio/voices/')
  })
})

describe('Wave 16 — S3-104 Large-World Simulation Performance Budget', () => {
  test('large 4-player skirmish advances 50 ticks well within interactive tick budget', () => {
    const session = createSkirmishSession({
      seed: 16042,
      template: 'continent',
      size: 'large',
      resources: 'high',
      army: 'patrol',
      victory: 'elimination',
      players: [
        { name: 'Roman', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Egyptian', civilization: 'egyptian', controller: 'computer', team: 2 },
        { name: 'Asian', civilization: 'asian', controller: 'computer', team: 3 },
        { name: 'Amazon', civilization: 'amazon', controller: 'computer', team: 4 },
      ],
    })
    const start = performance.now()
    for (let i = 0; i < 50; i++) session.advance(1)
    const elapsedMs = performance.now() - start
    const meanMs = elapsedMs / 50
    expect(session.state.tick).toBe(50)
    // Generous CI ceiling (50ms/tick) while catching O(N^2) regressions immediately
    expect(meanMs).toBeLessThan(50)
  })
})
