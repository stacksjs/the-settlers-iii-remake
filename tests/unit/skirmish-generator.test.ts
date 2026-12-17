import { describe, expect, test } from 'bun:test'
import { audit, checksum } from '../../resources/game/engine'
import { relation } from '../../resources/game/engine/diplomacy'
import { neighbours } from '../../resources/game/engine/geometry'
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

  test('every homeland holds a coal mine and an iron mine together', () => {
    for (const template of ['continent', 'archipelago', 'riverlands', 'highlands'] as const) {
      for (const size of ['small', 'medium'] as const) {
        const s = createSkirmishSession({ seed: 77, template, size, resources: 'medium', victory: 'elimination', players: [
          { name: 'Rome', civilization: 'roman', controller: 'human', team: 1 },
          { name: 'Egypt', civilization: 'egyptian', controller: 'computer', team: 2, difficulty: 'normal' },
        ] })
        const { map } = s.state, w = map.width
        for (const player of [1, 2]) {
          // Sites of a mine whose work reaches ore of its kind, on the player's own land.
          const sites = (mine: string, ore: string): number[] => {
            const good = s.rules.goods.indexOf(ore) + 1, rule = s.rules.buildings.find(b => b.id === mine)!
            const radius = (rule.workflow as { radius: number }).radius
            const field = [...map.resource.keys()].filter(t => map.resource[t] === good)
            return [...map.owner.keys()].filter(t => map.owner[t] === player && !s.placement(player, mine, t % w, Math.floor(t / w))
              && field.some(o => Math.max(Math.abs(o % w - t % w), Math.abs(Math.floor(o / w) - Math.floor(t / w))) <= radius))
          }
          const coal = sites('coal-mine', 'coal')
          expect([template, size, player, coal.length > 0]).toEqual([template, size, player, true])
          // Wherever the coal mine goes, even on the site nearest the iron, an iron mine still fits by its ore.
          const iron = sites('iron-mine', 'ironore')
          expect(iron.length).toBeGreaterThan(0)
          const centre = iron[Math.floor(iron.length / 2)]!
          const nearest = coal.toSorted((a, b) => Math.hypot(a % w - centre % w, Math.floor(a / w) - Math.floor(centre / w)) - Math.hypot(b % w - centre % w, Math.floor(b / w) - Math.floor(centre / w)))[0]!
          expect(s.enqueue({ tick: s.state.tick, player, seq: 1, type: 'build', building: 'coal-mine', x: nearest % w, y: Math.floor(nearest / w) })).toBeNull()
          s.advance(1)
          expect([...s.state.buildings.values()].some(b => b.owner === player && b.type === 'coal-mine')).toBe(true)
          expect([template, size, player, sites('iron-mine', 'ironore').length > 0]).toEqual([template, size, player, true])
        }
      }
    }
  })

  test('an archipelago parts the two players by water from edge to edge', () => {
    for (const size of ['small', 'medium'] as const) {
      const s = createSkirmishSession({ seed: 31, template: 'archipelago', size, resources: 'medium', victory: 'elimination', players: [
        { name: 'Rome', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Egypt', civilization: 'egyptian', controller: 'computer', team: 2, difficulty: 'normal' },
      ] })
      const { map } = s.state, walkable = new Set(s.rules.terrain.flatMap((t, i) => t.walkable ? [i] : []))
      const castle = (player: number) => { const b = [...s.state.buildings.values()].find(b => b.owner === player && b.type === 'castle')!; return b.y * map.width + b.x }
      const reached = new Set([castle(1)]), open = [castle(1)]
      while (open.length) for (const next of neighbours(map, open.pop()!)) if (!reached.has(next) && walkable.has(map.terrain[next]!)) { reached.add(next); open.push(next) }
      expect([size, reached.has(castle(2))]).toEqual([size, false])
    }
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
