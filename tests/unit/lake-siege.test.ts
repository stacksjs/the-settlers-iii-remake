import { existsSync } from 'node:fs'
import { expect, test } from 'bun:test'
import { AMAZON_ENGINEERING, audit, checksum, createSession, describeMap, GOLD_ENGINEERING, PUBLISHED_RULES, restore, save, validateRules } from '@stacksjs/ts-game-engine/simulation'
import { publishedProfile } from '@stacksjs/ts-game-engine/simulation/catalog'
import { doorOf, tileOf } from '@stacksjs/ts-game-engine/simulation/context'
import { distance, pointOf } from '@stacksjs/ts-game-engine/simulation/geometry'
import { route } from '@stacksjs/ts-game-engine/simulation/routing'
import { siegePassable, siegeRoute } from '@stacksjs/ts-game-engine/simulation/siege'
import { loadUserS3Map } from '../../resources/game/original-map-loader'
import { siegePanel } from '../../resources/game/siege-panel'
import { DEMO_ARCHIVE, loadDemoMaps } from '../../scripts/maps'
import { building, conserved, order, run, until } from '../fixtures/engine'

test.skipIf(!existsSync(DEMO_ARCHIVE))('a war gong can reach a firing position for the supplied island tower from the Amazon opening', async () => {
  const { bytes } = (await loadDemoMaps()).maps.find(m => m.path === 'Map/SINGLE/demo.map')!
  const { session: s } = loadUserS3Map(bytes, 'Harbor.map', 1)
  try {
    const { map, buildings } = s.state
    const tower = [...buildings.values()].find(b => b.x === 186 && b.y === 146)!
    expect(tower).toMatchObject({ owner: 2, type: 'small-tower' })
    const from = 369 * map.width + 77, goal = tileOf(s.context, tower)
    expect(map.owner[from]).toBe(1)
    expect(siegePassable(s.context, from)).toBe(true)
    expect(route(s.context, from, doorOf(s.context, tower), { limit: map.width * map.height }).ok).toBe(false)
    expect(siegeRoute(s.context, from, goal, 16, map.width * map.height)).toBeNull()
    const gong = s.rules.buildings.find(b => b.id === 'gong-hall')!.siege!
    expect(siegeRoute(s.context, from, goal, gong.range[1])).toBeNull()
    const path = siegeRoute(s.context, from, goal, gong.range[1], gong.routeLimit)
    expect(path).not.toBeNull()
    expect(path!.every(t => siegePassable(s.context, t))).toBe(true)
    expect(distance(pointOf(map, path!.at(-1)!), tower)).toBe(17)
  }
  finally { s.dispose() }
}, 30000)

test('new Amazon and combined profiles agree, and old saved gongs retain the old reach', () => {
  for (const [current, version] of [[AMAZON_ENGINEERING, '0.22.0'], [GOLD_ENGINEERING, '0.17.0']] as const) {
    const old = publishedProfile(current.id, version)
    const range = (rules: typeof old) => rules.buildings.find(b => b.id === 'gong-hall')!.siege!.range
    expect(range(old)).toEqual([3, 12])
    expect(range(current)).toEqual([3, 17])
  }
})

test('siege routing budgets stay bounded', () => {
  const rules = structuredClone(AMAZON_ENGINEERING)
  const gong = rules.buildings.find(b => b.id === 'gong-hall')!.siege!
  for (const invalid of [0, -1, 3.5, 65_537]) {
    gong.routeLimit = invalid
    expect(() => validateRules(rules)).toThrow(/invalid route limit/)
  }
})

for (const rules of [publishedProfile('gold-engineering', '0.17.0'), GOLD_ENGINEERING]) {
  test(`Gold ${rules.version} resolves a cross-water assault using its saved range`, () => {
    const map = describeMap(rules, { width: 96, height: 96, base: 'grass', seed: 11, features: [] })
    const water = rules.terrain.findIndex(t => t.id === 'water')
    for (let y = 0; y < 96; y++) for (let x = 46; x < 60; x++) map.terrain[y * 96 + x] = water
    const carriers = Array.from({ length: 12 }, (_, i) => ({ profession: 'carrier', x: 30 + i % 6, y: 40 + Math.floor(i / 6) }))
    const s = createSession({
      rules, seed: 11, map,
      players: [
        { name: 'West', civilization: 'amazon', start: { x: 24, y: 38 }, scenario: {
          buildings: [{ type: 'castle', x: 24, y: 38 }, { type: 'gong-hall', x: 34, y: 46 }, { type: 'small-temple', x: 30, y: 26 }, { type: 'large-temple', x: 16, y: 20 }],
          settlers: [...carriers, { profession: 'priest', x: 31, y: 37 }],
        } },
        { name: 'East', civilization: 'roman', start: { x: 62, y: 38 }, scenario: {
          buildings: [{ type: 'small-tower', x: 62, y: 38 }],
          settlers: [65, 66, 67].map(x => ({ profession: 'swordsman', x, y: 40 })),
        } },
      ],
      piles: Object.entries({ plank: 3, iron: 2, gold: 1, gems: 2, mead: 2 }).map(([good, amount], i) => ({ good, amount, x: 32 + i, y: 36 })),
      mission: { id: 'lake-siege', version: 1, objectives: [], triggers: [
        { id: 'win', when: { kind: 'player-defeated', player: 2 }, then: [{ kind: 'victory', player: 1 }] },
      ] },
    })
    const tower = building(s, 'small-tower')!
    const priest = [...s.state.settlers.values()].find(p => p.profession === 'priest')!
    order(s, 'build-siege', { building: building(s, 'gong-hall')!.id })
    until(s, () => !!s.state.siege?.length, 6000, false)
    const gong = s.state.siege![0]!
    order(s, 'resupply-siege', { siege: gong.id })
    until(s, () => gong.ammo === 2 && (s.state.players[0]!.religion?.manna ?? 0) >= 10, 4000, false)
    order(s, 'move-siege', { siege: [gong.id], x: 44, y: 38 })
    until(s, () => gong.x === 44 && gong.y === 38 && gong.next < 0, 1000, false)
    expect([...s.state.settlers.values()].some(p => p.inside === tower.id && p.soldier)).toBe(true)
    expect(siegePanel(s.view(1), rules).siegeTargets).toEqual([])
    const attack = { siege: [gong.id], building: tower.id }
    expect(() => order(s, 'attack-siege', attack)).toThrow(/visible/)
    order(s, 'cast', { priest: priest.id, spell: 'disperse-fog', x: tower.x, y: tower.y })
    until(s, () => s.view(1).buildings.some(b => b.id === tower.id), 120, false)
    const current = rules === GOLD_ENGINEERING
    const panel = siegePanel(s.view(1), rules)
    expect(panel.siege[0]).toMatchObject({ max: current ? 17 : 12, ammo: 2 })
    expect(panel.siegeTargets.map(b => b.id)).toEqual([tower.id])
    order(s, 'attack-siege', attack)
    if (current) {
      until(s, () => !!s.state.projectiles?.some(p => p.target === tower.id), 120, false)
      expect(distance(gong, tower)).toBe(17)
      expect(s.state.projectiles![0]!.arrives - s.state.projectiles![0]!.fired).toBe(38)
      expect(gong.ammo).toBe(1)
      expect(tower.health ?? 100).toBe(100)
    }
    else {
      expect(s.view(1).events.some(e => e.type === 'siege-blocked')).toBe(true)
    }
    const resumed = restore(JSON.parse(JSON.stringify(save(s))), PUBLISHED_RULES)
    for (const game of [s, resumed]) {
      run(game, 180, false)
      expect(game.state.siege![0]!.ammo).toBe(current ? 0 : 2)
      expect(game.state.buildings.has(tower.id)).toBe(!current)
      expect(game.view(1).mission!.outcome).toBe(current ? 'won' : 'playing')
      expect(conserved(game, 1) && conserved(game, 2)).toBe(true)
      expect(audit(game.context)).toEqual([])
    }
    expect(checksum(resumed.state)).toBe(checksum(s.state))
    resumed.dispose()
    s.dispose()
  }, 15000)
}
