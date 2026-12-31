import { describe, expect, test } from 'bun:test'
import {
  CAMPAIGN_BY_SLOT,
  CAMPAIGN_GROUPS,
  CAMPAIGN_MEDIA_AVAILABLE,
  CAMPAIGN_MEDIA_REFERENCES,
  CAMPAIGN_MISSIONS,
  CampaignProgress,
  campaignStart,
  createCampaignSession,
  DEFENSE_MINUTES,
  TERRITORY_GROWTH,
  TUTORIAL_PLANKS,
  validateCampaignInventory,
} from '../../resources/game/campaigns'
import { snapshot } from '../../resources/game/controller'
import { createScenarioEditor } from '@stacksjs/ts-game-engine/editor/editor'
import { PUBLISHED_RULES, ROMAN_ENGINEERING } from '@stacksjs/ts-game-engine/simulation'
import { stepAI } from '@stacksjs/ts-game-engine/simulation/ai'
import { createFullAI } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { audit } from '@stacksjs/ts-game-engine/simulation/audit'
import { restore, save } from '@stacksjs/ts-game-engine/simulation/save'
import { playerSlotsForContent } from '@stacksjs/ts-game-engine/rendering/player-colors'

describe('Settlers III Gold campaign catalog, mission progression, and inventory validation (S3-076..S3-080, S3-082)', () => {
  test('catalog covers all 73 canonical Gold slots with acyclic unlock progression, and reports the media it lacks', () => {
    expect(CAMPAIGN_GROUPS.length).toBe(9)
    expect(CAMPAIGN_MISSIONS.length).toBe(73)

    // Checked against the media the project holds, which is none: the structure stands and every reference is missing.
    const result = validateCampaignInventory()
    expect(result.structureValid).toBe(true)
    expect(result.valid).toBe(false)
    expect(result.missionCount).toBe(73)
    expect(CAMPAIGN_MEDIA_AVAILABLE.size).toBe(0)
    expect(new Set(result.missingMedia)).toEqual(new Set(CAMPAIGN_MEDIA_REFERENCES))
    expect(result.errors.length).toBe(result.missingMedia.length)
    expect(result.errors.filter(e => e.startsWith('Unresolved briefing media')).length).toBe(73)

    // A manifest that holds everything the missions name resolves; one that lacks a single briefing names it.
    expect(validateCampaignInventory(CAMPAIGN_MISSIONS, CAMPAIGN_MEDIA_REFERENCES)).toMatchObject({ valid: true, structureValid: true, errors: [], missingMedia: [] })
    const briefing = CAMPAIGN_MISSIONS[3]!.media.briefing
    const lacking = validateCampaignInventory(CAMPAIGN_MISSIONS, new Set([...CAMPAIGN_MEDIA_REFERENCES].filter(key => key !== briefing)))
    expect(lacking).toMatchObject({ valid: false, structureValid: true, missingMedia: [briefing] })
    expect(lacking.errors).toEqual([`Unresolved briefing media for ${CAMPAIGN_MISSIONS[3]!.slot}: ${briefing}`])

    // A missing mission is a fault of structure, whatever the media (S3-082 test matrix).
    const missing = validateCampaignInventory(CAMPAIGN_MISSIONS.slice(1), CAMPAIGN_MEDIA_REFERENCES)
    expect(missing.valid).toBe(false)
    expect(missing.structureValid).toBe(false)
    expect(missing.errors.some(e => e.includes('tutorial'))).toBe(true)
  })

  test('every campaign group boots playable sessions with valid declarative missions, save/restore parity, and victory/defeat evaluation', () => {
    // Verify representative missions across all 9 groups (Tutorial, Base Roman/Egyptian/Asian, Mission CD x3, Amazons, Three Gods).
    const representativeSlots = [
      'tutorial',
      'base-roman-01', 'base-roman-08',
      'base-egyptian-01', 'base-egyptian-06',
      'base-asian-01', 'base-asian-04',
      'mission-roman-05', 'mission-egyptian-02', 'mission-asian-08',
      'amazons-01', 'amazons-12',
      'three-gods-01', 'three-gods-12',
    ]

    for (const slot of representativeSlots) {
      const { spec, session } = createCampaignSession(slot)
      expect(spec.slot).toBe(slot)
      expect(playerSlotsForContent(session.identity.content, session.state.players.length, [])).toHaveLength(spec.opponents.length + 1)
      expect(spec.evidenceStatus).toBe('engineering-fixture')
      expect(session.state.mission).toBeDefined()
      expect(session.state.mission!.definition.objectives.length).toBeGreaterThanOrEqual(1)
      expect(session.state.mission!.outcome['1']).toBe('playing')
      expect(audit(session.context)).toEqual([])

      // Step deterministically and verify save/restore checksum parity mid-mission.
      session.advance(20)
      const beforeChecksum = session.checksum()
      const saved = save(session)
      const restored = restore(saved, session.rules)
      expect(restored.checksum()).toBe(beforeChecksum)
      expect(restored.state.mission?.definition.id).toBe(`campaign-${slot}`)
    }
  })

  test('custom scenarios and imported user maps have local colors without weakening the demo catalog', () => {
    expect(playerSlotsForContent({ id: 'custom-scenario', digest: 'seed:1' }, 2, [])).toEqual([0, 1])
    expect(playerSlotsForContent({ id: 'user-map:four-realms', digest: 'a'.repeat(64) }, 4, [])).toEqual([0, 1, 2, 3])
    expect(() => playerSlotsForContent({ id: 'user-map:four-realms', digest: 'unverified' }, 4, [])).toThrow('unavailable')
    expect(() => playerSlotsForContent({ id: 'demo:unknown', digest: 'a'.repeat(64) }, 4, [])).toThrow('unavailable')
  })

  test('the HUD identifies a restored campaign and does not credit a custom victory with its mission ID', () => {
    const { session } = createCampaignSession('base-egyptian-01')
    session.advance(20)
    const saved = save(session)
    const restored = restore(saved, PUBLISHED_RULES)
    expect(snapshot(restored, null, '', 1)).toMatchObject({ campaignSlot: 'base-egyptian-01', civilization: 'egyptian', outcome: 'playing' })
    expect(snapshot(null, null, '', 1).campaignSlot).toBeNull()

    // Campaigns created before content tagging shared the generated content ID with editor scenarios.
    const legacy = restore({ ...saved, content: { id: 'generated', digest: 'unverified' } }, PUBLISHED_RULES)
    expect(snapshot(legacy, null, '', 1).campaignSlot).toBe('base-egyptian-01')

    const editor = createScenarioEditor(ROMAN_ENGINEERING)
    editor.setMission({
      id: 'campaign-base-egyptian-01', version: 1, objectives: [],
      triggers: [{ id: 'win', when: { kind: 'tick-at-least', tick: 1 }, then: [{ kind: 'victory', player: 1 }] }],
    })
    const custom = editor.compileToSession()
    custom.advance(40)
    const view = snapshot(restore(save(custom), PUBLISHED_RULES), null, '', 1)
    expect(view.outcome).toBe('won')
    expect(view.campaignSlot).toBeNull()
    expect(view.map).not.toContain('Campaign')
  })

  test('tutorial mission triggers actual victory and defeat paths cleanly', () => {
    const { session } = createCampaignSession('tutorial')
    const goal = campaignStart(session).planks + TUTORIAL_PLANKS
    expect(session.state.mission!.definition.objectives.find(o => o.id === 'primary')!.text).toBe(`Run your timber works until you hold ${goal} planks.`)
    // What the player starts with wins nothing, however long they wait.
    session.advance(200)
    expect(session.state.mission?.outcome['1']).toBe('playing')
    // Planks alone are not enough either: the timber works must stand.
    const stack = [...session.state.stacks.values()].find(st => st.owner === 1 && st.good === 'plank')!
    stack.amount += TUTORIAL_PLANKS + 40
    session.advance(25)
    expect(session.state.mission?.outcome['1']).toBe('playing')
    const castle = [...session.state.buildings.values()].find(b => b.owner === 1 && b.type === 'castle')!
    for (const type of ['woodcutter', 'sawmill']) session.state.buildings.set(session.state.nextId, { ...castle, id: session.state.nextId++, type, phase: 'active' })
    session.advance(25)
    expect(session.state.mission?.objectives['build-wood']).toBe('complete')
    expect(session.state.mission?.outcome['1']).toBe('won')
    expect(session.state.mission?.objectives.primary).toBe('complete')

    // Defeat path: if player 1 loses all castles/towers in a combat mission, human-defeated fires.
    const { session: roman3 } = createCampaignSession('base-roman-03')
    for (const b of roman3.state.buildings.values()) {
      if (b.owner === 1 && (b.type === 'castle' || b.type === 'small-tower')) b.owner = 2
    }
    roman3.advance(25)
    expect(roman3.state.mission?.outcome['1']).toBe('lost')
    expect(roman3.state.mission?.objectives.primary).toBe('failed')
  })

  test('no mission is decided before the player has done anything, and every goal can be reached on its map', () => {
    for (const spec of CAMPAIGN_MISSIONS) {
      const { session } = createCampaignSession(spec.slot)
      const start = campaignStart(session), { map } = session.state
      const goal = session.state.mission!.definition.triggers.map(t => JSON.stringify(t.when)).join(' ')
      if (spec.archetype === 'territory-expansion') {
        const tiles = Number(/"territory-at-least","player":1,"tiles":(\d+)/.exec(goal)![1])
        expect(tiles).toBeGreaterThanOrEqual(Math.ceil(start.tiles * TERRITORY_GROWTH))
        // There is that much land to take: the goal is under half of what is not water.
        const water = session.rules.terrain.findIndex(t => t.id === 'water')
        expect(tiles).toBeLessThan(map.terrain.filter(t => t !== water).length / 2)
      }
      if (spec.archetype === 'economy-gold') {
        const ore = session.rules.goods.indexOf('goldore') + 1, mountain = session.rules.terrain.findIndex(t => t.id === 'mountain')
        const tiles = [...map.resource.keys()].filter(i => map.resource[i] === ore && map.resourceAmount[i]! > 0)
        expect(tiles.length).toBeGreaterThan(0)
        // Ore a gold mine can stand on.
        expect(tiles.some(i => map.terrain[i] === mountain)).toBe(true)
      }
      session.advance(60)
      expect([spec.slot, session.state.mission!.outcome['1']]).toEqual([spec.slot, 'playing'])
      session.dispose()
    }
  }, 120_000)

  test.each(['mission-roman-06', 'base-egyptian-06', 'mission-asian-06'])('defense mission %s is not won by waiting: the computer opponent takes an undefended castle first', slot => {
    const { spec, session } = createCampaignSession(slot)
    const limit = DEFENSE_MINUTES * 60 * session.rules.tickRate
    expect(session.state.mission!.definition.objectives[0]!.text).toBe(`Hold your settlement for ${DEFENSE_MINUTES} minutes or defeat every invader.`)
    expect(JSON.stringify(session.state.mission!.definition.triggers)).toContain(`"tick":${limit}`)
    // Driven as the play page drives it: every computer player decides, then the world advances one tick.
    const computers = session.state.players.filter(p => p.controller === 'computer').map((p, i) => ({ ai: createFullAI(p.id, { difficulty: spec.opponents[i]?.difficulty ?? 'normal' }), sequence: { next: 1 } }))
    while (session.state.tick < limit && session.state.mission!.outcome['1'] === 'playing') {
      for (const c of computers) stepAI(session, c.ai, c.sequence)
      session.advance(1)
    }
    expect(session.state.mission!.outcome['1']).toBe('lost')
    expect(session.state.tick).toBeLessThan(limit)
    expect([...session.state.settlers.values()].some(p => p.owner === 2 && p.soldier)).toBe(true)
    session.dispose()
  }, 180_000)

  test('launching a mission requires its predecessors and retrying never revokes an unlock', () => {
    const progress = new CampaignProgress()
    expect(() => progress.launch('base-roman-02')).toThrow('Base Roman 1')
    const { session } = progress.launch('base-roman-01')
    progress.recordOutcome('base-roman-01', 'lost')
    expect(progress.nextSlot('base-roman-01')).toBeNull()
    expect(() => progress.launch('base-roman-02', session)).toThrow('Base Roman 1')

    progress.recordOutcome('base-roman-01', 'won')
    const saved = CampaignProgress.restore(JSON.parse(JSON.stringify(progress.snapshot())))
    expect(saved.nextSlot('base-roman-01')).toBe('base-roman-02')
    const retry = saved.launch('base-roman-01', session)
    expect(retry.session.state.tick).toBe(0)
    saved.recordOutcome('base-roman-01', 'playing')
    saved.recordOutcome('base-roman-01', 'lost')
    expect(saved.nextSlot('base-roman-01')).toBeNull()
    expect(saved.launch('base-roman-02').spec.index).toBe(2)
    expect(saved.completed.size).toBe(1)
    expect(saved.isUnlocked('base-egyptian-02')).toBe(false)
  })

  test('each campaign ends in its own group and each earned unlock survives reload', () => {
    let progress = new CampaignProgress()
    for (const group of CAMPAIGN_GROUPS) {
      const missions = CAMPAIGN_MISSIONS.filter(m => m.campaign === group.id)
      for (const [i, mission] of missions.entries()) {
        expect(progress.isUnlocked(mission.slot)).toBe(true)
        progress.recordOutcome(mission.slot, 'won')
        progress = CampaignProgress.restore(progress.snapshot())
        expect(progress.nextSlot(mission.slot)).toBe(missions[i + 1]?.slot ?? null)
      }
    }
    expect(progress.completed.size).toBe(73)
  })

  test('campaign progression enforces unlock prerequisites, persists across serialization, and rejects malformed snapshots', () => {
    const progress = new CampaignProgress()
    expect(progress.isUnlocked('tutorial')).toBe(true)
    expect(progress.isUnlocked('base-roman-01')).toBe(true)
    expect(progress.isUnlocked('base-roman-02')).toBe(false)
    expect(progress.isUnlocked('amazons-01')).toBe(true)
    expect(progress.isUnlocked('amazons-02')).toBe(false)
    expect(progress.isUnlocked('three-gods-01')).toBe(true)

    progress.recordOutcome('base-roman-01', 'lost')
    expect(progress.isUnlocked('base-roman-02')).toBe(false)
    expect(progress.lastOutcomes['base-roman-01']).toBe('lost')

    progress.recordOutcome('base-roman-01', 'won')
    expect(progress.isUnlocked('base-roman-02')).toBe(true)

    const restored = CampaignProgress.restore(progress.snapshot())
    expect(restored.isUnlocked('base-roman-02')).toBe(true)
    expect(restored.isUnlocked('base-roman-03')).toBe(false)

    expect(() => CampaignProgress.restore({ version: 1, completed: ['nonexistent-slot'], attempted: [], lastOutcomes: {} })).toThrow()
    expect(() => CampaignProgress.restore({ version: 99, completed: [], attempted: [], lastOutcomes: {} })).toThrow()
    expect(CAMPAIGN_BY_SLOT.size).toBe(73)
  })
})
