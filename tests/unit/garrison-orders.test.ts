import { expect, test } from 'bun:test'
import { audit, PUBLISHED_RULES, record, restore, ROMAN_ENGINEERING, save, verify } from '@stacksjs/ts-game-engine/simulation'
import { snapshot } from '../../resources/game/controller'
import { order, until } from '../fixtures/engine'
import { frontier } from '../fixtures/frontier'

test('reinforce an empty border tower from a full duty roster without losing the last castle guard', () => {
  const { s, castle, tower } = frontier()
  const call = { building: tower.id, action: 'call', role: 'infantry' }
  order(s, 'garrison', call)
  expect(s.view(1).buildings.find(b => b.id === castle.id)?.garrison).toBe(2)
  const inbound = [...s.state.settlers.values()].find(p => p.soldier?.garrison === tower.id)!
  const panel = snapshot(s, tower.id, '', 1)
  expect(panel.forts.map(f => f.id)).toEqual([tower.id, castle.id])
  expect(panel.selected?.fort).toMatchObject({
    inside: 0, total: 3, canOrder: true,
    roles: [{ role: 'infantry', assigned: 1, capacity: 1 }, { role: 'bowmen', assigned: 0, capacity: 2 }],
    roster: [{ id: inbound.id, duty: 'incoming' }],
  })
  expect(inbound.inside).toBe(0)
  expect(inbound.program?.kind).toBe('garrison')
  const damaged = save(s)
  const other = damaged.state.buildings.find(b => b.owner === 2)!
  damaged.state.settlers.find(p => p.id === inbound.id)!.soldier!.garrison = other.id
  expect(() => restore(damaged, PUBLISHED_RULES)).toThrow(/garrison/)
  expect(() => order(s, 'garrison', call)).toThrow(/places/)
  order(s, 'garrison', { ...call, role: 'bowmen' })
  const saved = restore(JSON.parse(JSON.stringify(save(s))), PUBLISHED_RULES)
  for (const world of [s, saved]) {
    until(world, () => world.view(1).buildings.find(b => b.id === tower.id)?.garrison === 2, 600)
    expect(world.view(1).buildings.find(b => b.id === castle.id)?.garrison).toBe(1)
    expect(world.state.settlers.get(inbound.id)?.inside).toBe(tower.id)
    expect(snapshot(world, tower.id, '', 1).selected?.fort?.roster.every(s => s.duty === 'inside')).toBe(true)
    expect(audit(world.context)).toEqual([])
  }
  expect(saved.checksum()).toBe(s.checksum())
  saved.dispose()
  s.dispose()
})

test('a cancelled reinforcement holds position, is available again and cannot be released from a different post', () => {
  const { s, tower, castle } = frontier()
  const call = { building: tower.id, action: 'call', role: 'bowmen' }
  order(s, 'garrison', call)
  s.advance(10)
  const soldier = [...s.state.settlers.values()].find(p => p.profession === 'bowman')!
  const stop = { building: tower.id, action: 'cancel', soldier: soldier.id }
  expect(() => order(s, 'garrison', { ...stop, building: castle.id })).toThrow(/duty/)
  order(s, 'garrison', stop)
  expect(() => order(s, 'garrison', stop)).toThrow(/duty/)
  s.advance(220)
  expect(soldier.inside).toBe(0)
  expect(soldier.soldier).toMatchObject({ garrison: 0, order: -2 })
  order(s, 'garrison', call)
  until(s, () => soldier.inside === tower.id, 600)
  const release = { ...stop, action: 'release' }
  expect(() => order(s, 'garrison', release)).toThrow(/last soldier/)
  order(s, 'garrison', { ...call, role: 'infantry' })
  until(s, () => s.view(1).buildings.find(b => b.id === tower.id)?.garrison === 2, 600)
  order(s, 'garrison', release)
  s.advance(40)
  expect(soldier.inside).toBe(0)
  expect(soldier.soldier?.garrison).toBe(0)
  expect(audit(s.context)).toEqual([])
  s.dispose()
})

test('an island guard cannot be taken from across the water, and foreign or invalid orders fail', () => {
  const { s, tower, castle } = frontier({ island: true })
  const call = { building: tower.id, action: 'call', role: 'infantry' }
  expect(() => order(s, 'garrison', call)).toThrow(/reach/)
  expect(() => order(s, 'garrison', call, 2)).toThrow(/your own/)
  expect(() => order(s, 'garrison', { ...call, role: 'all' })).toThrow(/infantry/)
  expect(() => order(s, 'garrison', { ...call, action: 'release' })).toThrow(/duty/)
  expect(s.view(1).buildings.find(b => b.id === castle.id)?.garrison).toBe(3)
  expect(audit(s.context)).toEqual([])
  s.dispose()
})

test('a guard order and the demolition of the destination during the march replay exactly', () => {
  const { s, tower } = frontier()
  const tape = record(s)
  const tick = s.state.tick
  expect(tape.enqueue({ tick, player: 1, seq: 1, type: 'garrison', building: tower.id, action: 'call', role: 'infantry' })).toBeNull()
  expect(tape.enqueue({ tick: tick + 10, player: 1, seq: 2, type: 'demolish', building: tower.id })).toBeNull()
  tape.advance(5)
  expect([...s.state.settlers.values()].some(p => p.soldier?.garrison === tower.id)).toBe(true)
  tape.advance(6)
  expect(s.state.buildings.has(tower.id)).toBe(false)
  expect([...s.state.settlers.values()].some(p => p.soldier?.garrison === tower.id || p.program?.ref === tower.id)).toBe(false)
  tape.advance(250)
  expect(verify(tape.replay(), PUBLISHED_RULES)).toMatchObject({ ok: true, checksum: s.checksum() })
  expect(audit(s.context)).toEqual([])
  s.dispose()
})

test('earlier published profiles keep their automatic staffing rules', () => {
  const older = PUBLISHED_RULES.find(p => p.id === ROMAN_ENGINEERING.id && p.version === '0.32.0')!
  const { s, tower } = frontier({ rules: older })
  expect(snapshot(s, tower.id, '', 1).selected?.fort?.canOrder).toBe(false)
  expect(() => order(s, 'garrison', { building: tower.id, action: 'call', role: 'infantry' })).toThrow(/rules/)
  expect(s.view(1).buildings.find(b => b.id === tower.id)?.garrison).toBe(0)
  s.dispose()
})

test('immediate recall while paused reuses the guard finishing a cancelled step', () => {
  const { s, castle, tower } = frontier()
  const call = { action: 'call', role: 'infantry', building: tower.id }
  order(s, 'garrison', call)
  const first = [...s.state.settlers.values()].find(p => p.soldier?.garrison === tower.id)!
  order(s, 'garrison', { action: 'cancel', soldier: first.id, building: tower.id })
  order(s, 'garrison', call)
  expect(first.soldier?.garrison).toBe(tower.id)
  expect(s.view(1).buildings.find(b => b.id === castle.id)?.garrison).toBe(2)
  order(s, 'garrison', { ...call, role: 'bowmen' })
  until(s, () => s.view(1).buildings.find(b => b.id === tower.id)?.garrison === 2, 600)
  expect(audit(s.context)).toEqual([])
  s.dispose()
})

test('an automatic guard on an island fills its local tower instead of repeatedly failing to cross the sea', () => {
  const { s, castle, tower } = frontier({ island: true, opponent: false, islandGuard: true })
  try {
    const view = s.view(1)
    expect(view.buildings.find(b => b.id === tower.id)?.garrison).toBe(1)
    expect(view.buildings.find(b => b.id === castle.id)?.garrison).toBe(3)
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
})
