import { describe, expect, it } from 'bun:test'
import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { Rooms } from '../../app/Multiplayer/Rooms'
import { listGuildStandings, resetSocialSchemaCache, updatePlayerProfile } from '../../app/Social/Store'
import { publishWorkshopMap, resetWorkshopSchemaCache } from '../../app/Workshop/Store'
import { GOLD_PAR_BENCHMARKS, goldParAt, goldParSparkline, topBottleneckFix } from '@stacksjs/ts-game-engine/analysis/analytics'
import { CODEX_CHAINS } from '../../resources/game/codex'
import { prepareDemolition } from '../../resources/game/demolition'
import { createScenarioEditor } from '@stacksjs/ts-game-engine/editor/editor'
import { createEditorController } from '../../resources/game/editor-ui'
import { GOLD_ENGINEERING } from '@stacksjs/ts-game-engine/simulation'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { elevationAdvantage, nextScoutWaypoint, planBuildLine } from '@stacksjs/ts-game-engine/command/tactics'

describe('Wave 8: repair, ridge tactics, artwork, Codex graph, map veto, guilds, river brush & versioned Workshop', () => {
  it('ships all 4 bespoke Wave 8 WebP paintings and full-screen Replay Theater view', () => {
    const assets = [
      'public/images/story/campaign-atlas.webp',
      'public/images/banners/hall-of-fame.webp',
      'public/images/banners/grand-codex.webp',
      'public/images/banners/commanders-guild.webp',
      'resources/views/replays.stx',
    ]
    for (const rel of assets) {
      const full = resolve(rel)
      expect(existsSync(full)).toBe(true)
      expect(statSync(full).size).toBeGreaterThan(2_000)
    }
  })

  it('repairs siege-damaged buildings legally with ledger conservation and previews demolition salvage & impact', () => {
    const session = createSkirmishSession({
      template: 'continent',
      size: 'small',
      seed: 19,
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
      // Simulate siege structural damage
      castle.health = 20
      const planksBefore = session.view(1).goods.plank ?? 0
      const err = session.enqueue({ type: 'repair', building: castle.id, player: 1, tick: session.state.tick, seq: 1 })
      expect(err).toBeNull()
      session.advance(1)
      expect(castle.health === undefined || castle.health > 20).toBe(true)
      expect(session.view(1).goods.plank ?? 0).toBeLessThanOrEqual(planksBefore)

      // Elevation advantage, auto-scout waypoint, and multi-building row staking
      const ridge = elevationAdvantage(session, { x: castle.x, y: castle.y }, { x: castle.x, y: castle.y })
      expect(ridge.multiplier).toBe(1)
      const scoutTarget = nextScoutWaypoint(session, 1, { x: castle.x, y: castle.y })
      expect(scoutTarget).not.toBeNull()
      const line = planBuildLine(session, 1, 'woodcutter', { x: castle.x + 2, y: castle.y }, { x: castle.x + 18, y: castle.y }, 3)
      expect(line.length).toBeGreaterThanOrEqual(1)

      // Stake a woodcutter and verify demolition refund preview
      const pt = line[0]!
      session.enqueue({ type: 'build', building: 'woodcutter', x: pt.x, y: pt.y, player: 1, tick: session.state.tick, seq: 2 })
      session.advance(1)
      const placed = [...session.state.buildings.values()].find(b => b.owner === 1 && b.type === 'woodcutter')!
      const preview = prepareDemolition(() => session, 1, placed.id, () => null)
      expect(preview).not.toBeNull()
      expect(Array.isArray(preview!.refund)).toBe(true)
      expect(preview!.territoryAtRisk).toBe(false)
    }
    finally {
      session.dispose()
    }
  })

  it('provides interactive Codex graph nodes, Gold-par benchmark curves, and top bottleneck fixes', () => {
    const timber = CODEX_CHAINS.find(c => c.id === 'timber')!
    expect(timber.nodes?.length).toBe(3)
    expect(GOLD_PAR_BENCHMARKS.length).toBeGreaterThanOrEqual(5)
    expect(goldParAt(600, 'population')).toBe(78)
    const parLine = goldParSparkline([
      { seconds: 0, population: 38, buildings: 1, soldiers: 6, territory: 40, gold: 0, score: 500 },
      { seconds: 300, population: 50, buildings: 6, soldiers: 8, territory: 80, gold: 2, score: 2100 },
    ], 'score', 176, 48)
    expect(parLine.split(' ').length).toBe(2)

    const fix = topBottleneckFix([
      { id: 'timber', title: 'Timber', status: 'healthy', summary: 'OK', action: null },
      { id: 'tools', title: 'Tools', status: 'attention', summary: 'Needs hammer', action: { kind: 'craft', good: 'hammer', label: 'Order hammer' } },
    ])
    expect(fix?.id).toBe('tools')
  })

  it('supports Bo3 map veto in multiplayer lobbies, Guild [TAG] standings, river carving, and versioned Workshop updates', async () => {
    const manager = new Rooms()
    try {
      const room = manager.create({ id: 301, name: 'Marcus' }, 55, { civilization: 'roman', template: 'continent' })
      manager.join(room.code, { id: 302, name: 'Cleo' }, { civilization: 'egyptian' })
      manager.updateSeat(room.code, 302, { vetoTemplate: 'continent' })
      const desc = room.describe(301)
      expect(desc.vetoedMaps).toEqual(['continent'])
      expect(desc.setup.kind === 'skirmish' && desc.setup.template !== 'continent').toBe(true)
    }
    finally {
      manager.dispose()
    }

    // River carving + heatmap + symmetry mode
    const editor = createScenarioEditor(GOLD_ENGINEERING, { width: 48, height: 48, id: 'river-test', name: 'River Test', author: 'Tester' })
    const carved = editor.carveRiverPath({ x: 10, y: 24 }, { x: 38, y: 24 }, 1, 'none')
    expect(carved).toBeGreaterThan(20)
    expect(editor.canUndo).toBe(true)
    editor.undo()
    const ctrl = createEditorController()
    expect(ctrl.toggleHeatmap().heatmap).toBe(true)
    expect(ctrl.setRiverTool().tool).toBe('river')
    ctrl.dispose()

    // Guild [TAG] persistence & leaderboard standings
    resetSocialSchemaCache()
    const updated = updatePlayerProfile({ id: 9801, name: 'CenturionV' }, { guildTag: 'legio' })
    expect(updated.guildTag).toBe('LEGIO')
    const guilds = listGuildStandings(20)
    expect(guilds.some(g => g.tag === 'LEGIO')).toBe(true)

    // Versioned Workshop map update preserves ID & bumps versionNum to 2
    resetWorkshopSchemaCache()
    const raw = createScenarioEditor(GOLD_ENGINEERING, { width: 48, height: 48, id: 'ver-test', name: 'Versioned Valley', author: 'Chris' }).exportScenario()
    const v1 = await publishWorkshopMap({ id: 9801, name: 'CenturionV' }, { title: 'Versioned Valley', description: 'First release', tags: '1v1, mirror', scenarioJson: raw })
    expect(v1.versionNum).toBe(1)
    const v2 = await publishWorkshopMap({ id: 9801, name: 'CenturionV' }, { updateMapId: v1.id, title: 'Versioned Valley', description: 'Balanced ore veins', tags: '1v1, mirror', changelog: 'Balanced coal near east spawn', scenarioJson: raw })
    expect(v2.id).toBe(v1.id)
    expect(v2.versionNum).toBe(2)
    expect(v2.changelog).toBe('Balanced coal near east spawn')
  })
})
