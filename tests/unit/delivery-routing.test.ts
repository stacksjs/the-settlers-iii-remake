import { expect, test } from 'bun:test'
import { audit, createSession, describeMap, PUBLISHED_RULES, record, ROMAN_ENGINEERING, verify } from '@stacksjs/ts-game-engine/simulation'
import { workplaces } from '../../resources/game/workplace'
import { conserved, place } from '../fixtures/engine'

// Both banks are inside the castle border. Workers cannot walk across the channel.
function divided(noLocalCarrier = false, noLocalStock = false, rules = ROMAN_ENGINEERING) {
  const map = describeMap(rules, { width: 96, height: 96, base: 'grass', features: [] })
  const water = rules.terrain.findIndex(t => t.id === 'water')
  for (let y = 0; y < 96; y++) map.terrain[y * 96 + 46] = water
  const s = createSession({
    rules, map, seed: 11,
    players: [{ name: 'Rome', civilization: 'roman', start: { x: 40, y: 40 }, scenario: {
      buildings: [{ type: 'castle', x: 40, y: 40 }, { type: 'sawmill', x: 53, y: 42 }],
      settlers: [{ profession: 'carrier', x: 45, y: 51 }, ...(noLocalCarrier ? [] : [{ profession: 'carrier', x: 59, y: 48 }])],
    } }],
    piles: [{ x: 45, y: 39, good: 'stone', amount: 3 }, { x: 45, y: 38, good: 'plank', amount: 3 },
      ...(noLocalCarrier ? [{ x: 48, y: 40, good: 'stone', amount: 3 }, { x: 48, y: 41, good: 'plank', amount: 3 }] : []),
      { x: 45, y: 42, good: 'log', amount: 1 }, ...(noLocalStock ? [] : [{ x: 47, y: 57, good: 'log', amount: 1 }])],
  })
  expect(s.skipped).toEqual({})
  return s
}

test('a mill skips inaccessible logs and a closer mainland carrier, then receives its local delivery', () => {
  const s = divided()
  try {
    const tape = record(s)
    tape.advance(8)
    const { jobs, stacks, settlers } = s.state
    const delivery = [...jobs.values()].find(j => j.kind === 'deliver')!
    expect(delivery?.kind).toBe('deliver')
    if (delivery.kind !== 'deliver') throw new Error('No delivery')
    expect(stacks.get(delivery.source)!.tile % 96).toBe(47)
    expect(settlers.get(delivery.carrier)!.x).toBeGreaterThan(46)
    expect(stacks.get(delivery.target)!.amount).toBe(0)
    tape.advance(700)
    expect(stacks.get(delivery.target)!.amount).toBe(1)
    expect([...stacks.values()].find(p => p.good === 'log' && p.tile % 96 === 45)?.amount).toBe(1)
    expect(verify(tape.replay(), PUBLISHED_RULES)).toMatchObject({ ok: true, checksum: s.checksum() })
    expect(audit(s.context)).toEqual([])
    expect(conserved(s)).toBe(true)
  }
  finally { s.dispose() }
})

test('a disconnected request never reserves goods, issues phantom jobs or inflates distribution totals', () => {
  for (const noCarrier of [false, true]) {
    const s = divided(noCarrier, !noCarrier)
    try {
      s.advance(8)
      const id = s.state.nextId
      s.advance(500)
      expect(s.state.nextId).toBe(id)
      expect(s.state.players[0]!.delivered?.log?.sawmill ?? 0).toBe(0)
      expect([...s.state.stacks.values()].every(p => !p.reservedIn && !p.reservedOut)).toBe(true)
      expect(audit(s.context)).toEqual([])
    }
    finally { s.dispose() }
  }
})

test('island sites distinguish distant stock from a missing local carrier without reserving anything', () => {
  for (const noCarrier of [false, true]) {
    const s = divided(noCarrier, !noCarrier)
    try {
      const id = place(s, 'woodcutter', { x: 53, y: 31 })
      expect(s.state.buildings.get(id)!.x).toBeGreaterThan(46)
      s.advance(60)
      const before = s.checksum()
      const { detail, needs } = workplaces(s, 1, id)
      expect(detail?.status).toMatch(noCarrier ? /No local carrier/ : /No land route/)
      expect(needs.find(n => n.id === id)?.status).toBe(detail?.status)
      expect(s.checksum()).toBe(before)
    }
    finally { s.dispose() }
  }
})

test('a pioneer reconnects separated markets without stale route failures after a checkpoint', () => {
  const rules = ROMAN_ENGINEERING
  const map = describeMap(rules, { width: 112, height: 112, seed: 8, base: 'grass', features: [] })
  const s = createSession({
    rules, map, seed: 1,
    players: [{ name: 'Rome', civilization: 'roman', start: { x: 26, y: 46 }, scenario: {
      buildings: [{ type: 'castle', x: 26, y: 46 }, { type: 'castle', x: 76, y: 46 }, { type: 'sawmill', x: 63, y: 46 }],
      settlers: [{ profession: 'carrier', x: 57, y: 48 }, { profession: 'pioneer', x: 51, y: 46 }],
    } }],
    piles: [{ x: 45, y: 43, good: 'log', amount: 1 }],
  })
  try {
    expect(s.skipped).toEqual({})
    s.advance(100)
    expect(s.state.jobs.size).toBe(0)
    const crossing = 46 * 112 + 51
    expect(s.state.map.owner[crossing]).toBe(0)
    const tape = record(s)
    expect(tape.enqueue({ type: 'specialists', profession: 'pioneer', count: 1, x: 51, y: 46, player: 1, tick: s.state.tick, seq: 1 })).toBeNull()
    tape.advance(1000)
    expect(s.state.map.owner[crossing]).toBe(1)
    expect([...s.state.stacks.values()].some(p => p.role === 'input' && p.good === 'log' && p.amount === 1)).toBe(true)
    expect(verify(tape.replay(), PUBLISHED_RULES)).toMatchObject({ ok: true, checksum: s.checksum() })
    expect(audit(s.context)).toEqual([])
    expect(conserved(s)).toBe(true)
  }
  finally { s.dispose() }
})

test('the previous profile retains distance-only matching for old replays', () => {
  const rules = PUBLISHED_RULES.find(p => p.id === 'roman-engineering' && p.version === '0.30.0')!
  const s = divided(false, false, rules)
  try {
    const tape = record(s)
    tape.advance(8)
    const job = [...s.state.jobs.values()].find(j => j.kind === 'deliver')!
    expect(s.state.stacks.get(job.source)?.tile! % 96).toBe(45)
    expect(verify(tape.replay(), PUBLISHED_RULES)).toMatchObject({ ok: true, checksum: s.checksum() })
  }
  finally { s.dispose() }
})
