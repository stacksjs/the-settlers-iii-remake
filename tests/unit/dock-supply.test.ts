import type { RulesProfile, Session } from '../../resources/game/engine'
import type { Ship } from '../../resources/game/engine/state'
import { describe, expect, test } from 'bun:test'
import { audit, createSession, describeMap, PUBLISHED_RULES, ROMAN_ENGINEERING as rules } from '../../resources/game/engine'
import { building, conserved, order, site, until } from '../fixtures/engine'

const W = 96, FAR = 43
const before = PUBLISHED_RULES.find(profile => profile.id === 'roman-engineering' && profile.version === '0.24.0')!

/** Grass with a sea across x = 34..42 and a wood on the far side. */
function strait(profile: RulesProfile) {
  const map = describeMap(profile, { width: W, height: W, base: 'grass', seed: 13, features: [
    { kind: 'object', id: 'tree', x: 20, y: 36, radius: 4, density: 0.5 },
    { kind: 'object', id: 'stone', x: 16, y: 52, radius: 3, density: 0.6 },
    { kind: 'object', id: 'tree', x: 57, y: 6, radius: 5, density: 0.4 },
  ] })
  const water = profile.terrain.findIndex(t => t.id === 'water')
  for (let y = 0; y < W; y++) for (let x = 34; x <= 42; x++) map.terrain[y * W + x] = water
  return map
}
const far = (p: { x: number }): boolean => p.x >= FAR
const landed = (s: Session, good: string): number => [...s.state.stacks.values()].filter(st => st.owner === 1 && st.good === good && far({ x: st.tile % W })).reduce((n, st) => n + st.amount, 0)

describe('a landing dock is brought what its cargo ships have on order (S3-068)', () => {
  /** A dock on the west shore, a cargo ship beside it, and the planks at a castle too far away to load from. */
  function port(profile: RulesProfile) {
    const setup = (buildings: { type: string, x: number, y: number }[]) => ({
      rules: profile, seed: 5, map: strait(profile),
      players: [
        { name: 'West', civilization: 'roman', controller: 'human' as const, start: { x: 12, y: 44 }, settlers: {}, goods: {}, scenario: { buildings: [{ type: 'castle', x: 12, y: 44 }, ...buildings], settlers: [0, 1, 2, 3].map(i => ({ profession: 'carrier', x: 14 + i, y: 47 })) } },
        { name: 'East', civilization: 'roman', controller: 'human' as const, start: { x: 84, y: 70 }, settlers: {}, goods: {}, scenario: { buildings: [{ type: 'castle', x: 84, y: 70 }], settlers: [] } },
      ],
      piles: [{ good: 'plank', amount: 6, x: 13, y: 48 }],
    })
    const at = site(createSession(setup([])), 'harbor', { x: 31, y: 46 })
    const s = createSession(setup([{ type: 'harbor', ...at }]))
    expect(s.skipped).toEqual({})
    const ship: Ship = { id: s.state.nextId++, x: 35, y: at.y, dir: 3, next: -1, path: [], step: 0, stepTicks: 0, owner: 1, kind: 'cargo', health: 200, order: -1, passengers: [], cargo: [] }
    ;(s.state.ships ??= []).push(ship)
    const dock = building(s, 'harbor')!
    // Nothing a ship could load lies within its reach of the dock.
    const near = [...s.state.stacks.values()].filter(st => st.owner === 1 && st.good === 'plank' && Math.max(Math.abs(st.tile % W - dock.x), Math.abs(Math.floor(st.tile / W) - dock.y)) <= 14)
    expect(near).toEqual([])
    return { s, ship, dock }
  }
  const route = (s: Session, ship: { id: number }, dock: { id: number }) => order(s, 'sea-route', { ship: ship.id, fromHarbor: dock.id, x: 45, y: 46, orders: [{ good: 'plank', amount: 3 }] })

  test('carriers bring the ordered planks to the dock, the ship loads them, and nothing is left behind', () => {
    const { s, ship, dock } = port(rules)
    // The far shore is the player's own, so the ship has somewhere to unload.
    for (let y = 44; y <= 48; y++) for (let x = 43; x <= 46; x++) s.state.map.owner[y * W + x] = 1
    route(s, ship, dock)
    // The ship takes each load as it arrives and is done when all three are across.
    until(s, () => !ship.route && !ship.cargo.length, 8000, false)
    expect(landed(s, 'plank')).toBe(3)
    // Exactly what was ordered came to the dock: no plank waits there for a ship that will not ask.
    expect([...s.state.stacks.values()].filter(st => st.building === dock.id && st.amount > 0)).toEqual([])
    expect(conserved(s)).toBe(true)
    expect(audit(s.context)).toEqual([])
  }, 60_000)

  test('the rules before 0.25.0 leave the ship waiting, as they did', () => {
    const { s, ship, dock } = port(before)
    for (let y = 44; y <= 48; y++) for (let x = 43; x <= 46; x++) s.state.map.owner[y * W + x] = 1
    route(s, ship, dock)
    s.advance(8000)
    expect(ship.cargo).toEqual([])
    expect(ship.route?.leg).toBe('load')
  }, 60_000)
})
