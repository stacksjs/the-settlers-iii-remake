import { describe, expect, it } from 'bun:test'
import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { Rooms } from '../../app/Multiplayer/Rooms'
import { CAMPAIGN_ARCS } from '../../resources/game/campaign-story'
import {
  DEFAULT_PRODUCTION_CAPS,
  ECONOMY_CLUSTERS,
  evaluateProductionCaps,
  planClusterSites,
  planFrontierGarrisons,
} from '@stacksjs/ts-game-engine/command/clusters'
import { readGoals, scenarioMission } from '../../resources/game/editor-mission'
import { createEditorController } from '../../resources/game/editor-ui'
import { createNativeSettlement } from '../../resources/game/native-surface'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import {
  achievementMedallionDataUrl,
  evaluateCareerAchievements,
  unitIconDataUrl,
  unitLabel,
} from '../../resources/game/unit-icons'
import { createVfxPool } from '@stacksjs/ts-game-engine/rendering/vfx'

describe('Wave 7: visuals, living world, RTS tactics, multiplayer & editor', () => {
  it('ships all 4 bespoke Wave 7 WebP paintings and wires Three Gods finale plate', () => {
    const assets = [
      'public/images/story/three-gods-finale.webp',
      'public/images/story/404-lost-island.webp',
      'public/images/banners/daily-challenge.webp',
      'public/images/banners/cartography-desk.webp',
    ]
    for (const rel of assets) {
      const full = resolve(rel)
      expect(existsSync(full)).toBe(true)
      expect(statSync(full).size).toBeGreaterThan(20_000)
    }
    expect(CAMPAIGN_ARCS['three-gods'].plate).toBe('/images/story/three-gods-finale.webp')
  })

  it('resolves distinct authentic 1998 unit portrait medallions and evaluates all 16 career achievements', () => {
    const units = ['swordsman', 'bowman', 'pikeman', 'priest', 'geologist', 'pioneer', 'thief', 'catapult', 'ballista', 'cannon', 'gong', 'ferry', 'cargo'] as const
    const urls = new Set(units.map(u => unitIconDataUrl(u)))
    expect(urls.size).toBe(units.length)
    for (const url of urls) {
      expect(url.startsWith('/images/hud-hd/units/')).toBe(true)
      expect(existsSync(resolve(process.cwd(), 'public', url.slice(1)))).toBe(true)
    }
    for (const amz of ['swordsman', 'pikeman', 'bowman', 'priest', 'geologist', 'pioneer', 'thief', 'ferry', 'cargo'] as const) {
      const url = unitIconDataUrl(amz, 'amazon')
      expect(url).toBe(`/images/hud-hd/units/amazon-${amz}.webp`)
      expect(existsSync(resolve(process.cwd(), 'public', url.slice(1)))).toBe(true)
    }
    for (const prof of ['carrier', 'digger', 'builder', 'woodcutter', 'forester', 'stonecutter', 'farmer', 'fisher', 'smith', 'baker', 'miner', 'healer', 'waterworker', 'melter', 'miller', 'charcoal'] as const) {
      const url = unitIconDataUrl(prof)
      expect(url).toBe(`/images/hud-hd/units/${prof}.webp`)
      expect(existsSync(resolve(process.cwd(), 'public', url.slice(1)))).toBe(true)
    }
    expect(unitLabel('swordsman')).toBe('Swordsman')

    const rookie = evaluateCareerAchievements({
      bestScore: 0,
      victories: 0,
      matchesRecorded: 0,
      rankedWins: 0,
      eloRating: 1200,
      friendCount: 0,
      civCounts: { roman: 0, egyptian: 0, asian: 0, amazon: 0 },
      totalSettlers: 0,
      totalBuildings: 0,
      totalGold: 0,
      fastestWinSeconds: null,
    })
    expect(rookie.length).toBe(16)
    expect(rookie.every(a => !a.unlocked)).toBe(true)

    const legend = evaluateCareerAchievements({
      bestScore: 22000,
      victories: 16,
      matchesRecorded: 20,
      rankedWins: 5,
      eloRating: 1480,
      friendCount: 4,
      civCounts: { roman: 5, egyptian: 5, asian: 5, amazon: 5 },
      totalSettlers: 1500,
      totalBuildings: 320,
      totalGold: 1200,
      fastestWinSeconds: 720,
    })
    expect(legend.every(a => a.unlocked)).toBe(true)
    expect(achievementMedallionDataUrl('gold', '♛', true).startsWith('data:image/svg+xml')).toBe(true)
    expect(achievementMedallionDataUrl('bronze', '⌂', false).startsWith('data:image/svg+xml')).toBe(true)
  })

  it('tracks floating world-space VFX popups in a zero-GC ring buffer', () => {
    const vfx = createVfxPool(32, 4)
    vfx.popup(100, 200, 'Built!', '#a7f3d0', 1.0)
    expect(vfx.activePopups).toBe(1)
    const beforeY = vfx.popups[0]!.vy
    vfx.step(0.1)
    expect(vfx.popups[0]!.vy).toBeLessThan(beforeY)
    // Advance past lifetime
    for (let i = 0; i < 12; i++) vfx.step(0.1)
    expect(vfx.activePopups).toBe(0)
    vfx.popup(10, 10, '+Gold', '#fde68a', 1.0)
    expect(vfx.activePopups).toBe(1)
    vfx.clear()
    expect(vfx.activePopups).toBe(0)
  })

  it('plans non-overlapping economy clusters, evaluates production caps, and plans frontier garrisons', () => {
    const session = createSkirmishSession({
      template: 'continent',
      size: 'small',
      seed: 42,
      resources: 'high',
      army: 'patrol',
      victory: 'elimination',
      players: [
        { name: 'Player 1', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })
    try {
      const castle = [...session.state.buildings.values()].find(b => b.owner === 1 && b.type === 'castle')!
      expect(ECONOMY_CLUSTERS.length).toBe(4)
      const sites = planClusterSites(session, 1, 'starter-timber', { x: castle.x, y: castle.y }, 18)
      expect(sites.length).toBeGreaterThanOrEqual(2)
      for (let i = 0; i < sites.length; i++) {
        for (let j = i + 1; j < sites.length; j++) {
          expect(Math.hypot(sites[i]!.x - sites[j]!.x, sites[i]!.y - sites[j]!.y)).toBeGreaterThanOrEqual(5)
        }
      }

      // Production cap returns empty when caps are 0 (unlimited)
      expect(DEFAULT_PRODUCTION_CAPS.length).toBe(4)
      expect(evaluateProductionCaps(session, 1, {})).toEqual([])

      // Frontier garrison planner runs cleanly (needs >= 2 own active forts)
      const plan = planFrontierGarrisons(session, 1)
      expect(Array.isArray(plan)).toBe(true)
    }
    finally {
      session.dispose()
    }
  })

  it('supports Blind Faction Draft masking, Bo3 rematch series tracking, and spectator live events', () => {
    const manager = new Rooms()
    try {
      const room = manager.create({ id: 101, name: 'Alice' }, 77, {
        civilization: 'roman',
        blindDraft: true,
        sharing: 'map',
      })
      manager.join(room.code, { id: 202, name: 'Bob' }, { civilization: 'egyptian', sharing: 'map' })

      // In lobby, Alice sees her own Roman pick, but Bob's pick is masked as 'hidden'
      const aliceView = room.describe(101)
      expect(aliceView.blindDraft).toBe(true)
      expect(aliceView.seats[0]!.civilization).toBe('roman')
      expect(aliceView.seats[1]!.civilization).toBe('hidden')

      // Bob sees his own Egyptian pick, while Alice's pick is masked as 'hidden'
      const bobView = room.describe(202)
      expect(bobView.seats[0]!.civilization).toBe('hidden')
      expect(bobView.seats[1]!.civilization).toBe('egyptian')

      // Start reveals all civilizations and spectator watch frame includes notable events field
      manager.start(room.code, 101)
      const liveView = room.describe(101)
      expect(liveView.seats[0]!.civilization).toBe('roman')
      expect(liveView.seats[1]!.civilization).toBe('egyptian')

      room.step()
      const watchFrame = room.watch(999, 1)
      expect(watchFrame.turn).toBe(1)
      expect(watchFrame.seatStats?.length).toBe(2)

      // Rematch initializes Best-of-3 Series Game 2 scoreboard
      const rematchRoom = manager.rematch(room.code, { id: 101, name: 'Alice' })
      const rematchDesc = rematchRoom.describe(101)
      expect(rematchDesc.series?.game).toBe(2)
      expect(rematchDesc.series?.bestOf).toBe(3)
      expect(rematchDesc.series?.scores).toHaveProperty('Alice')
      expect(rematchDesc.series?.scores).toHaveProperty('Bob')
      expect(rematchDesc.blindDraft).toBe(true)
    }
    finally {
      manager.dispose()
    }
  })

  it('round-trips editor visual event triggers and validates native zoom presets', () => {
    const mission = scenarioMission(
      [{ kind: 'buildings-at-least', player: 1, building: 'woodcutter', count: 1 }],
      0,
      [
        { when: 'tick', minutes: 2, action: 'message', text: 'Hold the pass!' },
        { when: 'manna', amount: 80, action: 'reveal', x: 24, y: 24, radius: 10, text: 'Shrine revealed!' },
      ],
    )
    expect(mission).not.toBeNull()
    const parsed = readGoals(mission)
    expect(parsed.advanced).toBe(false)
    expect(parsed.goals.length).toBe(1)
    expect(parsed.events.length).toBe(2)

    const ctrl = createEditorController()
    const next = ctrl.addEventTrigger({ when: 'tick', minutes: 3, action: 'message', text: 'Reinforcements near!' })
    expect(next.events.length).toBe(1)
    expect(next.events[0]!.text).toContain('At 3 min')
    expect(next.issues).toEqual([])
    ctrl.dispose()

    const native = createNativeSettlement({ presetId: 'roman-heartland' })
    const zoomed = native.setCameraZoom(1.5)
    expect(zoomed.cameraZoom).toBe(1.5)
    const centered = native.resetCamera()
    expect(centered.cameraZoom).toBe(1)
  })
})
