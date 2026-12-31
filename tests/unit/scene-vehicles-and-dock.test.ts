import { describe, expect, test } from 'bun:test'
import { snapshot } from '../../resources/game/controller'
import { createSession, describeMap, ROMAN_ENGINEERING as rules } from '@stacksjs/ts-game-engine/simulation'
import { indexOf } from '@stacksjs/ts-game-engine/simulation/geometry'
import { ownUnitViews, scene } from '@stacksjs/ts-game-engine/rendering/scene'

describe('vehicle health ratio, smooth interpolation, and landing dock orders (S3-086, S3-068)', () => {
  test('ship health bars divide by the rules shipyard health (200) and ships/donkeys interpolate between tiles', () => {
    const map = describeMap(rules, {
      width: 48, height: 48, base: 'grass', seed: 7,
      features: [{ kind: 'terrain', id: 'water', x: 30, y: 24, radius: 5 }],
    })
    const s = createSession({
      rules, seed: 7, map,
      players: [{ name: 'Rome', civilization: 'roman', start: { x: 20, y: 24 }, scenario: { buildings: [{ type: 'castle', x: 20, y: 24 }], settlers: [] } }],
    })
    const shipNext = indexOf(map, 31, 24)
    const donkeyNext = indexOf(map, 23, 24)
    s.state.ships = [{
      id: 1, owner: 1, kind: 'cargo', x: 30, y: 24, dir: 1, health: 120,
      next: shipNext, path: [shipNext], step: 5, stepTicks: 10, order: -1, passengers: [], cargo: [],
    }]
    s.state.donkeys = [{
      id: 2, owner: 1, x: 22, y: 24, dir: 1, health: 60,
      next: donkeyNext, path: [donkeyNext], step: 4, stepTicks: 8, cargo: 'plank', marketplace: 1, leg: 'to-dest',
    }]

    const items = scene(s, { player: 1 })
    const shipItem = items.find(i => i.kind === 'ship' && i.entity === 1)!
    const donkeyItem = items.find(i => i.kind === 'donkey' && i.entity === 2)!

    // 120 / 200 = 0.6 (previously divided by 120, wrongly showing 1.0 full bar on a damaged ship).
    expect(shipItem.health).toBeCloseTo(0.6, 5)

    // Mid-step interpolation shifts both ship and donkey halfway between current and next tile.
    const shipAt0 = 30 * 16 - 24 * 8
    const shipAt1 = 31 * 16 - 24 * 8
    expect(shipItem.view.x).toBeCloseTo((shipAt0 + shipAt1) / 2, 5)
    const donkeyAt0 = 22 * 16 - 24 * 8
    const donkeyAt1 = 23 * 16 - 24 * 8
    expect(donkeyItem.view.x).toBeCloseTo((donkeyAt0 + donkeyAt1) / 2, 5)

    // ownUnitViews matches scene() for hit-testing consistency.
    const own = ownUnitViews(s, 1)
    const ownShip = own.vehicles.find(v => v.kind === 'ship' && v.id === 1)!
    expect(ownShip.view.x).toBeCloseTo(shipItem.view.x, 5)
  })

  test('landing dock inspection reports pending cargo ship orders and staged goods', () => {
    const map = describeMap(rules, {
      width: 64, height: 64, base: 'grass', seed: 8,
      features: [{ kind: 'terrain', id: 'water', x: 38, y: 24, radius: 6 }],
    })
    const s = createSession({
      rules, seed: 8, map,
      players: [{
        name: 'Rome', civilization: 'roman', start: { x: 20, y: 24 },
        scenario: { buildings: [{ type: 'castle', x: 20, y: 24 }, { type: 'harbor', x: 28, y: 24 }], settlers: [] },
      }],
    })
    const harbor = [...s.state.buildings.values()].find(b => b.type === 'harbor')!
    s.state.ships = [{
      id: 1, owner: 1, kind: 'cargo', x: 30, y: 24, dir: 1, health: 200,
      next: -1, path: [], step: 0, stepTicks: 10, order: -1, passengers: [], cargo: [],
      route: { fromHarbor: harbor.id, toHarbor: 0, toTile: indexOf(map, 38, 24), orders: [{ good: 'plank', remaining: 5 }, { good: 'stone', remaining: -1 }], leg: 'load' },
    }]
    const snap = snapshot(s, harbor.id, '', 1)
    expect(snap.selected?.dockOrders).toEqual([
      { good: 'plank', remaining: 5, staged: 0 },
      { good: 'stone', remaining: -1, staged: 0 },
    ])
  })
})
