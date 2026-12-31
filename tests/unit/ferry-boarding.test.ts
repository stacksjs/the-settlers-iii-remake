import { expect, test } from 'bun:test'
import { BOARDING_REACH, embarkCandidates, snapshot } from '../../resources/game/controller'
import { createSession, describeMap, ROMAN_ENGINEERING as rules } from '@stacksjs/ts-game-engine/simulation'
import { order } from '../fixtures/engine'

/** Grass with a sea across x = 34..42, a ferry at its west edge and soldiers placed by the caller. */
function strait(soldiers: { x: number, y: number }[], extra: { profession: string, x: number, y: number }[] = []) {
  const map = describeMap(rules, { width: 96, height: 96, base: 'grass', seed: 13, features: [] })
  const water = rules.terrain.findIndex(t => t.id === 'water')
  for (let y = 0; y < 96; y++) for (let x = 34; x <= 42; x++) map.terrain[y * 96 + x] = water
  const s = createSession({ rules, seed: 5, map, players: [
    { name: 'West', civilization: 'roman', controller: 'human', start: { x: 14, y: 44 }, settlers: {}, goods: {}, scenario: { buildings: [{ type: 'castle', x: 14, y: 44 }], settlers: [...soldiers.map(p => ({ profession: 'swordsman', ...p })), ...extra] } },
    { name: 'East', civilization: 'roman', controller: 'human', start: { x: 84, y: 20 }, settlers: {}, goods: {}, scenario: { buildings: [{ type: 'castle', x: 84, y: 20 }], settlers: [] } },
  ] })
  expect(s.skipped).toEqual({})
  const ship = { id: s.state.nextId++, x: 34, y: 46, dir: 3 as const, next: -1, path: [], step: 0, stepTicks: 0, owner: 1, kind: 'ferry' as const, health: 200, order: -1, passengers: [] as number[], cargo: [] }
  ;(s.state.ships ??= []).push(ship)
  return { s, ship }
}

test('a carrier at sea stays in the population but cannot change jobs', () => {
  const { s, ship } = strait([], [{ profession: 'carrier', x: 32, y: 46 }, { profession: 'carrier', x: 31, y: 45 }])
  const ids = [...s.state.settlers.values()].filter(p => p.owner === 1).map(p => p.id)
  order(s, 'embark-ship', { ship: ship.id, settlers: ids })
  expect(snapshot(s, null, '', 0).workforce).toMatchObject({ remaining: 2, idle: 0, aboard: 2, available: 0, releaseRatio: null })
  s.dispose()
})

test('Embark takes the settlers within boarding reach and leaves the rest ashore', () => {
  // Two beside the ferry, one exactly at the limit, one a tile beyond it and one far inland.
  const { s, ship } = strait([{ x: 32, y: 46 }, { x: 31, y: 45 }, { x: 34 - BOARDING_REACH, y: 46 }, { x: 33 - BOARDING_REACH, y: 46 }, { x: 18, y: 50 }])
  const all = [...s.state.settlers.values()].filter(p => p.owner === 1 && p.soldier).sort((a, b) => a.id - b.id)
  expect(all.length).toBe(5)
  const party = embarkCandidates(s, 1, ship)
  expect(party.length).toBe(3)
  expect(party).not.toContain(all[3]!.id)
  expect(party).not.toContain(all[4]!.id)
  // The engine takes exactly that party. The six nearest anywhere, as the button used to send, it refuses whole.
  expect(() => order(s, 'embark-ship', { ship: ship.id, settlers: all.map(p => p.id) })).toThrow('Settlers must stand near the docked ferry to embark.')
  expect(ship.passengers).toEqual([])
  order(s, 'embark-ship', { ship: ship.id, settlers: party })
  expect([...ship.passengers].sort((a, b) => a - b)).toEqual([...party].sort((a, b) => a - b))
  // Nobody is left in reach, and nobody aboard is offered again.
  expect(embarkCandidates(s, 1, ship)).toEqual([])
})

test('it offers no more than the ferry still holds, and never a rival, a carrier or a settler indoors', () => {
  const capacity = rules.buildings.find(b => b.shipyard)!.shipyard!.ferryCapacity
  const crowd = Array.from({ length: capacity + 3 }, (_, i) => ({ x: 30 + i % 4, y: 44 + Math.floor(i / 4) }))
  const { s, ship } = strait(crowd, [{ profession: 'carrier', x: 33, y: 49 }, { profession: 'pioneer', x: 33, y: 50 }])
  const first = embarkCandidates(s, 1, ship)
  expect(first.length).toBe(capacity)
  expect(first.every(id => s.state.settlers.get(id)!.owner === 1 && s.state.settlers.get(id)!.profession !== 'carrier')).toBe(true)
  order(s, 'embark-ship', { ship: ship.id, settlers: first })
  expect(ship.passengers.length).toBe(capacity)
  expect(embarkCandidates(s, 1, ship)).toEqual([])
  expect(embarkCandidates(s, 2, ship)).toEqual([])
})
