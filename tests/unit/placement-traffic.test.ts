import { expect, test } from 'bun:test'
import { findBuildingSite, restore, ROMAN_ENGINEERING as rules, save } from '../../resources/game/engine'
import { duelSession } from '../../resources/game/duel'

// Issue #246. In an online match the server applies an order on a later turn than
// the one the player chose the site in. On this seed the site suggested for a
// stonecutter at tick 100 lay on a walking settler's way: legal when chosen, and
// refused five ticks later with "Settlers are crossing this site."
const SEED = 269246, WEST = 1

function match() {
  const s = duelSession(SEED, 1)
  let seq = 0
  for (const player of [1, 2]) {
    const castle = [...s.state.buildings.values()].find(b => b.owner === player && b.type === 'castle')!
    const at = findBuildingSite(s, player, 'woodcutter', castle)!
    expect(s.enqueue({ tick: s.state.tick, player, seq: player === 1 ? seq++ : 0, type: 'build', building: 'woodcutter', x: at.x, y: at.y })).toBeNull()
  }
  s.advance(100)
  return { s, castle: [...s.state.buildings.values()].find(b => b.owner === WEST && b.type === 'castle')! }
}

test('a suggested site is not on the way of settlers already walking', () => {
  const { s, castle } = match(), before = s.checksum()
  // The old suggestion is still legal now, and stops being legal while the order is on its way.
  expect(s.placement(WEST, 'stonecutter', 47, 57)).toBeNull()
  const later = restore(JSON.parse(JSON.stringify(save(s))), rules)
  later.advance(5)
  expect(later.placement(WEST, 'stonecutter', 47, 57)).toBe('Settlers are crossing this site.')

  const site = findBuildingSite(s, WEST, 'stonecutter', castle)!
  expect(site).not.toEqual({ x: 47, y: 57 })
  expect(s.placement(WEST, 'stonecutter', site.x, site.y)).toBeNull()
  // Looking for a site changes nothing in the world.
  expect(s.checksum()).toBe(before)
  // It stays legal across the turns an order can take to reach the server, and the server accepts it.
  for (const delay of [5, 10, 15]) {
    const copy = restore(JSON.parse(JSON.stringify(save(s))), rules)
    copy.advance(delay)
    expect([delay, copy.placement(WEST, 'stonecutter', site.x, site.y)]).toEqual([delay, null])
  }
  later.advance(5)
  expect(later.enqueue({ tick: later.state.tick, player: WEST, seq: 1, type: 'build', building: 'stonecutter', x: site.x, y: site.y })).toBeNull()
  later.advance(1)
  expect([...later.state.buildings.values()].filter(b => b.owner === WEST && b.type === 'stonecutter')).toHaveLength(1)
})

test('with every legal site on somebody\'s way, the nearest legal one is still suggested', () => {
  const { s, castle } = match()
  // Every settler is made to walk over every tile: no site is clear of traffic.
  const everywhere = Array.from({ length: s.state.map.width * s.state.map.height }, (_, tile) => tile)
  for (const settler of s.state.settlers.values()) if (!settler.inside) { settler.path = everywhere; break }
  expect(findBuildingSite(s, WEST, 'stonecutter', castle)).toEqual({ x: 47, y: 57 })
})
