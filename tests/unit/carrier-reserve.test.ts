import { expect, test } from 'bun:test'
import { snapshot } from '../../resources/game/controller'
import { audit, economicAI, observe, PUBLISHED_RULES, record, restore, save, verify } from '@stacksjs/ts-game-engine/simulation'
import { carriersToSpare } from '@stacksjs/ts-game-engine/simulation/workforce'
import { order, until } from '../fixtures/engine'
import { workforceScenario } from '../fixtures/workforce'

const pioneer = { profession: 'pioneer', x: 50, y: 50, count: 1 }
const legacy = PUBLISHED_RULES.find(p => p.id === 'gold-engineering' && p.version === '0.14.0')!

test('a pending specialist and an unstaffed workplace cannot spend the same last spare carrier', () => {
  const s = workforceScenario()
  expect(s.skipped).toEqual({})
  const tape = record(s)
  expect(tape.enqueue({ type: 'specialists', player: 1, tick: 0, seq: 1, ...pioneer })).toBeNull()
  tape.advance(1)
  expect([...s.state.jobs.values()].map(j => j.kind === 'equip' && j.profession)).toEqual(['pioneer'])
  expect(carriersToSpare(s.context, 1)).toBe(0)
  const before = s.checksum()
  const shop = [...s.state.buildings.values()].find(b => b.type === 'woodcutter')!
  const display = snapshot(s, shop.id, '', 0)
  expect(display.workforce).toMatchObject({ remaining: 3, minimum: 3, idle: 3, training: 1, available: 0, releaseRatio: 50 })
  expect(display.selected?.needsCarrier).toBe(true)
  expect(s.checksum()).toBe(before)
  const copy = restore(JSON.parse(JSON.stringify(save(s))), PUBLISHED_RULES)
  tape.advance(160)
  copy.advance(160)
  expect(copy.checksum()).toBe(s.checksum())
  expect(s.view(1).professions).toEqual({ carrier: 3, pioneer: 1 })
  expect(shop.worker).toBe(0)
  expect(tape.enqueue({ type: 'settings', player: 1, tick: s.state.tick, seq: 2, settings: { carrierRatio: 50 } })).toBeNull()
  tape.advance(180)
  expect(s.view(1).professions).toEqual({ carrier: 2, pioneer: 1, woodcutter: 1 })
  expect(shop.worker).toBeGreaterThan(0)
  expect(verify(tape.replay(), PUBLISHED_RULES).ok).toBe(true)
  expect(audit(s.context)).toEqual([])
  copy.dispose()
  s.dispose()
}, 30000)

for (const type of ['specialists', 'thieves'] as const) {
  test(`a carrier making a delivery still counts toward the reserve for ${type}`, () => {
    const s = workforceScenario('deliver')
    expect(s.skipped).toEqual({})
    until(s, () => [...s.state.jobs.values()].some(j => j.kind === 'deliver' && j.picked), 90)
    const job = [...s.state.jobs.values()].find(j => j.kind === 'deliver')!
    expect(snapshot(s, null, '', 0).workforce).toMatchObject({ remaining: 4, minimum: 3, idle: 3, delivering: 1, available: 1 })
    order(s, type, type === 'specialists' ? { ...pioneer, count: 2 } : { count: 2 })
    expect(s.state.jobs.has(job.id)).toBe(true)
    expect(carriersToSpare(s.context, 1)).toBe(0)
    expect(snapshot(s, null, '', 0).workforce).toMatchObject({ available: 0, delivering: 1, training: type === 'specialists' ? 1 : 0 })
    s.advance(300)
    expect(s.view(1).professions.carrier).toBe(3)
    expect(s.view(1).professions[type === 'specialists' ? 'pioneer' : 'thief']).toBe(1)
    expect([...s.state.stacks.values()].some(p => p.role === 'input' && p.good === 'log' && p.amount === 1)).toBe(true)
    expect(audit(s.context)).toEqual([])
    s.dispose()
  })
}

test('a computer player can plan a survey while hauling but cannot promise a carrier twice', () => {
  const s = workforceScenario('survey')
  s.advance(2)
  const wantsSurvey = () => economicAI(1).decide(observe(s, 1)).some(o => o.type === 'specialists' && o.profession === 'geologist')
  expect(wantsSurvey()).toBe(true)
  order(s, 'specialists', pioneer)
  expect(wantsSurvey()).toBe(false)
  expect(snapshot(s, null, '', 0).workforce).toMatchObject({ delivering: 1, training: 1, available: 0 })
  s.dispose()
})

test('a paused residence promises no immediate workers and the quota rounds up as people arrive', () => {
  const s = workforceScenario('house')
  expect(s.skipped).toEqual({})
  const house = [...s.state.buildings.values()].find(b => b.type === 'small-residence')!
  const panel = () => snapshot(s, null, '', 0).workforce!
  order(s, 'suspend', { building: house.id, suspended: true })
  order(s, 'settings', { settings: { carrierRatio: 100 } })
  s.advance(80)
  expect(panel()).toMatchObject({ paused: 6, expected: 0, remaining: 3, minimum: 4, available: 0 })
  order(s, 'settings', { settings: { carrierRatio: 75 } })
  order(s, 'suspend', { building: house.id, suspended: false })
  until(s, () => house.residents === 1, 120)
  expect(panel()).toMatchObject({ paused: 0, expected: 5, remaining: 4, minimum: 4, available: 0 })
  until(s, () => house.residents === 4, 3000)
  expect(panel()).toMatchObject({ expected: 2, remaining: 7, minimum: 6, available: 1 })
  expect(s.view(1).population).toBe(8)
  expect(audit(s.context)).toEqual([])
  s.dispose()
})

test('the shortcut cannot offer away the last carrier', () => {
  const s = workforceScenario()
  order(s, 'settings', { settings: { carrierRatio: 0 } })
  order(s, 'thieves', { count: 2 })
  order(s, 'settings', { settings: { carrierRatio: 25 } })
  expect(snapshot(s, null, '', 0).workforce).toMatchObject({ remaining: 1, available: 0, releaseRatio: null })
  s.dispose()
})

test('preexisting games retain their original reserve calculations', () => {
  const s = workforceScenario('staff', legacy)
  order(s, 'specialists', pioneer)
  s.advance(160)
  expect(s.view(1).professions).toEqual({ carrier: 2, pioneer: 1, woodcutter: 1 })
  const other = workforceScenario('deliver', legacy)
  other.advance(4)
  expect(() => order(other, 'specialists', pioneer)).toThrow(/No pioneer/)
  s.dispose()
  other.dispose()
})
