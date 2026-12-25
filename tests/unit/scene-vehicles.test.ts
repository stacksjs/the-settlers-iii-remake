import { describe, expect, test } from 'bun:test'
import { createSession, describeMap, ROMAN_ENGINEERING } from '../../resources/game/engine'
import { scene } from '../../resources/game/scene'

describe('scene projection for siege engines, ships, donkeys, and embarked settlers (S3-083, S3-084, S3-086)', () => {
  test('emits own and visible foreign siege, ships, and donkeys while hiding embarked settlers and fogged enemy vehicles', () => {
    const map = describeMap(ROMAN_ENGINEERING, {
      width: 96,
      height: 96,
      base: 'grass',
      features: [{ kind: 'terrain', id: 'water', x: 48, y: 48, radius: 3 }],
    })
    const session = createSession({
      rules: ROMAN_ENGINEERING,
      map,
      seed: 1,
      players: [
        { name: 'P1', civilization: 'roman', controller: 'human', start: { x: 16, y: 16 }, settlers: { carrier: 6 }, goods: { plank: 10, stone: 10 } },
        { name: 'P2', civilization: 'egyptian', controller: 'computer', start: { x: 80, y: 80 }, settlers: { carrier: 6 }, goods: { plank: 10, stone: 10 } },
      ],
    })
    session.advance(1)

    // Add an own siege engine, own ferry with 1 embarked settler, own donkey with cargo, and a fogged enemy ship.
    const ownSettler = [...session.state.settlers.values()].find(s => s.owner === 1)!
    ownSettler.aboard = 9002

    session.state.siege = [
      { id: 9001, owner: 1, kind: 'catapult', x: 18, y: 16, dir: 1, health: 80, ammo: 4, next: -1, step: 0, stepTicks: 0, cooldown: 0, path: [], order: -1, attack: 0 },
      { id: 9005, owner: 2, kind: 'ballista', x: 80, y: 80, dir: 2, health: 100, ammo: 4, next: -1, step: 0, stepTicks: 0, cooldown: 0, path: [], order: -1, attack: 0 },
    ]
    session.state.ships = [
      { id: 9002, owner: 1, kind: 'ferry', x: 48, y: 48, dir: 0, health: 120, next: -1, step: 0, stepTicks: 0, path: [], order: -1, passengers: [ownSettler.id], cargo: [] },
      { id: 9006, owner: 2, kind: 'cargo', x: 82, y: 82, dir: 0, health: 120, next: -1, step: 0, stepTicks: 0, path: [], order: -1, passengers: [], cargo: [{ good: 'gold', owner: 2 }] },
    ]
    session.state.donkeys = [
      { id: 9003, owner: 1, x: 17, y: 17, dir: 3, health: 60, next: -1, step: 0, stepTicks: 0, path: [], cargo: 'iron', marketplace: 1, leg: 'to-dest' },
    ]

    const items = scene(session, { player: 1 })
    const siegeItems = items.filter(i => i.kind === 'siege')
    const shipItems = items.filter(i => i.kind === 'ship')
    const donkeyItems = items.filter(i => i.kind === 'donkey')

    // Own vehicles appear; fogged enemy ballista and enemy ship are strictly omitted.
    expect(siegeItems.length).toBe(1)
    expect(siegeItems[0]!.entity).toBe(9001)
    expect(siegeItems[0]!.ammo).toBe(4)
    const maximum = ROMAN_ENGINEERING.buildings.find(b => b.siege?.kind === 'catapult')!.siege!.health
    expect(maximum).toBe(160)
    expect(siegeItems[0]!.health).toBeCloseTo(80 / maximum, 3)

    expect(shipItems.length).toBe(1)
    expect(shipItems[0]!.entity).toBe(9002)
    expect(shipItems[0]!.passengers).toBe(1)

    expect(donkeyItems.length).toBe(1)
    expect(donkeyItems[0]!.entity).toBe(9003)
    expect(donkeyItems[0]!.good).toBe('iron')

    // Embarked settler must not render as a standing land settler.
    expect(items.some(i => i.kind === 'settler' && i.entity === ownSettler.id)).toBe(false)
  })
})
