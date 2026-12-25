import { expect, test } from 'bun:test'
import { audit, createSession, describeMap, economicAI, GOLD_ENGINEERING as rules, observe, PUBLISHED_RULES, record, restore, save, stepAI, verify } from '../../resources/game/engine'
import { createFullAI } from '../../resources/game/engine/ai-advanced'
import { RACES } from '../../resources/game/engine/faction-names'
import { conserved, order, until } from '../fixtures/engine'
import { fieldHospital } from '../fixtures/field-hospital'

function retreat(island = false) {
  const patrol = fieldHospital({ island })
  const { s, soldier } = patrol
  // The patrol reveals the gap on its own return, still outside automatic treatment.
  order(s, 'move-soldiers', { soldiers: [soldier.id], x: 45, y: 55, mode: 'forced' })
  s.advance(33)
  expect(soldier.soldier?.treatment).toBeUndefined()
  return patrol
}

test('a computer patrol uses a staffed hut and finishes treatment across a save and replay', () => {
  const { s, soldier, hut } = retreat()
  const ai = createFullAI(1, { difficulty: 'hard' })
  const tape = record(s)
  const orders = ai.decide(observe(s, 1))
  expect(orders).toContainEqual({ type: 'seek-healing', soldier: soldier.id })
  expect(orders.some(o => o.type === 'move-soldiers')).toBe(false)
  let seq = 100
  for (const command of orders) expect(tape.enqueue({ ...command, player: 1, tick: s.state.tick, seq: seq++ })).toBeNull()
  tape.advance(16)
  expect(soldier.soldier?.treatment).toBe(hut.id)
  const copy = restore(save(s), PUBLISHED_RULES)
  try {
    const resumed = createFullAI(1, { difficulty: 'hard' })
    for (let tick = 0; tick < 3; tick++) {
      const decisions = ai.decide(observe(s, 1))
      expect(resumed.decide(observe(copy, 1))).toEqual(decisions)
      expect(decisions.some(o => o.type === 'seek-healing')).toBe(false)
      for (const command of decisions) {
        const issued = { ...command, player: 1, tick: s.state.tick, seq: seq++ }
        expect(tape.enqueue(issued)).toBeNull()
        expect(copy.enqueue(issued)).toBeNull()
      }
      tape.advance(ai.interval)
      copy.advance(ai.interval)
    }
    expect(s.state.events.filter(e => e.type === 'healed').map(e => e.entity)).toEqual([soldier.id])
    expect(soldier.soldier?.health).toBe(100)
    expect(copy.checksum()).toBe(s.checksum())
    expect(verify(tape.replay(), PUBLISHED_RULES)).toMatchObject({ ok: true, checksum: s.checksum() })
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose(); copy.dispose() }
})

test('scouting leaves a patient alone until healed, then the soldier returns to duty', () => {
  const { s, soldier } = fieldHospital()
  const ai = economicAI(1, { military: { attackAt: 1, scoutEvery: 1 } })
  order(s, 'seek-healing', { soldier: soldier.id })
  s.advance(20)
  expect(ai.decide(observe(s, 1)).some(o => o.type === 'move-soldiers')).toBe(false)
  s.advance(250)
  expect(ai.decide(observe(s, 1)).find(o => o.type === 'move-soldiers')?.soldiers).toEqual([soldier.id])
  s.dispose()
})

test.each(['unexplored', 'water', 'suspended'])('a patrol with a %s obstacle waits for a known, usable hut', (obstacle) => {
  const { s, hut, soldier } = obstacle === 'unexplored' ? fieldHospital() : retreat(obstacle === 'water')
  try {
    if (obstacle === 'suspended') order(s, 'suspend', { building: hut.id, suspended: true })
    const o = observe(s, 1)
    expect(o.reachable(soldier.id).has(28 + 55 * 96)).toBe(obstacle === 'suspended')
    expect(o.clinic?.huts[0]?.staffed).toBe(obstacle !== 'suspended')
    expect(createFullAI(1).decide(o).some(order => order.type === 'seek-healing')).toBe(false)
  }
  finally { s.dispose() }
})

test('a patrol holds the line with a light wound, then retreats under fire before the next blow', () => {
  const { s, soldier, rival, hut } = retreat()
  const ai = createFullAI(1)
  try {
    order(s, 'move-soldiers', { soldiers: [rival.id], x: 45, y: 55 }, 2)
    until(s, () => soldier.soldier!.health === 85, 240)
    expect(ai.decide(observe(s, 1)).some(o => o.type === 'seek-healing')).toBe(false)
    until(s, () => soldier.soldier!.health === 30, 300)
    const orders = ai.decide(observe(s, 1))
    expect(orders).toEqual([{ type: 'seek-healing', soldier: soldier.id }])
    order(s, orders[0]!.type, orders[0]!)
    expect(soldier.soldier?.treatment).toBe(hut.id)
    until(s, () => soldier.soldier!.health < 30, 40)
    expect(ai.decide(observe(s, 1)).some(o => o.type === 'move-soldiers')).toBe(false)
    until(s, () => soldier.soldier!.health === 100, 250)
    expect(soldier.soldier?.treatment).toBeUndefined()
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
})

function clinicTown(civilization: string, planks = 32) {
  const map = describeMap(rules, { width: 96, height: 96, seed: 47, base: 'grass', features: [] })
  const piles = Object.entries({ plank: planks, stone: 24 }).flatMap(([good, amount], row) =>
    Array.from({ length: Math.ceil(amount / 8) }, (_, col) => ({ good, amount: Math.min(8, amount - col * 8), x: 30 + col, y: 22 + row })))
  const s = createSession({ rules, seed: 47, map, piles, players: [
    { name: 'West', civilization, controller: 'computer', start: { x: 24, y: 24 }, scenario: {
      buildings: [{ type: 'castle', x: 24, y: 24 }],
      settlers: [
        ...Array.from({ length: 22 }, (_, i) => ({ profession: 'carrier', x: 25 + i % 6, y: 31 + Math.floor(i / 6) })),
        { profession: 'builder', x: 26, y: 36 }, { profession: 'digger', x: 27, y: 36 },
        { profession: 'swordsman', x: 48, y: 35 }, { profession: 'pikeman', x: 23, y: 30 },
      ],
    } },
    { name: 'East', civilization: 'roman', start: { x: 82, y: 55 }, scenario: {
      buildings: [{ type: 'castle', x: 82, y: 55 }], settlers: [{ profession: 'swordsman', x: 49, y: 35 }],
    } },
  ] })
  expect(s.skipped).toEqual({})
  const soldier = s.view(1).settlers.find(p => p.owner === 1 && p.profession === 'swordsman')!
  const rival = s.view(2).settlers.find(p => p.owner === 2)!
  for (const p of [soldier, rival]) {
    expect(s.enqueue({ type: 'move-soldiers', tick: 0, seq: 25, player: p.owner, soldiers: [p.id], x: p.x, y: p.y })).toBeNull()
  }
  until(s, () => s.state.settlers.get(soldier.id)!.soldier!.health < soldier.health!, 100)
  order(s, 'move-soldiers', { soldiers: [rival.id], x: 80, y: 55, mode: 'forced' }, 2)
  order(s, 'move-soldiers', { soldiers: [soldier.id], x: 40, y: 35, mode: 'forced' })
  s.advance(120 - s.state.tick)
  return { s, soldier }
}

test.each([...RACES])('%s builds and staffs a hut for a returning casualty without abandoning the castle', (race) => {
  const { s, soldier } = clinicTown(race)
  const ai = createFullAI(1)
  const seq = { next: 100 }
  try {
    stepAI(s, ai, seq)
    expect(s.state.pending.some(o => o.type === 'build' && o.building === 'healers-hut')).toBe(true)
    for (let i = 0; i < 12 && !s.state.events.some(e => e.type === 'healed'); i++) {
      if (i) stepAI(s, ai, seq)
      s.advance(ai.interval)
    }
    const view = s.view(1)
    expect(view.buildings.filter(b => b.type === 'healers-hut')).toHaveLength(1)
    expect(view.buildings.find(b => b.type === 'castle')?.garrison).toBe(1)
    expect(view.settlers.some(p => p.profession === 'healer' && !!p.inside)).toBe(true)
    expect(s.state.events.filter(e => e.type === 'healed').map(e => e.entity)).toEqual([soldier.id])
    expect(s.state.results.filter(r => r.player === 1 && !r.ok)).toEqual([])
    expect(conserved(s)).toBe(true)
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
})

test('treatment does not take the town’s remaining timber reserve', () => {
  const { s } = clinicTown('roman', 10)
  expect(createFullAI(1).decide(observe(s, 1)).some(o => o.building === 'healers-hut')).toBe(false)
  s.dispose()
})
