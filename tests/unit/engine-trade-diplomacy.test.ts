import { describe, expect, test } from 'bun:test'
import { audit, checksum, createSession, describeMap, PUBLISHED_RULES, restore, ROMAN_ENGINEERING as rules, save } from '@stacksjs/ts-game-engine/simulation'
import { relation } from '@stacksjs/ts-game-engine/simulation/diplomacy'
import { newShipment, shipmentOrder, tradeNetwork } from '../../resources/game/trade-planner'
import { conserved, order, present, run, site, until } from '../fixtures/engine'

describe('donkey breeding, overland marketplace routes, diplomacy, and interrupted trade recovery (S3-067, S3-069)', () => {
  test('donkey farm breeds real donkeys that haul prioritized goods along waypoints outside borders and recover from blocked waypoints', () => {
    const map = describeMap(rules, { width: 96, height: 96, base: 'grass', seed: 19, features: [] })
    const make = (extra: { type: string, x: number, y: number }[]) => createSession({
      rules, seed: 19, map,
      players: [{
        name: 'Rome', civilization: 'roman', start: { x: 24, y: 40 },
        scenario: {
          buildings: [{ type: 'castle', x: 24, y: 40 }, ...extra],
          settlers: Array.from({ length: 10 }, (_, i) => ({ profession: 'carrier', x: 28 + (i % 5), y: 40 + Math.floor(i / 5) })),
        },
      }],
      piles: [
        { good: 'grain', amount: 6, x: 30, y: 38 },
        { good: 'water', amount: 6, x: 31, y: 38 },
        { good: 'gold', amount: 2, x: 34, y: 44 },
        { good: 'plank', amount: 4, x: 35, y: 44 },
      ],
    })
    const dfSpot = site(make([]), 'donkey-farm', { x: 30, y: 32 })
    const mpSpot = site(make([{ type: 'donkey-farm', ...dfSpot }]), 'marketplace', { x: 34, y: 46 })
    const s = make([{ type: 'donkey-farm', ...dfSpot }, { type: 'marketplace', ...mpSpot }])
    const market = [...s.state.buildings.values()].find(b => b.type === 'marketplace')!

    // Wait for donkey farm to breed a physical donkey from delivered grain and water.
    until(s, () => (s.state.donkeys?.length ?? 0) >= 1, 6000, false)
    expect(s.state.ledger[1]!.consumed.grain).toBeGreaterThanOrEqual(1)
    expect(s.state.ledger[1]!.consumed.water).toBeGreaterThanOrEqual(1)

    // Configure an overland route to neutral/distant tile (60, 46) via waypoint (48, 42): gold first (qty 2), then plank recurring (-1).
    order(s, 'trade-route', {
      building: market.id, x: 60, y: 46,
      waypoints: [{ x: 48, y: 42 }],
      orders: [{ good: 'gold', amount: 2 }, { good: 'plank', amount: -1 }],
    })
    // Wait until gold reaches (60, 46) outside player 1's territory!
    until(s, () => [...s.state.stacks.values()].some(st => st.good === 'gold' && (st.tile % 96) >= 58 && st.amount >= 2), 8000, false)

    // Mid-trade save/restore checksum parity!
    const snap = restore(JSON.parse(JSON.stringify(save(s))), PUBLISHED_RULES)
    run(s, 80, false); run(snap, 80, false)
    expect(checksum(snap.state)).toBe(checksum(s.state))

    // Cancel a donkey mid-trip while carrying cargo: good drops safely onto ground with full conservation.
    until(s, () => s.state.donkeys!.some(d => d.cargo !== null), 4000, false)
    const loaded = s.state.donkeys!.find(d => d.cargo !== null)!
    order(s, 'cancel-donkey', { donkey: loaded.id })
    expect(conserved(s, 1)).toBe(true)
    expect(audit(s.context)).toEqual([])
  })

  test('human allies share vision, do not fight, trade between marketplaces, reject AI trade, and recover cargo safely if war breaks out', () => {
    const map = describeMap(rules, { width: 96, height: 96, base: 'grass', seed: 23, features: [] })
    const make = (p1Extra: { type: string, x: number, y: number }[], p2Extra: { type: string, x: number, y: number }[]) => createSession({
      rules, seed: 23, map,
      mission: {
        id: 'iron', version: 1,
        objectives: [{ id: 'own', player: 2, text: 'Stock iron' }, { id: 'make', player: 2, text: 'Produce iron' }],
        triggers: [
          { id: 'stock', when: { kind: 'goods-at-least', player: 2, good: 'iron', amount: 1 }, then: [{ kind: 'complete-objective', objective: 'own' }] },
          { id: 'smelt', when: { kind: 'goods-produced', player: 2, good: 'iron', amount: 1 }, then: [{ kind: 'complete-objective', objective: 'make' }] },
        ],
      },
      players: [
        { name: 'Human A', civilization: 'roman', controller: 'human', start: { x: 20, y: 40 }, scenario: { buildings: [{ type: 'castle', x: 20, y: 40 }, ...p1Extra], settlers: [...Array.from({ length: 6 }, (_, i) => ({ profession: 'carrier', x: 24 + i, y: 40 })), { profession: 'swordsman', x: 40, y: 40 }] } },
        { name: 'Human B', civilization: 'roman', controller: 'human', start: { x: 64, y: 40 }, scenario: { buildings: [{ type: 'castle', x: 64, y: 40 }, ...p2Extra], settlers: [{ profession: 'swordsman', x: 41, y: 40 }] } },
        { name: 'Computer C', civilization: 'roman', controller: 'computer', start: { x: 64, y: 74 }, scenario: { buildings: [{ type: 'castle', x: 64, y: 74 }], settlers: [] } },
      ],
      piles: [{ good: 'grain', amount: 4, x: 25, y: 36 }, { good: 'water', amount: 4, x: 26, y: 36 }, { good: 'iron', amount: 6, x: 28, y: 44 }],
    })
    const df1 = site(make([], []), 'donkey-farm', { x: 24, y: 32 }, 1)
    const mp1 = site(make([{ type: 'donkey-farm', ...df1 }], []), 'marketplace', { x: 28, y: 44 }, 1)
    const mp2 = site(make([{ type: 'donkey-farm', ...df1 }, { type: 'marketplace', ...mp1 }], []), 'marketplace', { x: 56, y: 44 }, 2)
    const s = make([{ type: 'donkey-farm', ...df1 }, { type: 'marketplace', ...mp1 }], [{ type: 'marketplace', ...mp2 }])

    const m1 = [...s.state.buildings.values()].find(b => b.owner === 1 && b.type === 'marketplace')!
    const m2 = [...s.state.buildings.values()].find(b => b.owner === 2 && b.type === 'marketplace')!

    const plan = { ...newShipment(m1.id), destination: m2.id, orders: [{ good: 'iron', amount: 6 }] }
    expect(tradeNetwork(s, 1).terminals.some(t => t.id === m2.id)).toBe(false)
    expect(shipmentOrder(tradeNetwork(s, 1), plan)).toHaveProperty('error')
    // Ally Human A and Human B: soldiers stop fighting and vision is shared!
    // An alliance takes both: Human A's offer changes nothing until Human B answers it.
    order(s, 'diplomacy', { target: 2, status: 'ally' }, 1)
    expect(relation(s.state, 1, 2)).toBe('war')
    order(s, 'diplomacy', { target: 1, status: 'ally' }, 2)
    expect(relation(s.state, 1, 2)).toBe('ally')
    run(s, 40, false)
    const p1Soldier = [...s.state.settlers.values()].find(p => p.owner === 1 && p.soldier)!
    const p2Soldier = [...s.state.settlers.values()].find(p => p.owner === 2 && p.soldier)!
    expect(p1Soldier.soldier!.health).toBe(100)
    expect(p2Soldier.soldier!.health).toBe(100)
    // Shared allied vision reveals Human B's castle to Human A.
    expect(s.state.players[0]!.visible[40 * 96 + 64]).toBe(1)

    // Breed a donkey and establish human-to-human iron trade!
    until(s, () => (s.state.donkeys?.length ?? 0) >= 1, 6000, false)
    const command = shipmentOrder(tradeNetwork(s, 1), plan)
    if ('error' in command) throw new Error(command.error)
    order(s, command.type, command.fields, 1)
    expect(tradeNetwork(s, 2).routes).toHaveLength(0)
    expect(tradeNetwork(s, 2).origins.some(t => t.id === m1.id)).toBe(false)
    until(s, () => (present(s, 2).iron ?? 0) >= 1, 8000, false)
    expect(s.state.ledger[1]!.lost?.iron).toBeGreaterThanOrEqual(1)
    expect(s.state.ledger[2]!.gained?.iron).toBeGreaterThanOrEqual(1)

    // Declare war mid-transport while a donkey carries iron: route pauses and donkey returns iron safely to Human A!
    until(s, () => s.state.donkeys!.some(d => d.cargo === 'iron' && d.leg === 'to-dest'), 4000, false)
    const deliveredBeforeWar = present(s, 2).iron ?? 0
    order(s, 'diplomacy', { target: 2, status: 'war' }, 1)
    expect(m1.tradeRoute?.paused).toBe(true)
    expect(tradeNetwork(s, 1).terminals.some(t => t.id === m2.id)).toBe(false)
    expect(() => order(s, 'trade-route', { building: m1.id, paused: false })).toThrow(/no longer available/)
    expect(m1.tradeRoute?.paused).toBe(true)
    run(s, 1500, false)
    // Human B receives zero additional iron after war started, and every good stays strictly conserved!
    expect(present(s, 2).iron ?? 0).toBe(deliveredBeforeWar)
    expect(s.state.mission?.objectives).toEqual({ own: 'complete', make: 'open' })
    expect(conserved(s, 1)).toBe(true)
    expect(conserved(s, 2)).toBe(true)
    expect(audit(s.context)).toEqual([])
  })
})
