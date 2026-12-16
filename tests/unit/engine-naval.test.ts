import { describe, expect, test } from 'bun:test'
import { audit, checksum, createSession, describeMap, PUBLISHED_RULES, restore, ROMAN_ENGINEERING as rules, save } from '../../resources/game/engine'
import { indexOf } from '../../resources/game/engine/geometry'
import { conserved, order, run, site, until } from '../fixtures/engine'

/** Two grass islands separated by a wide sea channel (x = 40..54), plus an isolated inland pond. */
function archipelago() {
  const map = describeMap(rules, { width: 96, height: 96, base: 'grass', seed: 13, features: [] })
  const water = rules.terrain.findIndex(t => t.id === 'water')
  // Sea strait across x = 40..54 for all y.
  for (let y = 0; y < 96; y++) for (let x = 40; x <= 54; x++) map.terrain[y * 96 + x] = water
  // Isolated inland pond at (12, 12), disconnected from the sea.
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) map.terrain[(12 + dy) * 96 + (12 + dx)] = water
  return map
}

describe('shipyards, coastal placement, ferries, colonies, and sea cargo (S3-065, S3-066, S3-068)', () => {
  test('rejects inland shipyard/harbor placement, builds ferry & cargo ship from delivered materials, and refuses disconnected water', () => {
    const map = archipelago()
    const carriers = Array.from({ length: 12 }, (_, i) => ({ profession: 'carrier', x: 26 + (i % 6), y: 42 + Math.floor(i / 6) }))
    const make = (extra: { type: string, x: number, y: number }[]) => createSession({
      rules, seed: 13, map,
      players: [{ name: 'Rome', civilization: 'roman', start: { x: 24, y: 44 }, scenario: { buildings: [{ type: 'castle', x: 24, y: 44 }, ...extra], settlers: carriers } }],
      piles: [{ good: 'plank', amount: 8, x: 28, y: 40 }, { good: 'plank', amount: 6, x: 29, y: 40 }, { good: 'iron', amount: 6, x: 30, y: 40 }],
    })
    // Inland placement (far from water) is rejected cleanly.
    const probe = make([])
    expect(probe.placement(1, 'shipyard', 18, 44)).toContain('coast')
    expect(probe.placement(1, 'harbor', 18, 44)).toContain('coast')

    // Coastal placement beside x=40 sea succeeds.
    const yardSpot = site(probe, 'shipyard', { x: 34, y: 44 })
    const s = make([{ type: 'shipyard', ...yardSpot }])
    const yard = [...s.state.buildings.values()].find(b => b.type === 'shipyard')!

    order(s, 'build-ship', { building: yard.id, kind: 'ferry' })
    order(s, 'build-ship', { building: yard.id, kind: 'cargo' })
    until(s, () => (s.state.ships?.length ?? 0) === 2, 8000, false)

    const ferry = s.state.ships!.find(sh => sh.kind === 'ferry')!
    const cargo = s.state.ships!.find(sh => sh.kind === 'cargo')!
    expect(s.state.ledger[1]!.consumed.plank).toBe(10)
    expect(s.state.ledger[1]!.consumed.iron).toBe(4)

    // Disconnected inland pond is refused.
    s.enqueue({ tick: s.state.tick, player: 1, seq: 800, type: 'move-ship', ship: ferry.id, x: 12, y: 12 })
    s.advance(1)
    expect(s.state.results.find(r => r.seq === 800)?.ok).toBe(false)

    // Connected sea navigation works across the strait.
    order(s, 'move-ship', { ship: cargo.id, x: 52, y: 44 })
    until(s, () => cargo.x === 52 && cargo.y === 44, 2000, false)
    expect(conserved(s, 1)).toBe(true)
    expect(audit(s.context)).toEqual([])
  })

  test('ferry embarks pioneers and carriers, crosses sea, disembarks onto distant island, and establishes a real colony with mid-voyage save parity', () => {
    const map = archipelago()
    const make = (extra: { type: string, x: number, y: number }[]) => createSession({
      rules, seed: 14, map,
      players: [{
        name: 'Rome', civilization: 'roman', start: { x: 24, y: 44 },
        scenario: {
          buildings: [{ type: 'castle', x: 24, y: 44 }, ...extra],
          settlers: [
            ...Array.from({ length: 8 }, (_, i) => ({ profession: 'carrier', x: 28 + (i % 4), y: 44 + Math.floor(i / 4) })),
            { profession: 'pioneer', x: 38, y: 44 },
            { profession: 'pioneer', x: 38, y: 45 },
            { profession: 'swordsman', x: 38, y: 46 },
          ],
        },
      }],
      piles: [{ good: 'plank', amount: 6, x: 30, y: 40 }, { good: 'iron', amount: 4, x: 31, y: 40 }],
    })
    const yardSpot = site(make([]), 'shipyard', { x: 34, y: 44 })
    const s = make([{ type: 'shipyard', ...yardSpot }])
    const yard = [...s.state.buildings.values()].find(b => b.type === 'shipyard')!
    const swordsman = [...s.state.settlers.values()].find(p => p.profession === 'swordsman')!
    order(s, 'move-soldiers', { soldiers: [swordsman.id], x: 38, y: 46 })

    order(s, 'build-ship', { building: yard.id, kind: 'ferry' })
    until(s, () => (s.state.ships?.length ?? 0) === 1, 6000, false)
    const ferry = s.state.ships![0]!

    // Sail ferry right beside west shore (x=40, y=45) and embark the 2 pioneers + 1 swordsman.
    order(s, 'move-ship', { ship: ferry.id, x: 40, y: 45 })
    until(s, () => ferry.x === 40 && ferry.y === 45, 2000, false)

    const party = [...s.state.settlers.values()].filter(p => p.profession === 'pioneer' || p.profession === 'swordsman').map(p => p.id)
    expect(party.length).toBe(3)
    order(s, 'embark-ship', { ship: ferry.id, settlers: party })
    expect(ferry.passengers.length).toBe(3)
    expect(audit(s.context)).toEqual([])

    // Sail across sea to east island shore (x=54, y=45), checking mid-voyage save/restore determinism.
    order(s, 'move-ship', { ship: ferry.id, x: 54, y: 45 })
    run(s, 50, false)
    const snap = restore(JSON.parse(JSON.stringify(save(s))), PUBLISHED_RULES)
    run(s, 40, false); run(snap, 40, false)
    expect(checksum(snap.state)).toBe(checksum(s.state))

    until(s, () => ferry.x === 54 && ferry.y === 45, 2000, false)
    order(s, 'disembark-ship', { ship: ferry.id, x: 56, y: 45 })
    expect(ferry.passengers.length).toBe(0)
    expect(party.every(id => s.state.settlers.get(id)!.x >= 55)).toBe(true)

    // Pioneers claim neutral land on the new island!
    const islandBefore = s.state.map.owner[indexOf(s.state.map, 58, 45)]
    expect(islandBefore).toBe(0)
    order(s, 'specialists', { profession: 'pioneer', x: 58, y: 45, count: 2 })
    until(s, () => s.state.map.owner[indexOf(s.state.map, 58, 45)] === 1, 3000, false)
    expect(conserved(s, 1)).toBe(true)
    expect(audit(s.context)).toEqual([])
  })

  test('cargo ship hauls physical goods between inter-island harbors and accounts for cargo loss if sunk', () => {
    const map = archipelago()
    const make = (extra: { type: string, x: number, y: number }[]) => createSession({
      rules, seed: 15, map,
      players: [{
        name: 'Rome', civilization: 'roman', start: { x: 24, y: 44 },
        scenario: {
          buildings: [{ type: 'castle', x: 24, y: 44 }, { type: 'small-tower', x: 66, y: 44 }, ...extra],
          settlers: Array.from({ length: 8 }, (_, i) => ({ profession: 'carrier', x: 28 + (i % 4), y: 44 + Math.floor(i / 4) })),
        },
      }],
      piles: [
        { good: 'plank', amount: 8, x: 30, y: 40 },
        { good: 'iron', amount: 4, x: 31, y: 40 },
        { good: 'stone', amount: 6, x: 35, y: 36 },
      ],
    })
    const ySpot = site(make([]), 'shipyard', { x: 34, y: 50 })
    const h1Spot = site(make([{ type: 'shipyard', ...ySpot }]), 'harbor', { x: 34, y: 36 })
    const h2Spot = site(make([{ type: 'shipyard', ...ySpot }, { type: 'harbor', ...h1Spot }]), 'harbor', { x: 60, y: 44 })
    const s = make([{ type: 'shipyard', ...ySpot }, { type: 'harbor', ...h1Spot }, { type: 'harbor', ...h2Spot }])
    const yard = [...s.state.buildings.values()].find(b => b.type === 'shipyard')!
    const [westHarbor, eastHarbor] = [...s.state.buildings.values()].filter(b => b.type === 'harbor').sort((a, b) => a.x - b.x)

    order(s, 'build-ship', { building: yard.id, kind: 'cargo' })
    until(s, () => (s.state.ships?.length ?? 0) === 1, 6000, false)
    const ship = s.state.ships![0]!

    // Ship 4 stone to the east island colony.
    order(s, 'sea-route', { ship: ship.id, fromHarbor: westHarbor!.id, toHarbor: eastHarbor!.id, orders: [{ good: 'stone', amount: 4 }] })
    until(s, () => [...s.state.stacks.values()].some(st => st.good === 'stone' && (st.tile % 96) >= 55 && st.amount >= 4), 6000, false)
    expect(conserved(s, 1)).toBe(true)
    expect(audit(s.context)).toEqual([])

    // Start a second shipment and sink the loaded ship mid-voyage: destroyed cargo is recorded cleanly.
    order(s, 'sea-route', { ship: ship.id, fromHarbor: westHarbor!.id, toHarbor: eastHarbor!.id, orders: [{ good: 'stone', amount: 2 }] })
    until(s, () => ship.cargo.length === 2, 3000, false)
    order(s, 'sink-ship', { ship: ship.id })
    expect(s.state.ships!.length).toBe(0)
    expect(s.state.ledger[1]!.destroyed.stone).toBe(2)
    expect(conserved(s, 1)).toBe(true)
    expect(audit(s.context)).toEqual([])
  })
})
