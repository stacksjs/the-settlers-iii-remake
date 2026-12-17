import type { RulesProfile, Session } from '../../resources/game/engine'
import { describe, expect, test } from 'bun:test'
import { audit, createSession, DEFAULT_START, describeMap, ROMAN_ENGINEERING as rules } from '../../resources/game/engine'
import { stepAI } from '../../resources/game/engine/ai'
import { createFullAI } from '../../resources/game/engine/ai-advanced'
import { sinkShip } from '../../resources/game/engine/naval'
import { conserved } from '../fixtures/engine'

const W = 96, FAR = 43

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
const mine = (s: Session) => [...s.state.settlers.values()].filter(p => p.owner === 1)
const ships = (s: Session, kind: string) => (s.state.ships ?? []).filter(ship => ship.owner === 1 && ship.kind === kind)
const landed = (s: Session, good: string): number => [...s.state.stacks.values()].filter(st => st.owner === 1 && st.good === good && far({ x: st.tile % W })).reduce((n, st) => n + st.amount, 0)

describe('a computer player settles land across the water (S3-073)', () => {
  /**
   * West is a computer player at peace with East, with the shovels for three pioneers and the iron for its ships
   * in stock. Everything else it does itself, by the orders a player gives.
   */
  function world(start = { x: 14, y: 44 }): Session {
    const s = createSession({ rules, seed: 5, map: strait(rules), players: [
      { name: 'West', civilization: 'roman', controller: 'computer', start, goods: { ...DEFAULT_START.goods, shovel: 6, iron: 16 } },
      { name: 'East', civilization: 'roman', controller: 'human', start: { x: 84, y: 70 } },
    ] })
    s.state.diplomacy = { ...s.state.diplomacy, '1:2': 'peace' }
    return s
  }
  function play(s: Session, done: () => boolean, limit: number, each?: () => void): void {
    const ai = createFullAI(1, { difficulty: 'normal' }), sequence = { next: 1 }
    for (let i = 0; i < limit; i++) {
      stepAI(s, ai, sequence); s.advance(1)
      if (i % 40 === 0) { each?.(); if (done()) return }
    }
  }

  test('it ferries pioneers over, has planks and tools landed, and its colonists build from them', () => {
    const s = world()
    const seen = { crossed: 0, ground: 0, landedPlanks: 0, refused: new Set<string>() }
    const colonyBuilding = () => [...s.state.buildings.values()].find(b => b.owner === 1 && far(b))
    let last = 0
    play(s, () => colonyBuilding()?.phase === 'active', 40_000, () => {
      for (const r of s.state.results.slice(last)) if (r.player === 1 && !r.ok && ['build-ship', 'embark-ship', 'move-ship', 'disembark-ship', 'sea-route', 'dismiss'].includes(r.type)) seen.refused.add(`${r.type}: ${r.reason}`)
      last = s.state.results.length
      seen.crossed = Math.max(seen.crossed, mine(s).filter(p => p.aboard === undefined && far(p)).length)
      seen.ground = Math.max(seen.ground, s.state.map.owner.reduce((n: number, owner: number, t: number) => n + Number(owner === 1 && t % W >= FAR), 0))
      seen.landedPlanks = Math.max(seen.landedPlanks, landed(s, 'plank'))
    })
    // Its own yard built both ships, from stock.
    expect([ships(s, 'ferry').length, ships(s, 'cargo').length]).toEqual([1, 1])
    // Three crossed, as pioneers, and nobody else: there is no other way over.
    expect(seen.crossed).toBe(3)
    expect(mine(s).filter(p => p.aboard === undefined && far(p)).map(p => p.profession).sort()).toEqual(['builder', 'carrier', 'carrier'])
    expect(seen.ground).toBeGreaterThanOrEqual(30)
    expect(seen.landedPlanks).toBeGreaterThanOrEqual(4)
    // A building of its own stands finished on the far side: a woodcutter where trees are in reach, else a storage area.
    expect(['woodcutter', 'storage']).toContain(colonyBuilding()?.type ?? 'none')
    expect(colonyBuilding()?.phase).toBe('active')
    expect([...seen.refused]).toEqual([])
    expect(conserved(s)).toBe(true)
    expect(audit(s.context)).toEqual([])
  }, 240_000)

  test('it builds a new ferry and a new cargo ship for the ones it loses, and still settles', () => {
    const s = world()
    const sunk: string[] = []
    play(s, () => landed(s, 'plank') > 0, 60_000, () => {
      // The first ferry is lost before it has carried anyone, the first cargo ship as soon as it is launched.
      for (const kind of ['ferry', 'cargo']) {
        const ship = ships(s, kind)[0]
        if (ship && !sunk.includes(kind)) { sinkShip(s.context, ship); sunk.push(kind) }
      }
    })
    expect(sunk).toEqual(['ferry', 'cargo'])
    expect([ships(s, 'ferry').length, ships(s, 'cargo').length]).toEqual([1, 1])
    expect(landed(s, 'plank')).toBeGreaterThan(0)
    expect(mine(s).filter(p => p.aboard === undefined && far(p)).length).toBe(3)
    expect(audit(s.context)).toEqual([])
  }, 240_000)

  test('it orders no building on ground of its own that it cannot walk to', () => {
    // A castle this close to the water claims the far shore from the first tick.
    const s = world({ x: 24, y: 44 })
    expect(s.state.map.owner.some((owner: number, t: number) => owner === 1 && t % W >= FAR)).toBe(true)
    s.state.ships = []
    play(s, () => false, 4000)
    expect([...s.state.buildings.values()].filter(b => b.owner === 1).length).toBeGreaterThan(3)
    expect([...s.state.buildings.values()].filter(b => b.owner === 1 && far(b)).map(b => b.type)).toEqual([])
    // Nor does it make a geologist or a pioneer of a settler who began on the far side.
    expect(mine(s).filter(p => far(p) && p.profession !== 'carrier').map(p => p.profession)).toEqual([])
  }, 120_000)
})
