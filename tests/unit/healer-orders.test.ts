import { expect, test } from 'bun:test'
import { audit, PUBLISHED_RULES, record, restore, ROMAN_ENGINEERING, save, verify } from '@stacksjs/ts-game-engine/simulation'
import { snapshot } from '../../resources/game/controller'
import { order, until } from '../fixtures/engine'
import { fieldHospital } from '../fixtures/field-hospital'

test('a combat casualty walks home, survives a save and heals once with the same replay', () => {
  const { s, hut, soldier, rival } = fieldHospital()
  const tape = record(s)
  expect(tape.enqueue({ tick: s.state.tick, seq: 12, player: 1, type: 'seek-healing', soldier: soldier.id })).toBeNull()
  tape.advance(16)
  expect(soldier.soldier).toMatchObject({ health: 90, treatment: hut.id, forced: true })
  expect(soldier.x).toBeLessThan(48)
  const clinic = snapshot(s, hut.id, '', 1).clinic
  expect(clinic.wounded).toMatchObject([{ id: soldier.id, health: 90, full: 100, treatment: hut.id }])
  expect(clinic.huts).toMatchObject([{ id: hut.id, patient: soldier.id, staffed: true }])
  expect(snapshot(s, null, '', 1, null, false, false, 0, 2).clinic.wounded.map(p => p.id)).toEqual([rival.id])
  const copy = save(s)
  const restored = restore(JSON.parse(JSON.stringify(copy)), PUBLISHED_RULES)
  copy.state.settlers.find(p => p.id === soldier.id)!.soldier!.treatment = copy.state.buildings.find(b => b.type === 'castle')!.id
  expect(() => restore(copy, PUBLISHED_RULES)).toThrow(/treatment/)
  tape.advance(250)
  restored.advance(250)
  for (const game of [s, restored]) {
    expect(game.state.settlers.get(soldier.id)?.soldier?.health).toBe(100)
    expect(game.state.settlers.get(soldier.id)?.soldier?.treatment).toBeUndefined()
    expect(game.state.events.filter(e => e.type === 'healed').map(e => e.entity)).toEqual([soldier.id])
    expect(snapshot(game, hut.id, '', 1).clinic.wounded).toEqual([])
    expect(audit(game.context)).toEqual([])
  }
  expect(restored.checksum()).toBe(s.checksum())
  expect(verify(tape.replay(), PUBLISHED_RULES)).toMatchObject({ ok: true, checksum: s.checksum() })
  restored.dispose()
  s.dispose()
})

for (const action of ['suspend', 'demolish', 'move-soldiers']) {
  test(action + ' interrupts a treatment without restoring health or leaving an obsolete march', () => {
    const { s, soldier, hut } = fieldHospital()
    order(s, 'seek-healing', { soldier: soldier.id })
    s.advance(18)
    order(s, action, action === 'move-soldiers' ? { soldiers: [soldier.id], x: 51, y: 56, mode: 'forced' } : { building: hut.id, suspended: true })
    expect(soldier.soldier!.treatment).toBeUndefined()
    const restored = restore(save(s), PUBLISHED_RULES)
    restored.advance(200)
    const held = restored.state.settlers.get(soldier.id)!
    expect(held.soldier!.health).toBe(90)
    expect(held.x).toBeGreaterThan(40)
    expect(held.soldier!.order).toBe(-2)
    expect(audit(restored.context)).toEqual([])
    restored.dispose()
    s.dispose()
  })
}

test('a healer cannot divert a wounded reinforcement on its way into a castle', () => {
  const { s, soldier } = fieldHospital()
  const castle = [...s.state.buildings.values()].find(b => b.owner === 1 && b.type === 'castle')!
  order(s, 'garrison', { building: castle.id, action: 'call', role: 'infantry' })
  expect(() => order(s, 'seek-healing', { soldier: soldier.id })).toThrow(/field/)
  until(s, () => soldier.inside === castle.id, 600)
  expect(soldier.soldier!.health).toBe(90)
  expect(audit(s.context)).toEqual([])
  s.dispose()
})

test('no route over water, even for a soldier within the automatic call radius', () => {
  const { s, soldier, rival } = fieldHospital({ island: true })
  expect(() => order(s, 'seek-healing', { soldier: rival.id })).toThrow(/own/)
  expect(() => order(s, 'seek-healing', { soldier: soldier.id })).toThrow(/land/)
  order(s, 'move-soldiers', { soldiers: [soldier.id], x: 39, y: 55 })
  s.advance(200)
  expect(soldier.soldier!.treatment).toBeUndefined()
  expect(soldier.soldier!.order).toBe(-2)
  expect(soldier.x).toBe(39)
  expect(audit(s.context)).toEqual([])
  s.dispose()
})

test('only staffed huts take orders, and earlier profiles retain automatic healing alone', () => {
  const { s, hut, soldier } = fieldHospital()
  order(s, 'suspend', { building: hut.id, suspended: true })
  expect(() => order(s, 'seek-healing', { soldier: soldier.id })).toThrow(/staffed/)
  order(s, 'suspend', { building: hut.id, suspended: false })
  order(s, 'seek-healing', { soldier: soldier.id })
  expect(() => order(s, 'seek-healing', { soldier: soldier.id })).toThrow(/already/)
  until(s, () => soldier.soldier!.health === 100, 300)
  expect(() => order(s, 'seek-healing', { soldier: soldier.id })).toThrow(/health/)
  s.dispose()
  const earlier = fieldHospital({ rules: PUBLISHED_RULES.find(r => r.id === ROMAN_ENGINEERING.id && r.version === '0.33.0')! })
  expect(snapshot(earlier.s, null, '', 1).clinic.canOrder).toBe(false)
  expect(() => order(earlier.s, 'seek-healing', { soldier: earlier.soldier.id })).toThrow(/rules/)
  earlier.s.dispose()
})
