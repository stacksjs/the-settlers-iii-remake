import type { RulesProfile, Session } from '@stacksjs/ts-game-engine/simulation'
import { describe, expect, test } from 'bun:test'
import { audit, createSession, DEFAULT_START, describeMap, ROMAN_ENGINEERING as rules } from '@stacksjs/ts-game-engine/simulation'
import { stepAI } from '@stacksjs/ts-game-engine/simulation/ai'
import { createFullAI } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { neighbours } from '@stacksjs/ts-game-engine/simulation/geometry'
import { sinkShip } from '@stacksjs/ts-game-engine/simulation/naval'
import { CAMPAIGN_BY_SLOT } from '../../resources/game/campaigns'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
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
    // One builds; the others carry, or still claim ground: a pioneer at work is not called off.
    const colonists = mine(s).filter(p => p.aboard === undefined && far(p)).map(p => p.profession).sort()
    expect([colonists.length, colonists[0], colonists.slice(1).every(profession => ['carrier', 'pioneer'].includes(profession))]).toEqual([3, 'builder', true])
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

  test('on a generated island map it settles the other island from its ordinary starting stock', () => {
    // The campaign's first island mission at peace: two shovels in stock, so the third pioneer waits on a toolsmith.
    const spec = CAMPAIGN_BY_SLOT.get('base-roman-03')!
    const s = createSkirmishSession({ seed: spec.seed, template: spec.template, size: spec.size, resources: spec.resources, victory: 'elimination', players: [
      { name: 'Player', civilization: spec.civilization, controller: 'human', team: 1 },
      { name: spec.opponents[0]!.name, civilization: spec.opponents[0]!.civilization, controller: 'computer', team: 2, difficulty: spec.opponents[0]!.difficulty },
    ] })
    s.state.diplomacy = { ...s.state.diplomacy, '1:2': 'peace' }
    expect(s.view(2).goods.shovel).toBe(2)
    const { map } = s.state, walkable = new Set(s.rules.terrain.flatMap((t, i) => t.walkable ? [i] : []))
    const home = new Set([...map.owner.keys()].filter(t => map.owner[t] === 2 && walkable.has(map.terrain[t]!))), open = [...home]
    while (open.length) for (const next of neighbours(map, open.pop()!)) if (!home.has(next) && walkable.has(map.terrain[next]!)) { home.add(next); open.push(next) }
    const away = (p: { x: number, y: number }): boolean => walkable.has(map.terrain[p.y * map.width + p.x]!) && !home.has(p.y * map.width + p.x)
    const colony = () => [...s.state.buildings.values()].filter(b => b.owner === 2 && away(b))
    const ai = createFullAI(2, { difficulty: spec.opponents[0]!.difficulty }), sequence = { next: 1 }
    let crossed = 0
    for (let i = 0; i < 40_000 && !colony().some(b => b.phase === 'active'); i++) {
      stepAI(s, ai, sequence); s.advance(1)
      if (i % 40 === 0) crossed = Math.max(crossed, [...s.state.settlers.values()].filter(p => p.owner === 2 && p.aboard === undefined && away(p)).length)
    }
    expect(colony().map(b => b.phase)).toEqual(['active'])
    expect(['woodcutter', 'storage']).toContain(colony()[0]!.type)
    expect(crossed).toBe(3)
    // The colony grows on: people of its own, then a forester, a woodcutter within its reach and a sawmill, each
    // built from goods landed for it. No trees stood on this ground when the colonists arrived.
    const wanted = ['small-residence', 'forester', 'woodcutter', 'sawmill'], stood = new Set<string>()
    for (let i = 0; i < 16_000 && wanted.some(type => !stood.has(type)); i++) {
      stepAI(s, ai, sequence); s.advance(1)
      if (i % 40 === 0) for (const b of colony()) if (b.phase === 'active') stood.add(b.type)
    }
    expect(wanted.filter(type => !stood.has(type))).toEqual([])
    // Nothing of player one's was touched: they are at peace.
    expect([...s.state.buildings.values()].filter(b => b.owner === 1 && b.type === 'castle').length).toBe(1)
    expect(audit(s.context)).toEqual([])
  }, 400_000)

  test('pioneers landed on ground already their own claim on into land nobody has seen', () => {
    // Leave six more tiles of sea so the mainland tower cannot claim the entire
    // 11 by 13 islet before the ferry arrives. East also lives on the mainland.
    const map = strait(rules), water = rules.terrain.findIndex(t => t.id === 'water')
    const islet = (p: { x: number, y: number }): boolean => p.x >= FAR + 6 && p.x <= FAR + 16 && p.y >= 38 && p.y <= 50
    for (let y = 0; y < W; y++) for (let x = FAR; x < W; x++) if (!islet({ x, y })) {
      map.terrain[y * W + x] = water
      map.object[y * W + x] = 0
      map.objectAmount[y * W + x] = 0
    }
    const s = createSession({ rules, seed: 5, map, players: [
      { name: 'West', civilization: 'roman', controller: 'computer', start: { x: 14, y: 44 }, goods: { ...DEFAULT_START.goods, shovel: 6, iron: 16 } },
      { name: 'East', civilization: 'roman', controller: 'human', start: { x: 18, y: 84 } },
    ] })
    s.state.diplomacy = { ...s.state.diplomacy, '1:2': 'peace' }
    const held = (): number => s.state.map.owner.reduce((n: number, owner: number, t: number) => n + Number(owner === 1 && islet({ x: t % W, y: Math.floor(t / W) })), 0)
    let crossed = 0
    play(s, () => held() === 143, 40_000, () => {
      const crew = mine(s).filter(p => p.aboard === undefined && islet(p))
      if (!crossed && crew.length) {
        expect(crew.every(p => s.state.map.owner[p.y * W + p.x] === 1)).toBe(true)
        expect(held()).toBeLessThan(143)
        expect(s.state.players[0]!.explored.some((seen, t) => !seen && islet({ x: t % W, y: Math.floor(t / W) }))).toBe(true)
      }
      crossed = Math.max(crossed, crew.length)
    })
    expect(crossed).toBe(3)
    expect(held()).toBe(143)
    expect(audit(s.context)).toEqual([])
  }, 300_000)

  test('on an islet with less ground than a colony asks for, its pioneers still settle and build', () => {
    // The only land across the water is an islet of 11 by 13 tiles with three trees in one corner. A tree's tile is
    // not claimed, so 140 tiles are all there is to hold, where a colony asks for 150 before its pioneers carry.
    const map = strait(rules), water = rules.terrain.findIndex(t => t.id === 'water'), tree = rules.objects.findIndex(object => object.id === 'tree') + 1
    const islet = (p: { x: number, y: number }): boolean => p.x >= FAR && p.x <= 53 && p.y >= 38 && p.y <= 50
    const wood = (x: number, y: number): boolean => (x === 53 && y >= 49) || (x === 52 && y === 50)
    for (let y = 0; y < W; y++) for (let x = FAR; x < W; x++) {
      const t = y * W + x
      if (!islet({ x, y })) map.terrain[t] = water
      map.object[t] = islet({ x, y }) && wood(x, y) ? tree : 0
      map.objectAmount[t] = map.object[t] ? rules.objects[tree - 1]!.amount : 0
    }
    const s = createSession({ rules, seed: 5, map, players: [
      { name: 'West', civilization: 'roman', controller: 'computer', start: { x: 14, y: 44 }, goods: { ...DEFAULT_START.goods, shovel: 6, iron: 16 } },
      { name: 'East', civilization: 'roman', controller: 'human', start: { x: 18, y: 84 } },
    ] })
    s.state.diplomacy = { ...s.state.diplomacy, '1:2': 'peace' }
    const held = (): number => s.state.map.owner.reduce((n: number, owner: number, t: number) => n + Number(owner === 1 && islet({ x: t % W, y: Math.floor(t / W) })), 0)
    const colonyBuilding = () => [...s.state.buildings.values()].find(b => b.owner === 1 && islet(b))
    let most = 0
    play(s, () => colonyBuilding()?.phase === 'active', 70_000, () => { most = Math.max(most, held()) })
    // All it could hold is less than a colony asks for, and it settled all the same.
    expect(most).toBeLessThan(150)
    expect(`${colonyBuilding()?.type ?? 'no building'} ${colonyBuilding()?.phase ?? ''} on ${most} tiles`).toMatch(/^(woodcutter|storage) active on 1[34]\d tiles$/)
    expect(audit(s.context)).toEqual([])
  }, 400_000)

  test('a colony with no site left for its next building claims more ground and builds on', () => {
    // In the peaceful version of Roman 4, the pioneers can start the next
    // expansion as soon as the storage area stands, before the residence.
    const spec = CAMPAIGN_BY_SLOT.get('base-roman-04')!
    const s = createSkirmishSession({ seed: spec.seed, template: spec.template, size: spec.size, resources: spec.resources, victory: 'elimination', players: [
      { name: 'Player', civilization: spec.civilization, controller: 'human', team: 1 },
      { name: spec.opponents[0]!.name, civilization: spec.opponents[0]!.civilization, controller: 'computer', team: 2, difficulty: spec.opponents[0]!.difficulty },
    ] })
    s.state.diplomacy = { ...s.state.diplomacy, '1:2': 'peace' }
    const { map } = s.state, walkable = new Set(s.rules.terrain.flatMap((t, i) => t.walkable ? [i] : []))
    const home = new Set([...map.owner.keys()].filter(t => map.owner[t] === 2 && walkable.has(map.terrain[t]!))), open = [...home]
    while (open.length) for (const next of neighbours(map, open.pop()!)) if (!home.has(next) && walkable.has(map.terrain[next]!)) { home.add(next); open.push(next) }
    const away = (p: { x: number, y: number }): boolean => walkable.has(map.terrain[p.y * map.width + p.x]!) && !home.has(p.y * map.width + p.x)
    const ai = createFullAI(2, { difficulty: spec.opponents[0]!.difficulty }), sequence = { next: 1 }
    const stood = new Set<string>()
    const islandLand = (): number => map.owner.reduce((n, owner, t) =>
      n + Number(owner === 2 && !home.has(t) && walkable.has(map.terrain[t]!)), 0)
    let landAtStorage: number | undefined
    let leftWithoutHaulers = false
    for (let i = 0; i < 50_000 && !stood.has('sawmill'); i++) {
      stepAI(s, ai, sequence); s.advance(1)
      if (i % 40 !== 0) continue
      for (const b of s.state.buildings.values()) if (b.owner === 2 && away(b) && b.phase === 'active') stood.add(b.type)
      if (stood.has('storage') && !stood.has('small-residence')) {
        landAtStorage ??= islandLand()
        const party = [...s.state.settlers.values()].filter(p => p.owner === 2 && away(p))
        if (party.some(p => p.profession === 'pioneer') && !party.some(p => p.profession === 'carrier')) leftWithoutHaulers = true
      }
    }
    expect([...stood].sort()).toEqual(['forester', 'sawmill', 'small-residence', 'storage', 'woodcutter'])
    // Count newly held ground even if the pioneers have already returned to carrying.
    expect(landAtStorage).toBeGreaterThan(0)
    expect(islandLand()).toBeGreaterThan(landAtStorage!)
    expect(leftWithoutHaulers).toBe(false)
    // Imported planks and the home mill cannot satisfy this check.
    const mill = [...s.state.buildings.values()].find(b => b.owner === 2 && away(b) && b.type === 'sawmill')!
    const sawn = () => [...s.state.stacks.values()].some(st => st.building === mill.id && st.role === 'output' && st.good === 'plank' && st.amount > 0)
    for (let i = 0; i < 2_000 && !sawn(); i++) {
      stepAI(s, ai, sequence); s.advance(1)
    }
    expect(sawn()).toBe(true)
    expect([...s.state.buildings.values()].filter(b => b.owner === 1 && b.type === 'castle').length).toBe(1)
    expect(audit(s.context)).toEqual([])
  }, 400_000)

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
