import type { RulesProfile, Session } from '../../resources/game/engine'
import { describe, expect, test } from 'bun:test'
import { audit, createSession, describeMap, PUBLISHED_RULES, restore, ROMAN_ENGINEERING as rules, save } from '../../resources/game/engine'
import { tileOf } from '../../resources/game/engine/context'
import { relation } from '../../resources/game/engine/diplomacy'
import { distance } from '../../resources/game/engine/geometry'
import { siegePassable } from '../../resources/game/engine/siege'
import { order, run, site, until } from '../fixtures/engine'

// The profile before these rules: one player's word set any relation, nothing harmed a vehicle,
// and a coastal building could be placed farther from water than it could launch or dock.
const before = PUBLISHED_RULES.find(profile => profile.id === 'roman-engineering' && profile.version === '0.22.0')!

/** Grass with a sea across x = 40..54, so there is a west and an east shore. */
function strait(profile: RulesProfile) {
  const map = describeMap(profile, { width: 96, height: 96, base: 'grass', seed: 13, features: [] })
  const water = profile.terrain.findIndex(t => t.id === 'water')
  for (let y = 0; y < 96; y++) for (let x = 40; x <= 54; x++) map.terrain[y * 96 + x] = water
  return map
}
type Placed = { profession: string, x: number, y: number }
function world(profile: RulesProfile, west: Placed[] = [], east: Placed[] = [], piles: { good: string, amount: number, x: number, y: number }[] = [], eastBuildings: { type: string, x: number, y: number }[] = []): Session {
  return createSession({
    rules: profile, seed: 5, map: strait(profile),
    players: [
      { name: 'West', civilization: 'roman', controller: 'human', start: { x: 24, y: 44 }, scenario: { buildings: [{ type: 'castle', x: 24, y: 44 }], settlers: west } },
      { name: 'East', civilization: 'roman', controller: 'human', start: { x: 70, y: 44 }, scenario: { buildings: [{ type: 'castle', x: 70, y: 44 }, ...eastBuildings], settlers: east } },
      { name: 'Machine', civilization: 'roman', controller: 'computer', start: { x: 70, y: 80 }, scenario: { buildings: [{ type: 'castle', x: 70, y: 80 }], settlers: [] } },
    ],
    piles,
  })
}
/** Sends an order and gives the engine's answer to it, where the fixture's `order` only reports malformed ones. */
function answer(s: Session, type: string, fields: Record<string, unknown>, player = 1): { ok: boolean, reason?: string } {
  const seq = 50_000 + s.state.tick
  expect(s.enqueue({ tick: s.state.tick, player, seq, type, ...fields } as never)).toBeNull()
  s.advance(1)
  return s.state.results.find(r => r.player === player && r.seq === seq)!
}
const vehicle = (s: Session, x: number, y: number) => ({ id: s.state.nextId++, x, y, dir: 3 as const, next: -1, path: [], step: 0, stepTicks: 0 })
const addFerry = (s: Session, owner: number, x: number, y: number) => { const ship = { ...vehicle(s, x, y), owner, kind: 'ferry' as const, health: 200, order: -1, passengers: [], cargo: [] }; (s.state.ships ??= []).push(ship); return ship }
const addDonkey = (s: Session, owner: number, x: number, y: number) => { const donkey = { ...vehicle(s, x, y), owner, health: 80, cargo: null, marketplace: 0, leg: 'idle' as const }; (s.state.donkeys ??= []).push(donkey); return donkey }
/** Soldiers placed by a scenario walk home to garrison the castle; an order to stand where they are keeps them out. */
function hold(s: Session): void {
  for (const p of [...s.state.settlers.values()].filter(p => p.owner === 1 && p.soldier)) order(s, 'move-soldiers', { soldiers: [p.id], x: p.x, y: p.y })
}
const addCatapult = (s: Session, owner: number, x: number, y: number, ammo = 0) => { const engine = { ...vehicle(s, x, y), owner, kind: 'catapult' as const, health: 160, ammo, cooldown: 0, order: -1, attack: 0 }; (s.state.siege ??= []).push(engine); return engine }

describe('peace and alliance take both players', () => {
  test('an offer stands until it is answered, and the two get what both asked for', () => {
    const s = world(rules)
    order(s, 'diplomacy', { target: 2, status: 'peace' }, 1)
    expect(relation(s.state, 1, 2)).toBe('war')
    expect(s.view(1).diplomacyOffers).toEqual({ made: { 2: 'peace' }, received: {} })
    expect(s.view(2).diplomacyOffers).toEqual({ made: {}, received: { 1: 'peace' } })
    expect(s.view(3).diplomacyOffers).toBeUndefined()

    // East asks for more than West offered: they get peace, and East's wish for an alliance stands.
    order(s, 'diplomacy', { target: 1, status: 'ally' }, 2)
    expect(relation(s.state, 1, 2)).toBe('peace')
    expect(s.view(2).diplomacyOffers).toEqual({ made: { 1: 'ally' }, received: {} })
    order(s, 'diplomacy', { target: 2, status: 'ally' }, 1)
    expect(relation(s.state, 1, 2)).toBe('ally')
    expect(s.state.diplomacyOffers).toBeUndefined()
    expect(s.state.events.filter(e => e.type === 'diplomacy' && e.player === 2).map(e => e.text)).toEqual(['West offers peace', 'Relations with West changed to peace', 'Relations with West changed to ally'])
  })

  test('a step toward war needs one player, and withdraws what was offered', () => {
    const s = world(rules)
    s.state.diplomacy = { '1:2': 'ally' }
    order(s, 'diplomacy', { target: 2, status: 'peace' }, 1)
    expect(relation(s.state, 1, 2)).toBe('peace')
    order(s, 'diplomacy', { target: 1, status: 'ally' }, 2)
    order(s, 'diplomacy', { target: 2, status: 'war' }, 1)
    expect(relation(s.state, 1, 2)).toBe('war')
    // East's standing offer of an alliance went with the peace: a later offer from West is not silently accepted.
    order(s, 'diplomacy', { target: 2, status: 'ally' }, 1)
    expect(relation(s.state, 1, 2)).toBe('war')
    // Asking for no more than there is takes one's own offer back.
    order(s, 'diplomacy', { target: 2, status: 'war' }, 1)
    expect(s.state.diplomacyOffers).toBeUndefined()
  })

  test('a player who never answers, such as a computer player, never becomes an ally', () => {
    const s = world(rules)
    order(s, 'diplomacy', { target: 3, status: 'ally' }, 1)
    run(s, 300, false)
    expect(relation(s.state, 1, 3)).toBe('war')
    // No shared sight either: the computer player's castle stays unseen.
    expect(s.state.players[0]!.visible[80 * 96 + 70]).toBe(0)
  })

  test('standing offers are saved, counted in the checksum and checked on loading', () => {
    const s = world(rules), plain = s.checksum()
    order(s, 'diplomacy', { target: 2, status: 'ally' }, 1)
    const same = world(rules)
    run(same, 1, false)
    expect(s.checksum()).not.toBe(same.checksum())
    expect(plain).not.toBe(s.checksum())
    const saved = save(s), back = restore(saved, rules)
    expect(back.checksum()).toBe(s.checksum())
    expect(back.state.diplomacyOffers).toEqual({ '1>2': 'ally' })
    const tamper = (change: (state: Record<string, unknown>) => void) => { const copy = structuredClone(saved); change(copy.state as unknown as Record<string, unknown>); return copy }
    for (const offers of [{ '1>1': 'ally' }, { '1>9': 'ally' }, { '2:1': 'ally' }, { '1>2': 'war' }, {}]) expect(() => restore(tamper((state) => { state.diplomacyOffers = offers }), rules)).toThrow(/diplomacy offer/)
    // An offer that asks for what the two already have is not a state the engine can reach.
    expect(() => restore(tamper((state) => { state.diplomacy = { '1:2': 'ally' } }), rules)).toThrow(/asks for nothing new/)
    // A profile without consent has no offers to save.
    const old = save(world(before)) as unknown as { state: Record<string, unknown> }
    old.state.diplomacyOffers = { '1>2': 'ally' }
    expect(() => restore(old as never, before)).toThrow(/diplomacy offers are malformed/)
  })

  test('the profile before this one keeps its one-sided relations', () => {
    const s = world(before)
    order(s, 'diplomacy', { target: 2, status: 'ally' }, 1)
    expect(relation(s.state, 1, 2)).toBe('ally')
    expect(s.state.diplomacyOffers).toBeUndefined()
  })
})

describe('a settler aboard a ferry is at sea', () => {
  const carriers = Array.from({ length: 6 }, (_, i) => ({ profession: 'carrier', x: 34 + i % 3, y: 44 + Math.floor(i / 3) }))
  const piles = [{ good: 'plank', amount: 8, x: 36, y: 42 }, { good: 'stone', amount: 8, x: 37, y: 42 }]
  const ashore = (s: Session) => [...s.state.settlers.values()].filter(p => p.owner === 1 && p.profession === 'carrier')

  test('boarding ends a carrier\'s job with its reservations, and no work reaches him on board', () => {
    const s = world(rules, carriers, [], piles), ferry = addFerry(s, 1, 40, 44)
    // A site wants the planks, so carriers take delivery jobs.
    const spot = (() => { for (let x = 30; x < 38; x++) for (let y = 36; y < 48; y++) if (!s.placement(1, 'woodcutter', x, y)) return { x, y }; throw new Error('no site') })()
    order(s, 'build', { building: 'woodcutter', ...spot })
    until(s, () => ashore(s).some(p => p.program?.kind === 'deliver' && !p.cargo && distance(p, ferry) <= 6), 600, false)
    const busy = ashore(s).find(p => p.program?.kind === 'deliver' && !p.cargo && distance(p, ferry) <= 6)!
    const job = busy.program!.ref
    expect(s.state.jobs.has(job)).toBe(true)
    expect(answer(s, 'embark-ship', { ship: ferry.id, settlers: [busy.id] }).ok).toBe(true)
    expect([busy.aboard, busy.program, busy.workplace]).toEqual([ferry.id, null, 0])
    // His job did not stay behind holding goods for a carrier who cannot come.
    expect(s.state.jobs.has(job)).toBe(false)
    expect(audit(s.context)).toEqual([])

    // Everyone who can boards. The site still wants goods, and nobody aboard is given a job for them.
    const rest = ashore(s).filter(p => !p.aboard && !p.cargo && distance(p, ferry) <= 6).map(p => p.id)
    if (rest.length) answer(s, 'embark-ship', { ship: ferry.id, settlers: rest })
    for (let tick = 0; tick < 200; tick++) {
      s.advance(1)
      for (const p of s.state.settlers.values()) if (p.aboard) expect([p.id, p.program]).toEqual([p.id, null])
    }
    expect(audit(s.context)).toEqual([])
    // The game with people at sea can be saved and loaded.
    const back = restore(save(s), rules)
    expect(back.checksum()).toBe(s.checksum())

    // Back on shore he is a carrier like any other.
    expect(answer(s, 'disembark-ship', { ship: ferry.id }).ok).toBe(true)
    expect([...s.state.settlers.values()].some(p => p.aboard)).toBe(false)
    until(s, () => ashore(s).some(p => p.program?.kind === 'deliver'), 400, false)
    expect(audit(s.context)).toEqual([])
  })

  test('a soldier leaves his orders on the shore, and takes no part in fighting while aboard', () => {
    const s = world(rules, [{ profession: 'swordsman', x: 38, y: 44 }], [{ profession: 'swordsman', x: 58, y: 44 }])
    const ferry = addFerry(s, 1, 40, 44), mine = [...s.state.settlers.values()].find(p => p.owner === 1 && p.soldier)!
    order(s, 'move-soldiers', { soldiers: [mine.id], x: 30, y: 44 })
    expect(mine.soldier!.order).toBeGreaterThanOrEqual(0)
    expect(answer(s, 'embark-ship', { ship: ferry.id, settlers: [mine.id] }).ok).toBe(true)
    expect([mine.soldier!.order, mine.soldier!.attack, mine.soldier!.garrison]).toEqual([-1, 0, 0])
    run(s, 200, false)
    expect([mine.aboard, mine.program, mine.x, mine.y]).toEqual([ferry.id, null, ferry.x, ferry.y])
    expect(audit(s.context)).toEqual([])
  })

  test('passengers land only where they can walk from the landing place', () => {
    // Ferry at the east shore, with the east shore's nearest tiles taken: nobody may be put down across the water.
    const s = world(rules, [{ profession: 'pioneer', x: 38, y: 44 }, { profession: 'pioneer', x: 38, y: 45 }])
    const ferry = addFerry(s, 1, 40, 44), ids = [...s.state.settlers.values()].filter(p => p.owner === 1 && p.profession === 'pioneer').map(p => p.id)
    expect(answer(s, 'embark-ship', { ship: ferry.id, settlers: ids }).ok).toBe(true)
    ferry.x = 54
    expect(answer(s, 'disembark-ship', { ship: ferry.id, x: 55, y: 44 }).ok).toBe(true)
    for (const id of ids) expect(s.state.settlers.get(id)!.x).toBeGreaterThanOrEqual(55)
    expect(audit(s.context)).toEqual([])
  })
})

describe('soldiers can destroy enemy vehicles', () => {
  test('a swordsman beside an enemy donkey or siege engine destroys it, and a bowman sinks a ship in range', () => {
    const s = world(rules, [{ profession: 'swordsman', x: 30, y: 44 }, { profession: 'swordsman', x: 30, y: 50 }, { profession: 'bowman', x: 32, y: 56 }])
    hold(s)
    addDonkey(s, 2, 31, 44); addCatapult(s, 2, 31, 50); addFerry(s, 2, 42, 56)
    expect(audit(s.context)).toEqual([])
    until(s, () => !s.state.donkeys!.length && !s.state.siege!.length && !s.state.ships!.length, 6000, false)
    expect(s.state.events.filter(e => e.player === 2).map(e => e.type)).toEqual(expect.arrayContaining(['donkey-lost', 'siege-lost', 'ship-sunk']))
    expect(audit(s.context)).toEqual([])
    expect(restore(save(s), rules).checksum()).toBe(s.checksum())
  })

  test('a ferry sunk with settlers aboard takes them with it and leaves nothing pointing at them', () => {
    const s = world(rules, [{ profession: 'bowman', x: 32, y: 56 }], [{ profession: 'carrier', x: 56, y: 56 }, { profession: 'swordsman', x: 56, y: 57 }])
    hold(s)
    const ferry = addFerry(s, 2, 54, 56), aboard = [...s.state.settlers.values()].filter(p => p.owner === 2).map(p => p.id)
    expect(answer(s, 'embark-ship', { ship: ferry.id, settlers: aboard }, 2).ok).toBe(true)
    ferry.x = 42
    const deaths = s.state.ledger[2]?.deaths ?? 0
    until(s, () => !s.state.ships!.length, 6000, false)
    for (const id of aboard) expect(s.state.settlers.has(id)).toBe(false)
    expect(s.state.ledger[2]!.deaths).toBe(deaths + aboard.length)
    expect(audit(s.context)).toEqual([])
    expect(restore(save(s), rules).checksum()).toBe(s.checksum())
  })

  test('a blade does not reach a ship, and nobody strikes a vehicle of a player they are not at war with', () => {
    const s = world(rules, [{ profession: 'swordsman', x: 39, y: 44 }, { profession: 'swordsman', x: 30, y: 50 }])
    hold(s)
    const ship = addFerry(s, 2, 40, 44)
    run(s, 400, false)
    expect(ship.health).toBe(200)
    expect([...s.state.settlers.values()].filter(p => p.owner === 1 && p.soldier).map(p => [p.x, p.y])).toEqual([[39, 44], [30, 50]])

    s.state.diplomacy = { '1:2': 'peace' }
    const donkey = addDonkey(s, 2, 31, 50)
    run(s, 400, false)
    expect(donkey.health).toBe(80)
    // At war again, the same soldier on the same tile destroys it.
    s.state.diplomacy = { '1:2': 'war' }
    until(s, () => !s.state.donkeys!.length, 2000, false)
  })

  test('the profile before this one leaves vehicles unharmed', () => {
    const s = world(before, [{ profession: 'swordsman', x: 30, y: 44 }])
    hold(s)
    const donkey = addDonkey(s, 2, 31, 44)
    run(s, 400, false)
    expect(donkey.health).toBe(80)
    expect([...s.state.settlers.values()].filter(p => p.owner === 1 && p.soldier).map(p => [p.x, p.y])).toEqual([[30, 44]])
  })
})

describe('siege engines', () => {
  const castle = (s: Session) => [...s.state.buildings.values()].find(b => b.owner === 2 && b.type === 'castle')!
  test('only a building of a player at war may be bombarded', () => {
    const s = world(rules, [{ profession: 'swordsman', x: 62, y: 44 }])
    const engine = addCatapult(s, 1, 60, 44, 10)
    s.state.diplomacy = { '1:2': 'peace' }
    run(s, 5, false)
    expect(answer(s, 'attack-siege', { siege: [engine.id], building: castle(s).id })).toMatchObject({ ok: false, reason: 'Choose a visible enemy building.' })
    s.state.diplomacy = { '1:2': 'war' }
    expect(answer(s, 'attack-siege', { siege: [engine.id], building: castle(s).id }).ok).toBe(true)
    // Peace made while the engine is aimed calls it off.
    s.state.diplomacy = { '1:2': 'peace' }
    run(s, 3, false)
    expect(engine.attack).toBe(0)
  })

  test('an engine too close to fire backs away until it can', () => {
    // A castle is too wide to stand that close to; a small building is not.
    const spot = site(world(rules), 'woodcutter', { x: 64, y: 50 }, 2)
    const s = world(rules, [{ profession: 'swordsman', x: 60, y: 50 }], [], [], [{ type: 'woodcutter', ...spot }])
    const target = [...s.state.buildings.values()].find(b => b.owner === 2 && b.type === 'woodcutter')!
    const near = (() => { for (let x = 56; x < 72; x++) for (let y = 42; y < 58; y++) if (distance({ x, y }, target) <= 3 && siegePassable(s.context, tileOf(s.context, { x, y }))) return { x, y }; throw new Error('no tile') })()
    const engine = addCatapult(s, 1, near.x, near.y, 10)
    run(s, 5, false)
    expect(answer(s, 'attack-siege', { siege: [engine.id], building: target.id }).ok).toBe(true)
    const full = target.health
    until(s, () => (target.health ?? Infinity) < (full ?? Infinity), 2000, false)
    expect(distance(engine, target)).toBeGreaterThanOrEqual(4)
    expect(engine.ammo).toBe(9)
  })
})

describe('a coastal building stands where it can work', () => {
  test('water must lie within the distance ships are launched and dock at', () => {
    const s = world(rules), old = world(before)
    // Ten tiles from the sea: the earlier profile placed a shipyard here that could never launch a ship.
    const tenAway = (session: Session) => { for (let y = 40; y < 50; y++) { const refusal = session.placement(1, 'shipyard', 30, y); if (!refusal || refusal.includes('coast')) return refusal } return 'no clear tile' }
    expect(tenAway(s)).toContain('coast')
    expect(tenAway(old)).toBeNull()
    const near = (() => { for (let y = 40; y < 50; y++) for (let x = 33; x < 38; x++) if (!s.placement(1, 'shipyard', x, y)) return true; return false })()
    expect(near).toBe(true)
  })
})
