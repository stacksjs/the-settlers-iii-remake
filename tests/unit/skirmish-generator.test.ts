import { describe, expect, test } from 'bun:test'
import { audit, checksum } from '../../resources/game/engine'
import { relation } from '../../resources/game/engine/diplomacy'
import { createSkirmishSession, RESOURCE_PRESETS, validateSkirmishConfig } from '../../resources/game/skirmish-generator'
import type { SkirmishConfig } from '../../resources/game/skirmish-generator'

describe('skirmish setup, difficulty, teams, victory modes, and seeded random maps (S3-074)', () => {
  test('repeating a configured skirmish seed yields identical map, starts, diplomacy, and checksums across all templates', () => {
    for (const template of ['continent', 'archipelago', 'riverlands', 'highlands'] as const) {
      const cfg: SkirmishConfig = {
        seed: 20261215,
        template,
        size: 'small',
        resources: 'medium',
        victory: 'elimination',
        players: [
          { name: 'Rome', civilization: 'roman', controller: 'human', team: 1 },
          { name: 'Egypt', civilization: 'egyptian', controller: 'computer', team: 2, difficulty: 'normal' },
        ],
      }
      const a = createSkirmishSession(cfg)
      const b = createSkirmishSession(cfg)
      expect(a.skipped).toEqual({})
      expect(b.skipped).toEqual({})
      a.advance(40); b.advance(40)
      expect(checksum(a.state)).toBe(checksum(b.state))
      expect(audit(a.context)).toEqual([])
    }
  })

  test('supports 4-player team alliances, resource presets, and economic/territory victory modes', () => {
    const cfg: SkirmishConfig = {
      seed: 777,
      template: 'continent',
      size: 'medium',
      resources: 'high',
      victory: 'economic-gold',
      players: [
        { name: 'P1', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'P2', civilization: 'asian', controller: 'human', team: 1 },
        { name: 'P3', civilization: 'egyptian', controller: 'computer', team: 2, difficulty: 'easy' },
        { name: 'P4', civilization: 'amazon', controller: 'computer', team: 2, difficulty: 'hard' },
      ],
    }
    const s = createSkirmishSession(cfg)
    expect(s.skipped).toEqual({})
    expect(s.state.players.length).toBe(4)
    expect(relation(s.state, 1, 2)).toBe('ally')
    expect(relation(s.state, 3, 4)).toBe('ally')
    expect(relation(s.state, 1, 3)).toBe('war')
    expect(s.state.ledger[1]!.created).toEqual(RESOURCE_PRESETS.high.goods)
    expect(s.state.mission?.definition.objectives.length).toBe(4)
    expect(audit(s.context)).toEqual([])

    // Territory victory mode validates cleanly too.
    const territoryMatch = createSkirmishSession({ ...cfg, victory: 'territory', size: 'small', players: cfg.players.slice(0, 2).map((p, i) => ({ ...p, team: i + 1 })) })
    expect(territoryMatch.state.mission?.definition.triggers[0]!.when.kind).toBe('territory-at-least')
  })

  test('rejects invalid skirmish configurations cleanly', () => {
    expect(() => validateSkirmishConfig({
      seed: 1, template: 'continent', size: 'small', resources: 'low', victory: 'elimination',
      players: [{ name: 'Solo', civilization: 'roman', controller: 'human', team: 1 }],
    })).toThrow(/2 to 4/)
    expect(() => validateSkirmishConfig({
      seed: 1, template: 'continent', size: 'small', resources: 'low', victory: 'elimination',
      players: [
        { name: 'A', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'B', civilization: 'roman', controller: 'computer', team: 1 },
      ],
    })).toThrow(/two opposing teams/)
  })
})
