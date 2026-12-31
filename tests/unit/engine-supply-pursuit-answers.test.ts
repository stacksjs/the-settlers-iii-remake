import type { RulesProfile, Session } from '@stacksjs/ts-game-engine/simulation'
import type { Ship } from '@stacksjs/ts-game-engine/simulation/state'
import { describe, expect, test } from 'bun:test'
import { audit, createSession, describeMap, PUBLISHED_RULES, restore, ROMAN_ENGINEERING as rules, save } from '@stacksjs/ts-game-engine/simulation'
import { diplomacyOrders, economicAI, militaryOrders, observe, stepAI } from '@stacksjs/ts-game-engine/simulation/ai'
import { tileOf } from '@stacksjs/ts-game-engine/simulation/context'
import { relation } from '@stacksjs/ts-game-engine/simulation/diplomacy'
import { distance } from '@stacksjs/ts-game-engine/simulation/geometry'
import { SHORE_LANDING_AMOUNT, shoreLandingOrder, tradeRouteOrder } from '../../resources/game/controller'
import { order, run, site, until } from '../fixtures/engine'

// The profile before these rules.
const before = PUBLISHED_RULES.find(profile => profile.id === 'roman-engineering' && profile.version === '0.23.0')!

/** Grass with a sea across x = 40..54 and a nine-tile pond around (30, 54) on the west shore's land. */
function strait(profile: RulesProfile) {
  const map = describeMap(profile, { width: 96, height: 96, base: 'grass', seed: 13, features: [] })
  const water = profile.terrain.findIndex(t => t.id === 'water')
  for (let y = 0; y < 96; y++) for (let x = 40; x <= 54; x++) map.terrain[y * 96 + x] = water
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) map.terrain[(54 + dy) * 96 + (22 + dx)] = water
  return map
}
type Placed = { profession: string, x: number, y: number }
type Built = { type: string, x: number, y: number }
type Pile = { good: string, amount: number, x: number, y: number }
function world(profile: RulesProfile, options: { west?: Placed[], east?: Placed[], buildings?: Built[], piles?: Pile[], eastAt?: { x: number, y: number } } = {}): Session {
  const east = options.eastAt ?? { x: 70, y: 44 }
  return createSession({
    rules: profile, seed: 5, map: strait(profile),
    players: [
      { name: 'West', civilization: 'roman', controller: 'human', start: { x: 24, y: 44 }, scenario: { buildings: [{ type: 'castle', x: 24, y: 44 }, ...(options.buildings ?? [])], settlers: options.west ?? [] } },
      { name: 'East', civilization: 'roman', controller: 'human', start: east, scenario: { buildings: [{ type: 'castle', ...east }], settlers: options.east ?? [] } },
      { name: 'Machine', civilization: 'roman', controller: 'computer', start: { x: 70, y: 80 }, scenario: { buildings: [{ type: 'castle', x: 70, y: 80 }], settlers: [] } },
    ],
    piles: options.piles ?? [],
  })
}
function answer(s: Session, type: string, fields: Record<string, unknown>, player = 1): { ok: boolean, reason?: string } {
  const seq = 50_000 + s.state.tick
  expect(s.enqueue({ tick: s.state.tick, player, seq, type, ...fields } as never)).toBeNull()
  s.advance(1)
  return s.state.results.find(r => r.player === player && r.seq === seq)!
}
const vehicle = (s: Session, x: number, y: number) => ({ id: s.state.nextId++, x, y, dir: 3 as const, next: -1, path: [], step: 0, stepTicks: 0 })
const addDonkey = (s: Session, owner: number, x: number, y: number, marketplace = 0) => { const donkey = { ...vehicle(s, x, y), owner, health: 80, cargo: null as string | null, marketplace, leg: 'idle' as 'idle' | 'to-load' | 'to-dest' | 'to-home' }; (s.state.donkeys ??= []).push(donkey); return donkey }
const addCargoShip = (s: Session, owner: number, x: number, y: number): Ship => { const ship: Ship = { ...vehicle(s, x, y), owner, kind: 'cargo' as const, health: 200, order: -1, passengers: [], cargo: [] }; (s.state.ships ??= []).push(ship); return ship }
const addCatapult = (s: Session, owner: number, x: number, y: number) => { const engine = { ...vehicle(s, x, y), owner, kind: 'catapult' as const, health: 160, ammo: 0, cooldown: 0, order: -1, attack: 0 }; (s.state.siege ??= []).push(engine); return engine }
const building = (s: Session, type: string, owner = 1) => [...s.state.buildings.values()].find(b => b.owner === owner && b.type === type)!
const groundAt = (s: Session, owner: number, good: string, near: { x: number, y: number }, radius: number): number => [...s.state.stacks.values()].filter(st => st.owner === owner && st.good === good && st.role === 'ground' && distance({ x: st.tile % 96, y: Math.floor(st.tile / 96) }, near) <= radius).reduce((n, st) => n + st.amount, 0)
/** Soldiers placed by a scenario walk home to garrison the castle; an order to stand where they are keeps them out. */
function hold(s: Session): void {
  for (const p of [...s.state.settlers.values()].filter(p => p.owner === 1 && p.soldier)) order(s, 'move-soldiers', { soldiers: [p.id], x: p.x, y: p.y })
}

describe('a trade order counts what arrives', () => {
  function caravan(profile: RulesProfile) {
    const spot = site(world(profile), 'marketplace', { x: 30, y: 40 })
    const s = world(profile, { buildings: [{ type: 'marketplace', ...spot }], piles: [{ good: 'iron', amount: 2, x: spot.x + 4, y: spot.y + 3 }] })
    const market = building(s, 'marketplace'), donkey = addDonkey(s, 1, spot.x + 3, spot.y + 3, market.id)
    order(s, 'trade-route', { building: market.id, x: 30, y: 62, orders: [{ good: 'iron', amount: 2 }] })
    return { s, market, donkey }
  }
  test('a good that comes home undelivered is owed again, so the whole order arrives', () => {
    const { s, market, donkey } = caravan(rules)
    until(s, () => donkey.cargo === 'iron' && donkey.leg === 'to-dest', 2000, false)
    expect(market.tradeRoute!.orders[0]!.remaining).toBe(1)
    expect(restore(save(s), rules).checksum()).toBe(s.checksum())
    // The route is paused with one iron on the road: it comes home, and the order is two again.
    order(s, 'trade-route', { building: market.id, paused: true })
    until(s, () => donkey.cargo === null, 3000, false)
    expect(market.tradeRoute!.orders[0]!.remaining).toBe(2)
    order(s, 'trade-route', { building: market.id, paused: false })
    until(s, () => market.tradeRoute!.orders[0]!.remaining === 0 && donkey.cargo === null && donkey.leg === 'idle', 12_000, false)
    expect(groundAt(s, 1, 'iron', { x: 30, y: 62 }, 4)).toBe(2)
    expect(audit(s.context)).toEqual([])
  })

  test('the profile before this one delivers one short', () => {
    const { s, market, donkey } = caravan(before)
    until(s, () => donkey.cargo === 'iron' && donkey.leg === 'to-dest', 2000, false)
    order(s, 'trade-route', { building: market.id, paused: true })
    until(s, () => donkey.cargo === null, 3000, false)
    expect(market.tradeRoute!.orders[0]!.remaining).toBe(1)
  })

  test('a donkey killed on the road gives its good back to the order', () => {
    const { s, market, donkey } = caravan(rules)
    until(s, () => donkey.cargo === 'iron' && donkey.leg === 'to-dest', 2000, false)
    expect(answer(s, 'cancel-donkey', { donkey: donkey.id }).ok).toBe(true)
    expect(s.state.donkeys).toEqual([])
    expect(market.tradeRoute!.orders[0]!.remaining).toBe(2)
    expect(audit(s.context)).toEqual([])
  })

  test('a save cannot claim a counted good on an empty donkey', () => {
    const { s, donkey } = caravan(rules)
    until(s, () => donkey.cargo === 'iron' && donkey.leg === 'to-dest', 2000, false)
    const saved = save(s) as unknown as { state: { donkeys: { cargo: string | null, counted?: true }[] } }
    expect(saved.state.donkeys[0]!.counted).toBe(true)
    saved.state.donkeys[0]!.cargo = null
    expect(() => restore(saved as never, rules)).toThrow(/donkey/)
  })
})

describe('donkeys go where there is work', () => {
  function markets(profile: RulesProfile) {
    const first = site(world(profile), 'marketplace', { x: 30, y: 38 })
    const second = site(world(profile, { buildings: [{ type: 'marketplace', ...first }] }), 'marketplace', { x: 30, y: 50 })
    const s = world(profile, { buildings: [{ type: 'marketplace', ...first }, { type: 'marketplace', ...second }], piles: [{ good: 'iron', amount: 2, x: second.x + 4, y: second.y + 3 }] })
    const [a, b] = [...s.state.buildings.values()].filter(m => m.owner === 1 && m.type === 'marketplace').sort((x, y) => x.id - y.id)
    return { s, a: a!, b: b! }
  }
  test('a donkey at a marketplace with nothing to carry moves to one with an open order', () => {
    const { s, a, b } = markets(rules), donkey = addDonkey(s, 1, a.x + 3, a.y + 3, a.id)
    order(s, 'trade-route', { building: b.id, x: 30, y: 62, orders: [{ good: 'iron', amount: 2 }] })
    until(s, () => donkey.marketplace === b.id, 50, false)
    until(s, () => b.tradeRoute!.orders[0]!.remaining === 0 && donkey.cargo === null && donkey.leg === 'idle', 12_000, false)
    expect(groundAt(s, 1, 'iron', { x: 30, y: 62 }, 4)).toBe(2)
  })

  test('new donkeys spread over the marketplaces that have orders', () => {
    const { s, a, b } = markets(rules)
    order(s, 'trade-route', { building: a.id, x: 30, y: 62, orders: [{ good: 'iron', amount: -1 }] })
    order(s, 'trade-route', { building: b.id, x: 30, y: 62, orders: [{ good: 'iron', amount: -1 }] })
    const one = addDonkey(s, 1, 28, 44), two = addDonkey(s, 1, 29, 44)
    run(s, 2, false)
    expect([one.marketplace, two.marketplace].sort()).toEqual([a.id, b.id].sort())
  })

  test('the profile before this one leaves the donkey where it was', () => {
    const { s, a, b } = markets(before), donkey = addDonkey(s, 1, a.x + 3, a.y + 3, a.id)
    order(s, 'trade-route', { building: b.id, x: 30, y: 62, orders: [{ good: 'iron', amount: 2 }] })
    run(s, 600, false)
    expect([donkey.marketplace, donkey.leg]).toEqual([a.id, 'idle'])
  })
})

describe('a pond is not a coast', () => {
  // A site within reach of the pond and far from the sea.
  const byPond = (s: Session) => { for (let x = 14; x < 28; x++) for (let y = 48; y < 62; y++) { const refusal = s.placement(1, 'shipyard', x, y); if (!refusal || refusal.includes('coast')) return refusal } return 'no clear tile' }
  test('a shipyard needs water a ship can sail', () => {
    expect(byPond(world(rules))).toContain('coast')
    expect(byPond(world(before))).toBeNull()
    // The sea shore still takes one.
    const s = world(rules)
    expect((() => { for (let y = 40; y < 50; y++) for (let x = 33; x < 38; x++) if (!s.placement(1, 'shipyard', x, y)) return true; return false })()).toBe(true)
  })
})

describe('land across the water can be supplied', () => {
  // East lives far to the south here, so the shore across the strait is nobody's.
  const eastAt = { x: 84, y: 20 }
  const party = [
    { profession: 'pioneer', x: 58, y: 44 }, { profession: 'pioneer', x: 58, y: 46 },
    ...Array.from({ length: 4 }, (_, i) => ({ profession: 'carrier', x: 37, y: 43 + i })),
    { profession: 'builder', x: 38, y: 43 }, { profession: 'builder', x: 38, y: 44 }, { profession: 'digger', x: 38, y: 45 },
  ]
  function expedition(profile: RulesProfile) {
    const dock = site(world(profile, { eastAt }), 'harbor', { x: 35, y: 50 })
    const s = world(profile, { eastAt, west: party, buildings: [{ type: 'harbor', ...dock }], piles: [{ good: 'plank', amount: 4, x: dock.x - 3, y: dock.y + 3 }, { good: 'stone', amount: 4, x: dock.x - 3, y: dock.y + 4 }] })
    const ship = addCargoShip(s, 1, 41, 50)
    // The pioneers found the colony on the far shore.
    order(s, 'specialists', { profession: 'pioneer', x: 58, y: 45, count: 2 })
    until(s, () => s.state.map.owner[tileOf(s.context, { x: 57, y: 45 })] === 1, 6000, false)
    return { s, ship, dock: building(s, 'harbor') }
  }
  /** A ferry takes the workers waiting on the home shore across. */
  function settle(s: Session): void {
    const ferry = { ...vehicle(s, 40, 44), owner: 1, kind: 'ferry' as const, health: 200, order: -1, passengers: [], cargo: [] }
    s.state.ships!.push(ferry)
    const workers = [...s.state.settlers.values()].filter(p => p.owner === 1 && ['carrier', 'builder', 'digger'].includes(p.profession) && !p.inside && distance(p, ferry) <= 6).map(p => p.id)
    expect(workers.length).toBe(7)
    expect(answer(s, 'embark-ship', { ship: ferry.id, settlers: workers }).ok).toBe(true)
    order(s, 'move-ship', { ship: ferry.id, x: 54, y: 45 })
    until(s, () => ferry.x === 54 && ferry.y === 45, 3000, false)
    expect(answer(s, 'disembark-ship', { ship: ferry.id, x: 56, y: 45 }).ok).toBe(true)
    expect(ferry.passengers).toEqual([])
  }
  test('a cargo ship unloads on its owner\'s shore, and the colony builds with what it brought', () => {
    const { s, ship, dock } = expedition(rules)
    const orders = [{ good: 'plank', amount: 2 }, { good: 'stone', amount: 2 }]
    // Not on water, not on land that is not one's own, and not far inland.
    expect(answer(s, 'sea-route', { ship: ship.id, fromHarbor: dock.id, x: 48, y: 45, orders })).toMatchObject({ ok: false, reason: 'Choose open land of your own to unload on.' })
    expect(answer(s, 'sea-route', { ship: ship.id, fromHarbor: dock.id, x: 70, y: 60, orders })).toMatchObject({ ok: false, reason: 'Choose open land of your own to unload on.' })
    expect(answer(s, 'sea-route', { ship: ship.id, fromHarbor: dock.id, x: 30, y: 30, orders })).toMatchObject({ ok: false, reason: 'Choose a landing place on the shore.' })
    expect(answer(s, 'sea-route', { ship: ship.id, fromHarbor: dock.id, x: 57, y: 45, orders }).ok).toBe(true)
    until(s, () => ship.route?.leg === 'to-dest', 4000, false)
    const back = restore(save(s), rules)
    expect(back.checksum()).toBe(s.checksum())
    until(s, () => !ship.route && !ship.cargo.length, 6000, false)
    expect(groundAt(s, 1, 'plank', { x: 57, y: 45 }, 5) + groundAt(s, 1, 'stone', { x: 57, y: 45 }, 5)).toBe(4)

    // The colony's own people, brought over by ferry, build a hut from the landed goods.
    settle(s)
    // The pioneers are sent on to claim room for it.
    const room = (): boolean => { try { return !!site(s, 'woodcutter', { x: 60, y: 45 }) } catch { return false } }
    for (const at of [{ x: 62, y: 45 }, { x: 62, y: 49 }, { x: 62, y: 41 }, { x: 66, y: 45 }]) {
      if (room()) break
      until(s, () => [...s.state.settlers.values()].filter(p => p.owner === 1 && p.profession === 'pioneer').every(p => !p.program), 4000, false)
      expect(answer(s, 'specialists', { profession: 'pioneer', ...at, count: 2 })).toMatchObject({ ok: true })
      for (let tick = 0; tick < 2500 && !room(); tick += 50) s.advance(50)
    }
    const spot = site(s, 'woodcutter', { x: 60, y: 45 })
    expect(spot.x).toBeGreaterThanOrEqual(55)
    order(s, 'build', { building: 'woodcutter', ...spot })
    until(s, () => building(s, 'woodcutter')?.phase === 'active', 20_000, false)
    expect(audit(s.context)).toEqual([])
  }, 30_000)

  test('the play page\'s marketplace order is one the engine accepts', () => {
    const spot = site(world(rules), 'marketplace', { x: 30, y: 40 })
    const s = world(rules, { buildings: [{ type: 'marketplace', ...spot }] })
    const market = building(s, 'marketplace')
    const fields = tradeRouteOrder(market.id, { x: spot.x + 8, y: spot.y + 3 }, [{ good: 'plank', amount: -1 }])
    expect(fields).toEqual({ building: market.id, x: spot.x + 8, y: spot.y + 3, orders: [{ good: 'plank', amount: -1 }] })
    expect(answer(s, 'trade-route', fields)).toMatchObject({ ok: true })
    expect(market.tradeRoute?.target).toBe((spot.y + 3) * s.state.map.width + spot.x + 8)
    // The shape the page sent before: the engine finds no tile on the order.
    expect(answer(s, 'trade-route', { building: market.id, target: { x: spot.x + 8, y: spot.y + 3 }, orders: [{ good: 'plank', amount: -1 }] })).toMatchObject({ ok: false, reason: 'Choose a target tile on the map.' })
  })

  test('the play page\'s landing order picks a free cargo ship and is one the engine accepts', () => {
    const { s, ship, dock } = expedition(rules)
    expect(shoreLandingOrder(s, 1, dock.id, 'plank+stone', { x: 57, y: 45 })).toEqual({ ship: ship.id, fields: { ship: ship.id, fromHarbor: dock.id, x: 57, y: 45, orders: [{ good: 'plank', amount: SHORE_LANDING_AMOUNT }, { good: 'stone', amount: SHORE_LANDING_AMOUNT }] } })
    expect(shoreLandingOrder(s, 2, dock.id, 'plank', { x: 57, y: 45 })).toEqual({ error: 'Select one of your landing docks first.' })
    expect(shoreLandingOrder(s, 1, dock.id, 'nothing', { x: 57, y: 45 })).toEqual({ error: 'Choose goods to land.' })
    const landing = shoreLandingOrder(s, 1, dock.id, 'plank+stone', { x: 57, y: 45 }) as { fields: Record<string, unknown> }
    expect(answer(s, 'sea-route', landing.fields).ok).toBe(true)
    expect(ship.route).toMatchObject({ toHarbor: 0, toTile: tileOf(s.context, { x: 57, y: 45 }) })
    // The only cargo ship is now on a route.
    expect(shoreLandingOrder(s, 1, dock.id, 'plank', { x: 57, y: 45 })).toEqual({ error: 'No cargo ship is free. Build one at a shipyard, or wait for one to finish its route.' })
    // All four planks and all four stones at the dock reach the far shore, though the order asked for more.
    until(s, () => groundAt(s, 1, 'plank', { x: 57, y: 45 }, 5) + groundAt(s, 1, 'stone', { x: 57, y: 45 }, 5) === 8, 20_000, false)
    expect(audit(s.context)).toEqual([])
  }, 30_000)

  test('the landing ends when the shore is lost, and the ship brings its goods home', () => {
    const { s, ship, dock } = expedition(rules)
    expect(answer(s, 'sea-route', { ship: ship.id, fromHarbor: dock.id, x: 57, y: 45, orders: [{ good: 'plank', amount: 2 }] }).ok).toBe(true)
    until(s, () => ship.route?.leg === 'to-dest', 4000, false)
    s.state.map.owner[tileOf(s.context, { x: 57, y: 45 })] = 2
    until(s, () => ship.cargo.length === 0, 6000, false)
    // Both planks are back by the dock and owed again.
    expect(ship.route?.orders[0]?.remaining ?? 2).toBe(2)
    expect(groundAt(s, 1, 'plank', dock, 14)).toBe(4)
    expect(audit(s.context)).toEqual([])
  })

  test('the profile before this one has nowhere to unload', () => {
    const { s, ship, dock } = expedition(before)
    expect(answer(s, 'sea-route', { ship: ship.id, fromHarbor: dock.id, x: 57, y: 45, orders: [{ good: 'plank', amount: 2 }] })).toMatchObject({ ok: false, reason: 'Choose another active landing dock as destination.' })
  })
})

describe('a computer player answers offers', () => {
  const policy = { attackAt: 2, scoutEvery: 1600 }
  test('it makes peace while it is too weak to attack, through its ordinary turn', () => {
    const s = world(rules), ai = economicAI(3, { military: policy, interval: 20 }), sequence = { next: 1 }
    order(s, 'diplomacy', { target: 3, status: 'peace' })
    for (let i = 0; i < 60 && relation(s.state, 1, 3) === 'war'; i++) { stepAI(s, ai, sequence); s.advance(1) }
    expect(relation(s.state, 1, 3)).toBe('peace')
    // It never offers first, and has nothing more to say.
    expect(diplomacyOrders(observe(s, 3), policy)).toEqual([])
    expect(s.state.diplomacyOffers).toBeUndefined()
  })

  test('it does not make peace when it is ready to attack', () => {
    const s = createSession({
      rules, seed: 5, map: strait(rules),
      players: [
        { name: 'West', civilization: 'roman', controller: 'human', start: { x: 24, y: 44 }, scenario: { buildings: [{ type: 'castle', x: 24, y: 44 }], settlers: [] } },
        { name: 'Machine', civilization: 'roman', controller: 'computer', start: { x: 70, y: 44 }, scenario: { buildings: [{ type: 'castle', x: 70, y: 44 }], settlers: [{ profession: 'swordsman', x: 66, y: 44 }, { profession: 'swordsman', x: 66, y: 45 }] } },
      ],
    })
    order(s, 'diplomacy', { target: 2, status: 'peace' })
    expect(diplomacyOrders(observe(s, 2), policy)).toEqual([])
    // An economy with no army has no reason to refuse.
    expect(diplomacyOrders(observe(s, 2))).toEqual([{ type: 'diplomacy', target: 1, status: 'peace' }])
  })

  test('it allies only with a player it is at peace with, against an enemy it sees', () => {
    const s = world(rules, { east: [{ profession: 'swordsman', x: 70, y: 76 }] })
    s.state.diplomacy = { '1:3': 'peace' }
    order(s, 'diplomacy', { target: 3, status: 'ally' })
    run(s, 3, false)
    // East's soldier stands in the computer player's sight, and East is at war with it.
    expect(diplomacyOrders(observe(s, 3), policy)).toEqual([{ type: 'diplomacy', target: 1, status: 'ally' }])
    s.state.diplomacy = { '1:3': 'peace', '2:3': 'peace' }
    expect(diplomacyOrders(observe(s, 3), policy)).toEqual([])
  })

  test('it does not order attacks on a player it is at peace with', () => {
    const s = world(rules, { west: [{ profession: 'swordsman', x: 66, y: 76 }, { profession: 'swordsman', x: 66, y: 77 }] })
    // The human's soldiers stand on the computer player's land; its own are few.
    const machine = createSession({
      rules, seed: 5, map: strait(rules),
      players: [
        { name: 'West', civilization: 'roman', controller: 'human', start: { x: 24, y: 44 }, scenario: { buildings: [{ type: 'castle', x: 24, y: 44 }], settlers: [{ profession: 'swordsman', x: 30, y: 44 }] } },
        { name: 'Machine', civilization: 'roman', controller: 'computer', start: { x: 30, y: 60 }, scenario: { buildings: [{ type: 'castle', x: 30, y: 60 }], settlers: [{ profession: 'swordsman', x: 30, y: 54 }, { profession: 'swordsman', x: 31, y: 54 }, { profession: 'swordsman', x: 32, y: 54 }] } },
      ],
    })
    run(machine, 3, false)
    const fights = (session: Session) => militaryOrders(observe(session, 2), { attackAt: 1, scoutEvery: 1_000_000 }).filter(o => o.type === 'attack' || o.type === 'move-soldiers')
    expect(fights(machine).length).toBeGreaterThan(0)
    machine.state.diplomacy = { '1:2': 'peace' }
    expect(fights(machine)).toEqual([])
    expect(s.state.players.length).toBe(3)
  })
})

describe('soldiers go after enemy vehicles', () => {
  test('a swordsman walks to a donkey he sees and kills it, and to a siege engine', () => {
    const s = world(rules, { west: [{ profession: 'swordsman', x: 30, y: 44 }] })
    hold(s)
    addDonkey(s, 2, 35, 44); addCatapult(s, 2, 30, 50)
    until(s, () => !s.state.donkeys!.length && !s.state.siege!.length, 6000, false)
    expect(audit(s.context)).toEqual([])
    expect(restore(save(s), rules).checksum()).toBe(s.checksum())
  })

  test('a bowman too close to shoot steps back first', () => {
    const s = world(rules, { west: [{ profession: 'bowman', x: 30, y: 44 }] })
    hold(s)
    addDonkey(s, 2, 31, 44)
    until(s, () => !s.state.donkeys!.length, 6000, false)
    const bowman = [...s.state.settlers.values()].find(p => p.owner === 1 && p.soldier)!
    expect(distance(bowman, { x: 31, y: 44 })).toBeGreaterThanOrEqual(7)
  })

  test('no soldier goes after a vehicle of a player at peace, or under the profile before this one', () => {
    for (const [profile, relations] of [[rules, { '1:2': 'peace' }], [before, undefined]] as const) {
      const s = world(profile, { west: [{ profession: 'swordsman', x: 30, y: 44 }] })
      hold(s)
      if (relations) s.state.diplomacy = { ...relations }
      const donkey = addDonkey(s, 2, 35, 44)
      run(s, 600, false)
      expect(donkey.health).toBe(80)
      expect([...s.state.settlers.values()].filter(p => p.owner === 1 && p.soldier).map(p => [p.x, p.y])).toEqual([[30, 44]])
    }
  })
})
