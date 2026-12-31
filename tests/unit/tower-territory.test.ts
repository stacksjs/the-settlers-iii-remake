import type { RulesProfile } from '@stacksjs/ts-game-engine/simulation'
import { existsSync } from 'node:fs'
import { expect, test } from 'bun:test'
import { audit, createSession, describeMap, PUBLISHED_RULES, restore, ROMAN_ENGINEERING, save, validateRules, worldFromOriginal } from '@stacksjs/ts-game-engine/simulation'
import { decodeOriginalMap } from '../../scripts/lib/s3-map'
import { DEMO_ARCHIVE, loadDemoMaps } from '../../scripts/maps'

// S3-038: the land a small guard tower holds. The Amazons demo maps store it as a
// disc on the hex lattice, dx*dx - dx*dy + dy*dy <= 966 from the tower.
const size = 128, at = { x: 64, y: 64 }
const reach = (x: number, y: number): number => (x - at.x) ** 2 - (x - at.x) * (y - at.y) + (y - at.y) ** 2

function tower(rules: RulesProfile) {
  return createSession({ rules, seed: 3, map: describeMap(rules, { width: size, height: size, seed: 3, base: 'grass', features: [] }),
    players: [{ name: 'Rome', civilization: 'roman', start: at, scenario: { buildings: [{ type: 'small-tower', ...at }], settlers: [] } }] })
}

test('a small tower holds the round land the original maps store for it', () => {
  const session = tower(ROMAN_ENGINEERING), owner = session.state.map.owner
  expect(session.skipped).toEqual({})
  let held = 0
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const inside = reach(x, y) <= 966
    if (inside) held++
    if ((owner[y * size + x] === 1) !== inside) throw new Error(`Tile ${x},${y} at squared distance ${reach(x, y)} is ${owner[y * size + x] ? 'held' : 'not held'}`)
  }
  expect(held).toBe(3493)
  expect(audit(session.context)).toEqual([])
  const copy = restore(JSON.parse(JSON.stringify(save(session))), ROMAN_ENGINEERING)
  copy.advance(30); session.advance(30)
  expect(copy.checksum()).toBe(session.checksum())
})

test('the published 0.19 profile keeps its smaller six-sided tower land', () => {
  const published = PUBLISHED_RULES.find(rules => rules.id === 'roman-engineering' && rules.version === '0.19.0')!
  expect(published.buildings.find(b => b.id === 'small-tower')).toMatchObject({ territory: 16 })
  expect(published.buildings.find(b => b.id === 'small-tower')!.territoryReach).toBeUndefined()
  const owner = tower(published).state.map.owner
  expect(Array.from(owner).filter(o => o === 1).length).toBe(817)
})

test('the other races hold the same tower land, and a reach must be a whole positive number with evidence', () => {
  for (const id of ['egyptian-engineering', 'asian-engineering', 'amazon-engineering']) {
    const current = PUBLISHED_RULES.filter(rules => rules.id === id).at(-1)!
    // Every version from 0.2.0 on carries the reach; 0.1.0 keeps the six-sided area.
    expect([id, current.buildings.find(b => b.id === 'small-tower')!.territoryReach]).toEqual([id, 966])
    expect(PUBLISHED_RULES.find(rules => rules.id === id && rules.version === '0.1.0')!.buildings.find(b => b.id === 'small-tower')!.territoryReach).toBeUndefined()
  }
  expect(ROMAN_ENGINEERING.evidence['buildings.small-tower.territory']).toMatchObject({ class: 'E' })
  const broken = structuredClone(ROMAN_ENGINEERING) as RulesProfile
  broken.buildings.find(b => b.id === 'small-tower')!.territoryReach = 0.5
  expect(() => validateRules(broken)).toThrow()
})

test.skipIf(!existsSync(DEMO_ARCHIVE))('built alone, the tutorial tower claims the land its map stores, less the rounding rim', async () => {
  const { maps } = await loadDemoMaps()
  const decoded = decodeOriginalMap(maps.find(map => map.path === 'Map/TUTORIAL/T1.MAP')!.bytes), n = decoded.area.size
  // Without the stored owner layer the land comes from the tower alone.
  const { owner: stored, ...area } = decoded.area
  const world = worldFromOriginal(ROMAN_ENGINEERING, { ...decoded, area })
  const session = createSession({ rules: ROMAN_ENGINEERING, map: world.map, seed: 1, players: world.players.slice(0, 1), piles: world.piles })
  const roman = decoded.players.find(p => p.civilization === 0)!.index, mine = decoded.buildings.find(b => b.player === roman)!
  let differing = 0, rim = 0
  for (let t = 0; t < n * n; t++) {
    const held = session.state.map.owner[t] === 1, original = stored[t] === roman
    if (held === original) continue
    const dx = t % n - mine.x, dy = Math.floor(t / n) - mine.y
    if (dx * dx - dx * dy + dy * dy === 967 && original) rim++
    else differing++
  }
  expect([differing, rim]).toEqual([0, 7])
})
