import { describe, expect, test } from 'bun:test'
import { newSession } from '../../resources/game/controller'
import type { Session } from '@stacksjs/ts-game-engine/simulation'
import { audit, checksum, createSession, describeMap, findBuildingSite, GOLD_ENGINEERING, restore, save } from '@stacksjs/ts-game-engine/simulation'
import { relation } from '@stacksjs/ts-game-engine/simulation/diplomacy'
import { area, neighbours, pointOf } from '@stacksjs/ts-game-engine/simulation/geometry'
import { buildSkirmishMission, createSkirmishSession, RESOURCE_PRESETS, validateSkirmishConfig } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import type { SkirmishConfig } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

const goldMatch: SkirmishConfig = {
  seed: 77, template: 'continent', size: 'small', resources: 'low', victory: 'economic-gold',
  players: [
    { name: 'Rome', civilization: 'roman', controller: 'human', team: 1 },
    { name: 'Asia', civilization: 'asian', controller: 'computer', team: 2 },
    { name: 'Egypt', civilization: 'egyptian', controller: 'computer', team: 1 },
    { name: 'Amazon', civilization: 'amazon', controller: 'computer', team: 2 },
  ],
}

// Use the actual mine radius on the six-neighbour map, then build through normal orders.
function placeMine(s: Session, player: number, building: string): void {
  const { map } = s.state
  const work = s.rules.buildings.find(b => b.id === building)!.workflow
  if (work.kind !== 'extract') throw new Error('Expected a mine')
  const ore = s.rules.goods.indexOf(work.resource) + 1
  const deposits = [...map.resource.keys()].filter(t => map.owner[t] === player && map.resource[t] === ore)
  // A mine can work an adjacent vein when its full footprint cannot fit directly over it.
  const sites = [...new Set([...deposits, ...deposits.flatMap(t => area(map, pointOf(map, t), work.radius))])]
    .map(t => pointOf(map, t)).filter(p => !s.placement(player, building, p.x, p.y))
    .map(p => ({ ...p, supply: area(map, p, work.radius).reduce((n, t) => n + (map.resource[t] === ore ? map.resourceAmount[t]! : 0), 0) }))
    .sort((a, b) => b.supply - a.supply)
  expect(sites[0]?.supply ?? 0).toBeGreaterThanOrEqual(20)
  const { x, y } = sites[0]!
  expect(s.enqueue({ tick: s.state.tick, player, seq: 1, type: 'build', building, x, y })).toBeNull()
  s.advance()
  expect(s.state.results.at(-1)?.ok).toBe(true)
}

function placeWinery(s: Session): void {
  const { map } = s.state
  const grass = s.rules.terrain.findIndex(t => t.id === 'grass')
  let peak = -1
  for (const [tile, height] of map.elevation.entries()) {
    if (map.owner[tile] === 1 && map.terrain[tile] === grass && height > (map.elevation[peak] ?? 0)) peak = tile
  }
  expect(peak).toBeGreaterThan(0)
  const hill = pointOf(map, peak)
  const site = findBuildingSite(s, 1, 'winery', hill)!
  expect(s.enqueue({ tick: 0, player: 1, seq: 1, type: 'build', building: 'winery', ...site })).toBeNull()
  s.advance()
  const winery = s.view(1).buildings.find(b => b.type === 'winery')!
  expect(s.enqueue({ tick: 1, player: 1, seq: 2, type: 'work-area', building: winery.id, ...hill })).toBeNull()
}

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
    expect(territoryMatch.view(1).mission?.objectives[0]?.text).toContain('3226 tiles')
  })

  test('the territory race requires at least 35 percent of the whole map', () => {
    const game = createSkirmishSession({ ...goldMatch, victory: 'territory' })
    const land = game.state.map.owner
    expect(land.length).toBe(96 * 96)
    land.fill(0)
    land.fill(1, 0, 3225)
    game.advance()
    expect(game.view(1).mission?.outcome).toBe('playing')
    land[3225] = 1
    game.advance(40)
    expect(game.view(1).mission?.outcome).toBe('won')
    game.dispose()
  })

  test('eliminated teams lose immediately and only the surviving team wins in every mode, including after restore', () => {
    for (const victory of ['economic-gold', 'territory', 'elimination'] as const) {
      const players = goldMatch.players.map((p, i) => i === 3 ? { ...p, team: 3 } : p)
      const s = createSkirmishSession({ ...goldMatch, victory, players })
      for (const player of [1, 2]) {
        const castle = s.view(player).buildings.find(b => b.owner === player)!
        expect(s.enqueue({ tick: 0, player, seq: 1, type: 'demolish', building: castle.id })).toBeNull()
      }
      s.advance(20)
      expect(players.map((p, i) => s.view(i + 1).mission?.outcome)).toEqual(['playing', 'lost', 'playing', 'playing'])
      const resumed = restore(JSON.parse(JSON.stringify(save(s))), s.rules)
      const lastEnemy = resumed.view(4).buildings.find(b => b.owner === 4)!
      expect(resumed.enqueue({ tick: 20, player: 4, seq: 1, type: 'demolish', building: lastEnemy.id })).toBeNull()
      resumed.advance(40)
      expect(players.map((p, i) => resumed.view(i + 1).mission?.outcome)).toEqual(['won', 'lost', 'won', 'lost'])
      expect(players.map((p, i) => resumed.view(i + 1).mission?.objectives[0]?.status)).toEqual(['complete', 'failed', 'complete', 'failed'])
    }
  })

  test('two teams reaching the territory target together get one consistent result in seat order', () => {
    const locations = [[[22, 22], [69, 22]], [[22, 70], [69, 70]], [[47, 48]], [[47, 30]]] as const
    const players = goldMatch.players.map((p, i) => {
      const buildings = locations[i]!.map(([x, y]) => ({ type: 'castle', x, y }))
      return { ...p, start: buildings[0]!, scenario: { buildings, settlers: [] } }
    })
    const mission = buildSkirmishMission({ ...goldMatch, victory: 'territory' })
    const map = describeMap(GOLD_ENGINEERING, { width: 96, height: 96, base: 'grass', features: [] })
    const s = createSession({ rules: GOLD_ENGINEERING, players, map, mission, seed: goldMatch.seed })
    expect(s.skipped).toEqual({})
    for (const player of [1, 2]) expect(s.state.map.owner.filter(o => o === player).length).toBeGreaterThanOrEqual(3226)
    s.advance(41)
    expect(players.map((p, i) => s.view(i + 1).mission?.outcome)).toEqual(['won', 'lost', 'won', 'lost'])
    expect(players.map((p, i) => s.view(i + 1).mission?.objectives[0]?.status)).toEqual(['complete', 'failed', 'complete', 'failed'])
  })

  test('no team wins when every castle is lost at the same time', () => {
    const s = createSkirmishSession(goldMatch)
    for (const b of s.state.buildings.values()) {
      expect(s.enqueue({ tick: 0, player: b.owner, seq: 1, type: 'demolish', building: b.id })).toBeNull()
    }
    s.advance(41)
    for (const player of [1, 2, 3, 4]) {
      expect(s.view(player).mission?.outcome).toBe('lost')
      expect(s.view(player).mission?.objectives[0]?.status).toBe('failed')
    }
  })

  test('a Roman free settlement can grow grapes and press wine near the castle', () => {
    const s = newSession(77, 'roman')
    placeWinery(s)
    for (let i = 0; i < 160 && (s.view(1).goods.wine ?? 0) < 2; i++) s.advance(100)
    expect(s.view(1).goods.wine ?? 0).toBeGreaterThanOrEqual(2)
    expect(audit(s.context)).toEqual([])
    s.dispose()
  }, 15000)

  test('free settlements can extract the minerals their civilization uses', () => {
    for (const civilization of ['egyptian', 'asian', 'amazon'] as const) {
      const s = newSession(77, civilization)
      // Reserve a preferred meal for each of the two Amazon mines.
      if (civilization === 'amazon') {
        expect(s.enqueue({ tick: 0, player: 1, seq: 0, type: 'settings', settings: { distribution: { bread: { 'gem-mine': 0 }, meat: { 'sulfur-mine': 0 } } } })).toBeNull()
        s.advance()
      }
      if (civilization !== 'asian') placeMine(s, 1, 'gem-mine')
      if (civilization !== 'egyptian') placeMine(s, 1, 'sulfur-mine')
      s.advance(5000)
      if (civilization !== 'asian') expect(s.view(1).goods.gems ?? 0).toBeGreaterThan(1)
      if (civilization !== 'egyptian') expect(s.view(1).goods.sulfur ?? 0).toBeGreaterThan(1)
      expect(audit(s.context)).toEqual([])
      s.dispose()
    }
  }, 15000)

  test('each homeland can produce its faction goods from the local terrain', () => {
    for (const template of ['continent', 'archipelago', 'riverlands', 'highlands'] as const) {
      const s = createSkirmishSession({ ...goldMatch, template, resources: 'high', victory: 'elimination' })
      placeWinery(s)
      placeMine(s, 2, 'sulfur-mine')
      placeMine(s, 3, 'gem-mine')
      placeMine(s, 4, 'sulfur-mine')
      placeMine(s, 4, 'gem-mine')
      const production = () => [s.view(1).goods.wine, s.view(2).goods.sulfur, s.view(3).goods.gems, s.view(4).goods.sulfur, s.view(4).goods.gems]
      for (let i = 0; i < 160 && production().some(n => (n ?? 0) < 2); i++) s.advance(100)
      for (const amount of production()) expect(amount ?? 0).toBeGreaterThanOrEqual(2)
      expect(audit(s.context)).toEqual([])
      s.dispose()
    }
  }, 60000)

  test('low starting stock can support mining, smelting and storing the full 20 bars', () => {
    const s = createSkirmishSession(goldMatch)
    placeMine(s, 1, 'coal-mine')
    placeMine(s, 1, 'gold-mine')
    const site = findBuildingSite(s, 1, 'gold-smelter', s.view(1).buildings[0]!)!
    expect(s.enqueue({ tick: s.state.tick, player: 1, seq: 2, type: 'build', building: 'gold-smelter', ...site })).toBeNull()
    for (let i = 0; i < 100 && s.view(1).mission?.outcome === 'playing'; i++) s.advance(100)
    expect(s.view(1).goods.gold ?? 0).toBeGreaterThanOrEqual(20)
    expect(goldMatch.players.map((p, i) => s.view(i + 1).mission?.outcome)).toEqual(['won', 'lost', 'won', 'lost'])
    expect(audit(s.context)).toEqual([])
  })

  test('all four seats can build both productive mines on every template, size and faction profile', () => {
    for (const template of ['continent', 'archipelago', 'riverlands', 'highlands'] as const) {
      for (const size of ['small', 'medium', 'large'] as const) {
        for (const civilization of ['roman', 'egyptian', 'asian', 'amazon', 'mixed'] as const) {
          const players = civilization === 'mixed' ? goldMatch.players : goldMatch.players.map(p => ({ ...p, civilization }))
          const s = createSkirmishSession({ ...goldMatch, seed: 3, template, size, players, resources: 'high' })
          for (const player of [1, 2, 3, 4]) {
            placeMine(s, player, 'coal-mine')
            placeMine(s, player, 'gold-mine')
            expect(findBuildingSite(s, player, 'gold-smelter', s.view(player).buildings[0]!)).not.toBeNull()
          }
          s.dispose()
        }
      }
    }
  }, 15000)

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
