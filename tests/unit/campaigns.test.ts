import { describe, expect, test } from 'bun:test'
import {
  CAMPAIGN_BY_SLOT,
  CAMPAIGN_GROUPS,
  CAMPAIGN_MEDIA_MANIFEST,
  CAMPAIGN_MISSIONS,
  CampaignProgress,
  createCampaignSession,
  validateCampaignInventory,
} from '../../resources/game/campaigns'
import { audit } from '../../resources/game/engine/audit'
import { restore, save } from '../../resources/game/engine/save'

describe('Settlers III Gold campaign catalog, mission progression, and inventory validation (S3-076..S3-080, S3-082)', () => {
  test('catalog covers all 73 canonical Gold slots with acyclic unlock progression and resolved media', () => {
    expect(CAMPAIGN_GROUPS.length).toBe(9)
    expect(CAMPAIGN_MISSIONS.length).toBe(73)

    const result = validateCampaignInventory(CAMPAIGN_MISSIONS, CAMPAIGN_MEDIA_MANIFEST)
    expect(result.valid).toBe(true)
    expect(result.errors).toEqual([])
    expect(result.missionCount).toBe(73)

    // Missing mission or unresolved media must be rejected explicitly (S3-082 test matrix).
    const missing = validateCampaignInventory(CAMPAIGN_MISSIONS.slice(1), CAMPAIGN_MEDIA_MANIFEST)
    expect(missing.valid).toBe(false)
    expect(missing.errors.some(e => e.includes('tutorial'))).toBe(true)

    const emptyMedia = validateCampaignInventory(CAMPAIGN_MISSIONS, new Set())
    expect(emptyMedia.valid).toBe(false)
    expect(emptyMedia.errors.some(e => e.includes('Unresolved briefing media'))).toBe(true)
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

  test('tutorial mission triggers actual victory and defeat paths cleanly', () => {
    const { session } = createCampaignSession('tutorial')
    // Tutorial starts with high resource stock (36 planks >= 12), so advancing past trigger cadence (20 ticks) wins.
    session.advance(25)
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
