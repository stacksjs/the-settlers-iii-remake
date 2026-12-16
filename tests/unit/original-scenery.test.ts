import { expect, test } from 'bun:test'
import { audit, checksum, createSession, originalScenery, restore, ROMAN_ENGINEERING as rules, save, worldFromOriginal } from '../../resources/game/engine'
import { scene } from '../../resources/game/scene'

// Issue #105. Scenery an original map places is drawn from the original's own
// sprites and never read by the simulation.
const size = 64, flat = (fill = 0) => new Uint8Array(size * size).fill(fill)

function input() {
  const area = { size, elevation: flat(), landscape: flat(16), objects: flat(), resourceType: flat(), resourceAmount: flat() }
  const put = (x: number, y: number, id: number): void => { area.objects[y * size + x] = id }
  put(20, 20, 29); put(21, 20, 34); put(22, 20, 35); put(23, 20, 49); put(24, 20, 67)
  put(25, 20, 5); put(26, 20, 111); put(27, 20, 90)
  // A plant where the tower will stand.
  put(32, 32, 36)
  return { area, players: [{ index: 0, civilization: 0, startX: 32, startY: 32, name: 'Rome' }], settlers: [], buildings: [{ player: 0, referenceName: 'TOWER', x: 32, y: 32 }], stacks: [] }
}

test('each wreck, grave and plant id has one frame of the original scenery sprites', () => {
  // Landscape file sequence 28 holds five wrecks and a grave, sequence 27 the 33 plants from small plants to reed beds,
  // in the order of the object ids.
  expect(originalScenery(29)).toEqual({ sprite: 'scenery-wreck', frame: 0 })
  expect(originalScenery(34)).toEqual({ sprite: 'scenery-wreck', frame: 5 })
  expect(originalScenery(35)).toEqual({ sprite: 'scenery-plant', frame: 0 })
  expect(originalScenery(67)).toEqual({ sprite: 'scenery-plant', frame: 32 })
  // Stones, trees, reefs and unnamed ids have no scenery sprite established.
  for (const id of [0, 1, 28, 68, 84, 90, 111, 115, 127, 200]) expect([id, originalScenery(id)]).toEqual([id, null])
})

test('a world from an original map keeps its scenery, draws it, and never simulates it', () => {
  const world = worldFromOriginal(rules, input()), scenery = world.map.scenery!
  expect([20, 21, 22, 23, 24, 25, 26, 27].map(x => scenery[20 * size + x])).toEqual([29, 34, 35, 49, 67, 0, 0, 0])
  // Scenery is not an engine object: it does not block walking, building or planting.
  expect(world.map.object[20 * size + 22]).toBe(0)
  expect(world.diagnostics['scenery WRECK drawn only']).toBe(1)
  expect(world.diagnostics['scenery PLANT_SMALL drawn only']).toBe(2)
  expect(world.diagnostics['scenery BIG_STONE not represented']).toBe(1)

  const session = createSession({ rules, map: world.map, seed: 4, players: world.players, piles: world.piles })
  expect(session.skipped).toEqual({})
  const drawn = scene(session, { player: 1 }).filter(item => item.kind === 'scenery')
  expect(drawn.map(item => [item.tile % size, Math.floor(item.tile / size), item.sprite, item.frame])).toEqual([
    [20, 20, 'scenery-wreck', 0], [21, 20, 'scenery-wreck', 5], [22, 20, 'scenery-plant', 0], [23, 20, 'scenery-plant', 14], [24, 20, 'scenery-plant', 32],
  ])
  // The plant under the tower is hidden by the building, and the tower stands.
  expect([...session.state.buildings.values()].map(b => b.type)).toEqual(['small-tower'])

  // The same world without scenery runs identically: the layer has no part in the simulation or its checksum.
  const { scenery: _scenery, ...bare } = world.map
  const plain = createSession({ rules, map: bare, seed: 4, players: world.players, piles: world.piles })
  session.advance(200); plain.advance(200)
  expect(checksum(session.state)).toBe(checksum(plain.state))
  expect(audit(session.context)).toEqual([])

  // A save keeps the layer; a save without one still loads.
  const copy = restore(JSON.parse(JSON.stringify(save(session))), rules)
  expect(Array.from(copy.state.map.scenery!)).toEqual(Array.from(scenery))
  expect(checksum(copy.state)).toBe(checksum(session.state))
  expect(restore(JSON.parse(JSON.stringify(save(plain))), rules).state.map.scenery).toBeUndefined()
  const damaged = JSON.parse(JSON.stringify(save(session)))
  damaged.state.map.layers.scenery = damaged.state.map.layers.scenery.slice(4)
  expect(() => restore(damaged, rules)).toThrow()
})
