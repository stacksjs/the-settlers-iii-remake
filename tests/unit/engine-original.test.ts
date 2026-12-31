import { describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { audit, checksum, createSession, PUBLISHED_RULES, restore, save, worldFromOriginal } from '@stacksjs/ts-game-engine/simulation'
import { decodeOriginalMap } from '../../scripts/lib/s3-map'
import { DEMO_ARCHIVE, loadDemoMaps } from '../../scripts/maps'
import { conserved, rules, run } from '../fixtures/engine'

const archive = existsSync(DEMO_ARCHIVE)

describe('worlds from original maps', () => {
  test.skipIf(!archive)('the demo maps become engine worlds with original terrain, deposits and Roman scenarios', async () => {
    const { maps } = await loadDemoMaps()
    for (const demo of maps) {
      const decoded = decodeOriginalMap(demo.bytes)
      const world = worldFromOriginal(rules, decoded)
      expect(world.map.width).toBe(decoded.area.size)
      // Every landscape code the demo uses is classified; nothing silently becomes grass.
      expect(Object.keys(world.diagnostics).filter(k => k.startsWith('landscape'))).toEqual([])
      const sea = [...decoded.area.landscape].filter(code => code <= 7).length
      expect(world.map.terrain.filter(t => rules.terrain[t]!.water).length).toBe(sea)
      expect(world.map.object.some(Boolean)).toBe(true)
      expect(world.map.resource.some(Boolean)).toBe(true)
      expect(Math.max(...world.map.elevation)).toBeLessThanOrEqual(Math.round(225 * 127 / 225))
      if (!world.players.length) continue
      const session = createSession({ rules, map: world.map, seed: 1, players: world.players, piles: world.piles, content: { id: demo.path, digest: demo.sha256 } })
      const placed = [...session.state.buildings.values()].length
      if (world.players.some(p => p.scenario?.buildings.length)) expect(placed).toBeGreaterThan(0)
      expect(session.state.map.owner.some(Boolean)).toBe(true)
      run(session, 400)
      for (const p of session.state.players) expect(conserved(session, p.id)).toBe(true)
      const copy = restore(JSON.parse(JSON.stringify(save(session))), rules)
      expect(copy.identity.content).toEqual({ id: demo.path, digest: demo.sha256 })
      copy.advance(20); session.advance(20)
      expect(checksum(copy.state)).toBe(checksum(session.state))
    }
  }, 120_000)

  test('unsupported civilizations and records are reported, not approximated', () => {
    const size = 32, area = { size, elevation: new Uint8Array(size * size).fill(90), landscape: new Uint8Array(size * size).fill(16), objects: new Uint8Array(size * size), resourceType: new Uint8Array(size * size), resourceAmount: new Uint8Array(size * size) }
    area.objects[6] = 40; area.objects[7] = 70; area.objects[8] = 120; area.resourceType[9] = 4; area.resourceAmount[9] = 3
    const world = worldFromOriginal(rules, {
      area,
      players: [{ index: 0, civilization: 3, startX: 5, startY: 5, name: 'Amazons' }, { index: 1, civilization: 0, startX: 20, startY: 20, name: 'Rome' }],
      settlers: [{ player: 1, referenceName: 'BEARER', x: 20, y: 21 }, { player: 1, referenceName: 'SWORDSMAN_L3', x: 20, y: 22 }, { player: 1, referenceName: 'DONKEY', x: 20, y: 23 }, { player: 0, referenceName: 'BEARER', x: 5, y: 6 }],
      buildings: [{ player: 1, referenceName: 'TOWER', x: 20, y: 20, soldiers: { archer2: 1, sword1: 0 } }, { player: 1, referenceName: 'HARBOR', x: 10, y: 10 }],
      stacks: [{ x: 22, y: 24, referenceName: 'PLANK', amount: 8 }, { x: 22, y: 25, referenceName: 'Schiesspulver', amount: 2 }],
    })
    expect(world.players).toHaveLength(1)
    // Soldiers keep their class and rank, including those the map stations in a building.
    expect(world.players[0]!.scenario).toEqual({ buildings: [{ type: 'small-tower', x: 20, y: 20 }], settlers: [{ profession: 'bowman', x: 20, y: 20, rank: 2 }, { profession: 'carrier', x: 20, y: 21 }, { profession: 'swordsman', x: 20, y: 22, rank: 3 }] })
    expect(world.diagnostics).toMatchObject({ 'scenery MUSHROOM drawn only': 1, 'player 0 civilization 3 not implemented': 1, 'settler DONKEY not represented': 1, 'settlers of unsupported players': 1, 'building HARBOR not in the roman-engineering profile': 1, 'pile Schiesspulver not in the roman-engineering profile': 1, 'resource gems not in the roman-engineering profile': 1 })
    expect(world.map.elevation[0]).toBe(Math.round(90 * 127 / 225))
    // Object 120 is the reference's RES_STONE_06, seven cuts from exhaustion.
    expect(world.map.objectAmount[8]).toBe(7)
    expect(world.map.object[7]).toBe(rules.objects.findIndex(o => o.id === 'tree') + 1)
    const session = createSession({ rules, map: world.map, seed: 2, players: world.players, piles: world.piles })
    expect([...session.state.buildings.values()].map(b => b.type)).toEqual(['small-tower'])
    expect(session.state.ledger[1]!.created).toEqual({ plank: 8 })
    expect(session.skipped).toEqual({})
    const army = [...session.state.settlers.values()].filter(p => p.soldier).map(p => [p.profession, p.soldier!.rank, p.tool])
    expect(army).toEqual([['bowman', 2, 'bow'], ['swordsman', 3, 'sword']])
    // Profiles without soldiers report them instead of approximating them as civilians.
    const older = worldFromOriginal(PUBLISHED_RULES.find(r => !r.military)!, { area, players: [{ index: 1, civilization: 0, startX: 20, startY: 20, name: 'Rome' }], settlers: [{ player: 1, referenceName: 'SWORDSMAN_L1', x: 20, y: 22 }], buildings: [{ player: 1, referenceName: 'TOWER', x: 20, y: 20, soldiers: { spear1: 2 } }], stacks: [] })
    expect(older.diagnostics).toMatchObject({ 'settler SWORDSMAN_L1 not represented': 1, 'garrisoned pikeman not in the roman-engineering profile': 2 })
  })

  test('every building, settler and good the profile has is placed from its original record', () => {
    const size = 96, flat = (fill = 0) => new Uint8Array(size * size).fill(fill)
    const area = { size, elevation: flat(), landscape: flat(16), objects: flat(), resourceType: flat(), resourceAmount: flat() }
    // Open ground around the castle, far enough apart for the largest footprints.
    const spots = [[34, 28], [48, 26], [62, 28], [28, 44], [68, 44], [30, 60], [66, 60], [40, 70], [56, 70]]
    const input = (buildings: string[], settlers: string[], stacks: string[]) => ({
      area, players: [{ index: 0, civilization: 0, startX: 48, startY: 48, name: 'Rome' }],
      buildings: [{ player: 0, referenceName: 'CASTLE', x: 48, y: 48 }, ...buildings.map((referenceName, i) => ({ player: 0, referenceName, x: spots[i]![0]!, y: spots[i]![1]! }))],
      settlers: settlers.map((referenceName, i) => ({ player: 0, referenceName, x: 44 + i, y: 56 })),
      stacks: stacks.map((referenceName, i) => ({ x: 44 + i, y: 58, referenceName, amount: 3 })),
    })
    const world = worldFromOriginal(rules, input(
      ['TOWER_BIG', 'LOOKOUT_TOWER', 'BARRACK', 'LIVINGHOUSE_BIG', 'WINEGROWER', 'CHARCOAL_BURNER', 'HOSPITAL', 'TEMPLE', 'BIG_TEMPLE'],
      ['WINEGROWER', 'CHARCOAL_BURNER', 'HEALER', 'THIEF', 'MAGE'], ['WINE']))
    expect(world.diagnostics).toEqual({})
    const scenario = world.players[0]!.scenario!
    expect(scenario.buildings.map(b => b.type)).toEqual(['castle', 'large-tower', 'lookout-tower', 'barracks', 'large-residence', 'winery', 'charcoal-maker', 'healers-hut', 'small-temple', 'large-temple'])
    expect(scenario.settlers.map(s => s.profession)).toEqual(['winegrower', 'charcoal-burner', 'healer', 'thief', 'priest'])
    expect(world.piles).toEqual([{ good: 'wine', x: 44, y: 58, amount: 3 }])
    // Every mapped id exists in the profile it was placed under, so nothing is invented.
    for (const b of scenario.buildings) expect(rules.buildings.some(r => r.id === b.type)).toBe(true)
    for (const s of scenario.settlers) expect(rules.professions.some(r => r.id === s.profession)).toBe(true)
    const session = createSession({ rules, map: world.map, seed: 3, players: world.players, piles: world.piles })
    expect(session.skipped).toEqual({})
    expect([...session.state.buildings.values()].map(b => b.type).sort()).toEqual(scenario.buildings.map(b => b.type).sort())
    expect(session.state.ledger[1]!.created.wine).toBe(3)
    run(session, 300)
    expect(conserved(session, 1)).toBe(true)
    expect(audit(session.context)).toEqual([])
    const copy = restore(JSON.parse(JSON.stringify(save(session))), rules)
    copy.advance(40); session.advance(40)
    expect(checksum(copy.state)).toBe(checksum(session.state))
  })

  test('each race profile places its own buildings, settlers and goods, and reports the others', () => {
    const size = 64, flat = (fill = 0) => new Uint8Array(size * size).fill(fill)
    const area = { size, elevation: flat(), landscape: flat(16), objects: flat(), resourceType: flat(), resourceAmount: flat() }
    const records = {
      buildings: ['Destille', 'Reisfarm', 'SULFURMINE', 'SULFURMINE_AMAZON', 'GEMSMINE', 'Brauerei', 'BEEKEEPING', 'Metwinzerei', 'Labortorium', 'Sphinx', 'Pyramide', 'kleine_Pagode', 'grosse_Pagode', 'kleiner_Tempel', 'grosser_Tempel'],
      settlers: ['DISTILLER', 'BREWER', 'Reisbauer', 'BEEKEEPER', 'Metwinzer', 'Alchemist'],
      stacks: ['SULFUR', 'GEMS', 'HONEY', 'RICE', 'KEG', 'Met', 'Reisschnaps'],
    }
    const built = (id: string) => {
      const profile = PUBLISHED_RULES.find(r => r.id === id)!
      const world = worldFromOriginal(profile, { area, players: [{ index: 0, civilization: 0, startX: 32, startY: 32, name: 'Player' }],
        buildings: records.buildings.map((referenceName, i) => ({ player: 0, referenceName, x: 8 + i * 3, y: 8 })),
        settlers: records.settlers.map((referenceName, i) => ({ player: 0, referenceName, x: 8 + i, y: 20 })),
        stacks: records.stacks.map((referenceName, i) => ({ x: 8 + i, y: 22, referenceName, amount: 1 })) })
      return { buildings: [...new Set(world.players[0]!.scenario!.buildings.map(b => b.type))].sort(), settlers: world.players[0]!.scenario!.settlers.map(s => s.profession).sort(), goods: world.piles.map(p => p.good).sort(), diagnostics: world.diagnostics }
    }
    expect(built('egyptian-engineering')).toMatchObject({ buildings: ['brewery', 'gem-mine', 'large-temple', 'small-temple'], settlers: ['brewer'], goods: ['gems', 'keg'] })
    expect(built('asian-engineering')).toMatchObject({ buildings: ['distillery', 'large-temple', 'rice-farm', 'small-temple', 'sulfur-mine'], settlers: ['distiller', 'rice-farmer'], goods: ['liquor', 'rice', 'sulfur'] })
    expect(built('amazon-engineering')).toMatchObject({ buildings: ['alchemist', 'beekeeper', 'gem-mine', 'large-temple', 'mead-brewery', 'small-temple', 'sulfur-mine'], settlers: ['alchemist', 'beekeeper', 'mead-brewer'], goods: ['gems', 'honey', 'mead', 'sulfur'] })
    // The Roman profile has none of the other races' records and says so for each one.
    const roman = worldFromOriginal(rules, { area, players: [{ index: 0, civilization: 0, startX: 32, startY: 32, name: 'Rome' }], buildings: [{ player: 0, referenceName: 'Brauerei', x: 8, y: 8 }], settlers: [{ player: 0, referenceName: 'BREWER', x: 8, y: 20 }], stacks: [{ x: 8, y: 22, referenceName: 'KEG', amount: 1 }] })
    expect(roman.diagnostics).toMatchObject({ 'building Brauerei not in the roman-engineering profile': 1, 'settler BREWER not in the roman-engineering profile': 1, 'pile KEG not in the roman-engineering profile': 1 })
  })

  test('the land an original map gives a player is his from the start, and his goods on it are kept', () => {
    const size = 64, flat = (fill = 0) => new Uint8Array(size * size).fill(fill)
    const area = { size, elevation: flat(), landscape: flat(16), objects: flat(), owner: flat(255), resourceType: flat(), resourceAmount: flat() }
    // Rome (map player 1) holds a wide strip, far beyond his tower's reach; an unsupported player (0) holds a far corner.
    for (let y = 20; y < 44; y++) for (let x = 2; x < 62; x++) area.owner[y * size + x] = 1
    for (let y = 0; y < 6; y++) for (let x = 58; x < 64; x++) area.owner[y * size + x] = 0
    const input = { area, players: [{ index: 0, civilization: 3, startX: 60, startY: 3, name: 'Amazons' }, { index: 1, civilization: 0, startX: 12, startY: 32, name: 'Rome' }],
      settlers: [], buildings: [{ player: 1, referenceName: 'TOWER', x: 12, y: 32 }], stacks: [{ x: 58, y: 30, referenceName: 'PLANK', amount: 5 }, { x: 60, y: 3, referenceName: 'STONE', amount: 4 }, { x: 62, y: 62, referenceName: 'STONE', amount: 2 }] }
    const world = worldFromOriginal(rules, input)
    const owned = (map: { owner: ArrayLike<number> }): number => Array.from(map.owner).filter(o => o === 1).length
    expect(owned(world.map)).toBe(24 * 60)
    // Land of a player the engine does not play stays neutral: nobody is invented to hold it.
    expect(world.map.owner[3 * size + 60]).toBe(0)
    const session = createSession({ rules, map: world.map, seed: 2, players: world.players, piles: world.piles })
    // Only the unsupported seat's goods are skipped. The unclaimed stone is still physically present.
    expect(session.skipped).toEqual({ 'pile on unowned land': 1 })
    expect(session.state.ledger[0]!.created).toEqual({ stone: 2 })
    expect(session.state.ledger[1]!.created).toEqual({ plank: 5 })
    expect(session.state.map.owner[30 * size + 58]).toBe(1)
    expect(owned(session.state.map)).toBeGreaterThanOrEqual(24 * 60)
    run(session, 200)
    expect(audit(session.context)).toEqual([])
    const copy = restore(JSON.parse(JSON.stringify(save(session))), rules)
    copy.advance(20); session.advance(20)
    expect(checksum(copy.state)).toBe(checksum(session.state))
    // Without the layer the builder behaves as before: land comes from buildings alone.
    const { owner: _owner, ...bare } = area
    expect(owned(worldFromOriginal(rules, { ...input, area: bare }).map)).toBe(0)
  })

  test.skipIf(!archive)('the demo maps store each small tower a round territory, and every pile on a played player\'s land is kept', async () => {
    const { maps } = await loadDemoMaps()
    for (const demo of maps.slice(1)) {
      const decoded = decodeOriginalMap(demo.bytes), n = decoded.area.size
      // Stored ownership is the union of discs around the towers, measured on the hex lattice: a tile is held when
      // dx*dx - dx*dy + dy*dy (its squared distance) is at most 966, a radius just over 31 tiles, and never beyond 967.
      // Tiles at exactly 967 go either way, which reads as rounding in the original. No other building holds land.
      const towers = decoded.buildings.filter(b => b.referenceName === 'TOWER')
      let held = 0, rim = 0
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const nearest = towers.map(t => ({ player: t.player, q: (x - t.x) ** 2 - (x - t.x) * (y - t.y) + (y - t.y) ** 2 })).sort((a, b) => a.q - b.q)[0]!
        const stored = decoded.area.owner[y * n + x]!
        if (nearest.q <= 966) { held++; if (stored !== nearest.player) throw new Error(`${demo.path}: tile ${x},${y} inside a tower's reach is held by ${stored}`) }
        else if (nearest.q === 967) { rim++; if (stored !== 255 && stored !== nearest.player) throw new Error(`${demo.path}: rim tile ${x},${y} is held by ${stored}`) }
        else if (stored !== 255) throw new Error(`${demo.path}: tile ${x},${y} beyond every tower is held by ${stored}`)
      }
      expect(held).toBeGreaterThan(3000)
      expect(rim).toBeGreaterThan(0)
      const world = worldFromOriginal(rules, decoded)
      const session = createSession({ rules, map: world.map, seed: 1, players: world.players, piles: world.piles })
      const roman = decoded.players.find(p => p.civilization === 0)!.index
      const stored = Array.from(decoded.area.owner).filter(o => o === roman).length
      expect(Array.from(session.state.map.owner).filter(o => o === 1).length).toBe(stored)
      // Keep the neutral island supplies, but never grant the omitted player's stock.
      const offLand = decoded.stacks.filter(s => ![roman, 255].includes(decoded.area.owner[s.y * n + s.x]!) && world.piles.some(p => p.x === s.x && p.y === s.y)).length
      expect(session.skipped['pile on unowned land'] ?? 0).toBe(offLand)
    }
  }, 120_000)

  test('scenery is reported by the name the reference gives it, and by whether the map says it blocks', () => {
    const size = 16, flat = (fill = 0) => new Uint8Array(size * size).fill(fill)
    const area = { size, elevation: flat(), landscape: flat(16), objects: flat(), accessibility: flat(), resourceType: flat(), resourceAmount: flat() }
    // A cactus the map marks blocked, two walked-over flowers, a big stone of each kind, and an id nobody names.
    area.objects.set([45, 50, 51, 1, 2, 90]); area.accessibility.set([1, 0, 0, 1, 0, 0])
    const world = worldFromOriginal(rules, { area, players: [], settlers: [], buildings: [], stacks: [] })
    expect(world.diagnostics).toEqual({ 'blocking scenery CACTUS drawn only': 1, 'scenery FLOWER drawn only': 2, 'blocking scenery BIG_STONE not represented': 1, 'scenery BIG_STONE not represented': 1, 'object 90 unclassified': 1 })
    expect(world.map.object.some(Boolean)).toBe(false)
  })

  test('original stone objects keep the remaining stone the reference reads from them', () => {
    // EOriginalMapObjectType: RES_STONE_01 (115) holds 12 stone, each next id one less, RES_STONE_13 (127) none.
    const size = 32, area = { size, elevation: new Uint8Array(size * size), landscape: new Uint8Array(size * size).fill(16), objects: new Uint8Array(size * size), resourceType: new Uint8Array(size * size), resourceAmount: new Uint8Array(size * size) }
    for (let id = 115; id <= 127; id++) area.objects[(id - 110) * size + 4] = id
    const world = worldFromOriginal(rules, { area, players: [], settlers: [], buildings: [], stacks: [] })
    const stone = rules.objects.findIndex(o => o.id === 'stone') + 1, full = rules.objects[stone - 1]!.amount
    expect(full).toBe(12)
    for (let id = 115; id <= 126; id++) {
      const tile = (id - 110) * size + 4
      expect([id, world.map.object[tile], world.map.objectAmount[tile]]).toEqual([id, stone, 127 - id])
    }
    expect(world.map.objectAmount[5 * size + 4]).toBe(full)
    // The last id is a spent block: nothing is left to cut, so no quarry can depend on it.
    const spent = 17 * size + 4
    expect([world.map.object[spent], world.map.objectAmount[spent]]).toEqual([0, 0])
    expect(world.diagnostics).toEqual({ 'spent stone not represented': 1 })
    expect(Math.max(...world.map.objectAmount)).toBeLessThanOrEqual(full)
  })
})
