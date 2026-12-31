import { expect, test } from 'bun:test'
import { snapshot } from '../../resources/game/controller'
import { createSession, describeMap, ROMAN_ENGINEERING as rules } from '@stacksjs/ts-game-engine/simulation'
import { ashore, embarkCandidates, ferryRallyOrder } from '@stacksjs/ts-game-engine/command/ferry'
import { createTroops, marchingParty, troopRoster } from '@stacksjs/ts-game-engine/command/troops'
import { order, until } from '../fixtures/engine'

function coast() {
  const map = describeMap(rules, { width: 96, height: 96, base: 'grass', seed: 13, features: [] })
  const water = rules.terrain.findIndex(t => t.id === 'water')
  for (let y = 0; y < 96; y++) map.terrain.fill(water, y * 96 + 34, y * 96 + 43)
  const s = createSession({ rules, seed: 5, map, players: [
    { name: 'West', civilization: 'roman', controller: 'human', start: { x: 14, y: 44 }, settlers: { swordsman: 5 }, goods: {} },
  ] })
  const ship = { id: s.state.nextId++, x: 34, y: 46, dir: 3 as const, next: -1, path: [], step: 0, stepTicks: 0, owner: 1, kind: 'ferry' as const, health: 200, order: -1, passengers: [] as number[], cargo: [] }
  ;(s.state.ships ??= []).push(ship)
  return { s, ship }
}

// Exercise the same ordinary movement and boarding orders as the HUD, without browser input.
test('Rally brings four castle guards to the ferry and the last soldier stays at home', () => {
  const { s, ship } = coast()
  const garrison = () => s.view(1).buildings[0]!.garrison
  until(s, () => garrison() === 5, 1000)
  const march = ferryRallyOrder(s, 1, ship.id)
  if ('error' in march) throw new Error(march.error)
  expect(march.soldiers).toHaveLength(4)
  order(s, 'move-soldiers', march)
  until(s, () => embarkCandidates(s, 1, ship).length === 4, 1000)
  order(s, 'embark-ship', { ship: ship.id, settlers: embarkCandidates(s, 1, ship) })
  expect(ship.passengers).toHaveLength(4)
  expect(garrison()).toBe(1)
  expect(ferryRallyOrder(s, 1, ship.id)).toHaveProperty('error')
  s.dispose()
})

test('marked troops alone march and board, and passengers cannot march again', () => {
  const { s, ship } = coast()
  const guards = s.view(1).settlers.map(p => p.id)
  const marked = guards.slice(0, 2)
  const march = ferryRallyOrder(s, 1, ship.id, marked)
  if ('error' in march) throw new Error(march.error)
  expect(march.soldiers.sort()).toEqual(marked.sort())
  order(s, 'move-soldiers', march)
  until(s, () => embarkCandidates(s, 1, ship, marked).length === 2, 1000)
  const one = marked.slice(0, 1)
  expect(snapshot(s, null, '', 1, null, false, true, one).ships[0]?.boarding).toBe(1)
  expect(embarkCandidates(s, 1, ship, one)).toEqual(one)
  order(s, 'embark-ship', { ship: ship.id, settlers: one })
  expect(ferryRallyOrder(s, 1, ship.id, one)).toHaveProperty('error')
  expect(embarkCandidates(s, 1, ship, marked)).toEqual(marked.slice(1))
  expect(ashore(s, marked)).toEqual(marked.slice(1))
  const troops = createTroops(() => s, 1)
  troops.band(one)
  troops.key(4, { alt: true })
  order(s, 'move-ship', { ship: ship.id, x: 35, y: 68 })
  until(s, () => ship.y > 55, 1000)
  expect(marchingParty(s, 1, marked)).toEqual(marked.slice(1))
  expect(troopRoster(s, 1, one).find(p => p.id === one[0])).toMatchObject({ duty: 'aboard', marked: true, field: false, x: ship.x, y: ship.y })
  troops.key(4)
  expect(troops.key(4)).toEqual({ x: ship.x, y: ship.y })
  s.dispose()
})

test('Rally needs a known route to the shore and a stationary ferry', () => {
  const { s, ship } = coast()
  const player = s.state.players[0]!
  const map = s.state.map
  for (let y = 0; y < map.height; y++) player.explored[y * map.width + 26] = 0
  expect(ferryRallyOrder(s, 1, ship.id)).toHaveProperty('error')
  for (let y = 0; y < map.height; y++) player.explored[y * map.width + 26] = 1
  expect(ferryRallyOrder(s, 1, ship.id)).toHaveProperty('soldiers')
  order(s, 'move-ship', { ship: ship.id, x: 35, y: 68 })
  expect(ferryRallyOrder(s, 1, ship.id)).toHaveProperty('error')
  s.dispose()
})
