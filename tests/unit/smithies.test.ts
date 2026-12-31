import { expect, test } from 'bun:test'
import { AMAZON_ENGINEERING, ASIAN_ENGINEERING, audit, checksum, EGYPTIAN_ENGINEERING, GOLD_ENGINEERING, ROMAN_ENGINEERING, PUBLISHED_RULES, record, restore, save, verify } from '@stacksjs/ts-game-engine/simulation'
import { snapshot } from '../../resources/game/controller'
import { order } from '../fixtures/engine'
import { smithies } from '../fixtures/smithies'

const legacy = PUBLISHED_RULES.find(r => r.id === 'gold-engineering' && r.version === '0.12.0')!

test('parallel staffed smithies honor both rotations across a mid-cycle save', () => {
  const s = smithies()
  expect(s.skipped).toEqual({})
  s.advance(140)
  expect([...s.state.buildings.values()].filter(b => b.cycle > 0 && b.worker)).toHaveLength(2)
  const resumed = restore(JSON.parse(JSON.stringify(save(s))), PUBLISHED_RULES)
  s.advance(840)
  resumed.advance(840)
  expect(s.state.ledger[1]!.produced).toEqual({ axe: 4, saw: 4, sword: 4, spear: 4 })
  expect(s.state.ledger[1]!.consumed).toMatchObject({ iron: 16, coal: 16 })
  expect(checksum(resumed.state)).toBe(checksum(s.state))
  expect(audit(resumed.context)).toEqual([])
  s.dispose()
  resumed.dispose()
}, 30000)

for (const rules of [ROMAN_ENGINEERING, EGYPTIAN_ENGINEERING, ASIAN_ENGINEERING, AMAZON_ENGINEERING]) {
  test(`${rules.id} produces tools and weapons independently`, () => {
    const s = smithies(rules, true, rules.id.split('-')[0])
    s.advance(1120)
    expect(s.state.ledger[1]!.produced).toEqual({ axe: 4, saw: 4, sword: 4, spear: 4 })
    expect(audit(s.context)).toEqual([])
    s.dispose()
  }, 15000)
}

test('published Gold 0.12 games keep the original interleaved rotation', () => {
  const s = smithies(legacy)
  const run = record(s)
  run.advance(980)
  expect(s.state.ledger[1]!.produced).toEqual({ axe: 8, spear: 8 })
  expect(verify(run.replay(), PUBLISHED_RULES).ok).toBe(true)
  s.dispose()
}, 30000)

test('unfunded urgent batches can be reprioritized or cancelled without consuming supplies', () => {
  const s = smithies(GOLD_ENGINEERING, false)
  const q = () => s.state.players[0]!.settings.urgentTools
  order(s, 'urgent-tool', { tool: 'shovel', count: 2 })
  order(s, 'urgent-tool', { tool: 'bow' })
  order(s, 'urgent-tool', { tool: 'pickaxe' })
  s.advance(500)
  expect(q()).toEqual(['shovel', 'shovel', 'bow', 'pickaxe'])
  const expected = [...q()]
  order(s, 'change-craft', { expected, index: 3, action: 'first' })
  expect(q()).toEqual(['pickaxe', 'shovel', 'shovel', 'bow'])
  expect(() => order(s, 'change-craft', { expected, index: 0, action: 'cancel' })).toThrow(/changed/)
  order(s, 'change-craft', { expected: [...q()], index: 1, action: 'cancel' })
  expect(q()).toEqual(['pickaxe', 'shovel', 'bow'])
  expect(s.state.ledger[1]?.consumed.iron ?? 0).toBe(0)
  expect(s.state.ledger[1]?.produced ?? {}).toEqual({})
  expect(audit(s.context)).toEqual([])
  s.dispose()
})

test('an idle rotation reports disabled weights and urgent work still starts with zero weight', () => {
  const s = smithies()
  order(s, 'settings', { settings: { toolWeights: { axe: 0, saw: 0 } } })
  s.advance(200)
  const panel = () => snapshot(s, null, '', 1).forge
  expect(panel().shops.find(b => b.type === 'toolsmith')?.status).toBe('All weights are zero')
  order(s, 'urgent-tool', { tool: 'pickaxe', count: 2 })
  expect(panel().shops.find(b => b.type === 'toolsmith')?.active).toBe('pickaxe')
  expect(panel().orders.map(o => o.good)).toEqual(['pickaxe'])
  s.advance(200)
  expect(s.state.ledger[1]?.produced.pickaxe).toBe(2)
  expect(panel().orders).toEqual([])
  expect(panel().shops.find(b => b.type === 'toolsmith')?.status).toBe('All weights are zero')
  s.dispose()
})

test('queue edits, batches and normal work replay exactly', () => {
  const s = smithies()
  const run = record(s)
  const commands = [
    { type: 'urgent-tool', tool: 'shovel', count: 2 },
    { type: 'urgent-tool', tool: 'hammer' },
    { type: 'change-craft', action: 'first', index: 2, expected: ['shovel', 'shovel', 'hammer'] },
    { type: 'change-craft', action: 'cancel', index: 2, expected: ['hammer', 'shovel', 'shovel'] },
  ]
  commands.forEach((command, seq) => expect(run.enqueue({ ...command, seq, tick: 0, player: 1 })).toBeNull())
  run.advance(140)
  const panel = snapshot(s, null, '', 1).forge
  expect(panel.orders.map(o => o.good)).toEqual(['shovel'])
  expect(panel.shops.find(b => b.type === 'toolsmith')?.active).toBe('hammer')
  run.advance(420)
  expect(s.state.ledger[1]!.produced).toMatchObject({ hammer: 1, shovel: 1, axe: 2, saw: 1 })
  expect(verify(run.replay(), PUBLISHED_RULES).ok).toBe(true)
  s.dispose()
}, 30000)

test('orders are bounded, reject invalid edits and never undo active work', () => {
  const s = smithies()
  const q = () => s.state.players[0]!.settings.urgentTools
  for (const count of [0, -1, 65, 1.5, '2'])
    expect(() => order(s, 'urgent-tool', { tool: 'axe', count })).toThrow()
  order(s, 'urgent-tool', { tool: 'shovel', count: 64 })
  expect(() => order(s, 'urgent-tool', { tool: 'hammer' })).toThrow(/full/)
  const expected = [...q()]
  s.advance(140)
  expect(q().length).toBe(63)
  expect(() => order(s, 'change-craft', { expected, index: 0, action: 'cancel' })).toThrow(/changed/)
  for (const index of [-1, 0.1, 63]) expect(() => order(s, 'change-craft', { expected: [...q()], index, action: 'cancel' })).toThrow()
  expect(() => order(s, 'change-craft', { expected: [...q()], index: 1, action: 'skip' })).toThrow()
  order(s, 'change-craft', { expected: [...q()], index: 0, action: 'cancel' })
  expect(q()).toHaveLength(62)
  s.advance(60)
  expect(s.state.ledger[1]!.produced.shovel).toBe(1)
  s.dispose()
})
