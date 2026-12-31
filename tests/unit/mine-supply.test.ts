import { expect, test } from 'bun:test'
import { snapshot } from '../../resources/game/controller'
import { audit, checksum, PUBLISHED_RULES, record, restore, save, verify } from '@stacksjs/ts-game-engine/simulation'
import { order, until } from '../fixtures/engine'
import { miners, shaft, vein } from '../fixtures/miners'

const legacy = PUBLISHED_RULES.find(p => p.id === 'gold-engineering' && p.version === '0.13.0')!

test('the current load finishes before a mine switches deposits and restores at the new center', () => {
  const { session: s, mine } = miners()
  const amount = (x: number) => s.state.map.resourceAmount[shaft.y * s.state.map.width + x]
  until(s, () => mine.cycle > 0, 400)
  const run = record(s)
  expect(run.enqueue({ tick: s.state.tick, player: 1, seq: 1, type: 'work-area', building: mine.id, ...vein })).toBeNull()
  run.advance(1)
  expect(mine.cycleGoods).toEqual({ coal: 1 })
  expect(amount(shaft.x)).toBe(5)
  expect(amount(vein.x)).toBe(3)
  const copy = restore(JSON.parse(JSON.stringify(save(s))), PUBLISHED_RULES)
  run.advance(350)
  copy.advance(350)
  expect(mine.shortage).toBe('exhausted')
  expect(amount(shaft.x)).toBe(5)
  expect(amount(vein.x)).toBe(0)
  expect(s.state.ledger[1]!.produced.coal).toBe(4)
  expect(mine.meals).toBe(6)
  expect(checksum(copy.state)).toBe(checksum(s.state))
  expect(verify(run.replay(), PUBLISHED_RULES).ok).toBe(true)
  expect(() => order(s, 'work-area', { building: mine.id, x: shaft.x + 7, y: shaft.y })).toThrow(/too far/)
  order(s, 'work-area', { building: mine.id, ...shaft })
  expect(mine.cycle).toBeGreaterThan(0)
  expect(amount(shaft.x)).toBe(4)
  expect(audit(s.context)).toEqual([])
  copy.dispose()
  s.dispose()
}, 30000)

test('shortcuts only suggest owned, surveyed ore outside the current area', () => {
  const { session: s, mine } = miners()
  const view = () => snapshot(s, mine.id, '', 0)
  expect(view().selected?.meal?.survey).toBeNull()
  const player = s.state.players[0]!
  const tile = vein.y * s.state.map.width + vein.x
  const mark = { good: 'coal', amount: 3, until: 500, tile }
  player.signs.push({ ...mark, amount: 0 }, { ...mark, good: 'ironore' }, { ...mark, until: 0 }, { ...mark, tile: tile - 5 }, { ...mark, tile: tile + 2 })
  expect(view().selected?.meal?.survey).toBeNull()
  player.signs = [mark]
  expect(view().selected?.meal?.survey).toEqual(vein)
  s.state.map.owner[tile] = 0
  expect(view().selected?.meal?.survey).toBeNull()
  order(s, 'work-area', { building: mine.id, ...vein })
  s.advance(300)
  expect(mine.shortage).toBe('exhausted')
  expect(s.state.ledger[1]!.produced.coal).toBeUndefined()
  s.dispose()
})

test('distribution lists local consumers, including single destinations and preferred meals', () => {
  const { session: s } = miners()
  until(s, () => [...s.state.jobs.values()].some(j => j.kind === 'deliver'), 200)
  const rows = snapshot(s, null, '', 0).distribution
  const bread = rows.find(r => r.good === 'bread')!.types
  expect(bread.find(r => r.type === 'coal-mine')).toMatchObject({ count: 1, incoming: 1, here: 0, preferred: true })
  expect(bread.find(r => r.type === 'gem-mine')).toBeUndefined()
  expect(rows.find(r => r.good === 'log')?.types.some(r => r.type === 'sawmill')).toBe(true)
  s.dispose()
})

test('earlier profiles still dig under the shaft and hide the ineffective control', () => {
  const { session: s, mine } = miners('coal-mine', 'bread', legacy)
  order(s, 'work-area', { building: mine.id, ...vein })
  s.advance(650)
  expect(s.state.ledger[1]!.produced.coal).toBe(6)
  expect(snapshot(s, mine.id, '', 0).selected?.workArea).toBeNull()
  s.dispose()
})

for (const [type, civilization, preferred, output] of [
  ['coal-mine', 'roman', 'bread', 'coal'], ['iron-mine', 'egyptian', 'meat', 'ironore'],
  ['gold-mine', 'asian', 'fish', 'goldore'], ['gem-mine', 'amazon', 'meat', 'gems'],
  ['sulfur-mine', 'asian', 'bread', 'sulfur'],
] as const) {
  test(`${type} displays alternate meals and recovers when the preferred share is restored`, () => {
    const { session: s, mine } = miners(type, preferred, undefined, civilization)
    const inspect = () => snapshot(s, mine.id, '', 0)
    const distribution = Object.fromEntries(['bread', 'meat', 'fish'].map(g => [g, { [type]: 0 }]))
    order(s, 'settings', { settings: { distribution } })
    until(s, () => mine.shortage === 'food', 500)
    const before = s.checksum()
    const detail = inspect().selected!
    expect(detail.status).toBe('Food deliveries are off')
    expect(detail.meal?.options).toHaveLength(3)
    expect(detail.meal?.options[0]).toMatchObject({ good: preferred, cycles: 10, share: 0, free: 1 })
    expect(detail.meal?.options.slice(1).map(row => row.cycles)).toEqual([2, 2])
    expect(detail.supplies).toEqual([])
    expect(inspect().needs[0]?.goods[0]).toBe(preferred)
    expect(s.checksum()).toBe(before)
    order(s, 'settings', { settings: { distribution: { [preferred]: { [type]: 1 } } } })
    until(s, () => [...s.state.jobs.values()].some(j => j.kind === 'deliver' && j.picked), 200)
    expect(inspect().selected?.meal?.options[0]).toMatchObject({ free: 0, carrying: 1 })
    until(s, () => mine.cycle > 0, 400)
    expect(inspect().selected?.meal?.remaining).toBe(9)
    expect(s.state.ledger[1]!.consumed[preferred]).toBe(1)
    until(s, () => mine.shortage === 'exhausted', 800)
    expect(s.state.ledger[1]!.produced[output]).toBe(6)
    expect(audit(s.context)).toEqual([])
    s.dispose()
  })
}

test('suspension and a zero share keep a picked meal in transit', () => {
  const { session: s, mine } = miners()
  until(s, () => [...s.state.jobs.values()].some(j => j.kind === 'deliver' && j.picked), 300)
  order(s, 'suspend', { building: mine.id, suspended: true })
  order(s, 'settings', { settings: { distribution: { bread: { [mine.type]: 0 } } } })
  s.advance(250)
  expect(snapshot(s, mine.id, '', 0).selected?.meal?.options[0]).toMatchObject({ here: 1, collecting: 0, carrying: 0, share: 0 })
  order(s, 'suspend', { building: mine.id, suspended: false })
  until(s, () => mine.cycle > 0, 200)
  expect(mine.meals).toBe(9)
  expect(audit(s.context)).toEqual([])
  s.dispose()
})

test('an exhausted mine leaves food for others until the working area moves', () => {
  const { session: s, mine } = miners()
  order(s, 'settings', { settings: { distribution: { bread: { [mine.type]: 0 } } } })
  order(s, 'work-area', { building: mine.id, x: shaft.x, y: shaft.y + 4 })
  until(s, () => mine.shortage === 'exhausted', 300)
  order(s, 'settings', { settings: { distribution: { bread: { [mine.type]: 1 } } } })
  s.advance(200)
  expect(snapshot(s, mine.id, '', 0).selected?.meal?.options[0]?.free).toBe(1)
  order(s, 'work-area', { building: mine.id, ...vein })
  until(s, () => mine.cycle > 0, 300)
  expect(mine.meals).toBe(9)
  expect(audit(s.context)).toEqual([])
  s.dispose()
})

test('a pause leaves unassigned food free and a nonpreferred meal pays for two descents', () => {
  const { session: s, mine } = miners('iron-mine', 'bread')
  order(s, 'suspend', { building: mine.id, suspended: true })
  s.advance(250)
  expect([...s.state.stacks.values()].find(p => p.good === 'bread' && p.amount === 1)?.role).toBe('ground')
  order(s, 'suspend', { building: mine.id, suspended: false })
  until(s, () => mine.cycle > 0, 400)
  until(s, () => mine.shortage === 'food', 600)
  expect(s.state.ledger[1]!.produced.ironore).toBe(2)
  expect(snapshot(s, mine.id, '', 0).selected?.meal?.remaining).toBe(0)
  s.dispose()
})
