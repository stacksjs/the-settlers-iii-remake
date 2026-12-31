import { expect, test } from 'bun:test'
import { audit, createSession, describeMap, diagnose, economicAI, observe, PUBLISHED_RULES, record, restore, save, stepAI, verify } from '@stacksjs/ts-game-engine/simulation'
import { surveyTeam } from '../../resources/game/prospecting'
import { publishedProfile } from '@stacksjs/ts-game-engine/simulation/catalog'
import { anchors, conserved, landscape, order, rules, until } from '../fixtures/engine'

test('the computer calls back a distant geologist to recover its only hammer', () => {
  const s = createSession({ rules, seed: 43, map: landscape(), players: [{
    name: 'Rome', civilization: 'roman', controller: 'computer', start: anchors.castle,
    scenario: {
      buildings: [{ type: 'castle', ...anchors.castle }],
      settlers: [{ profession: 'geologist', x: 75, y: 40 }, { profession: 'carrier', x: 47, y: 40 }],
    },
  }] })
  const geo = [...s.state.settlers.values()].find(p => p.profession === 'geologist')!
  expect(diagnose(observe(s, 1)).find(d => d.recovery)?.recovery).toEqual({ type: 'geologist', settler: geo.id, action: 'recall' })
  const ai = economicAI(1, { interval: 20 }), seq = { next: 0 }
  for (let i = 0; i < 500 && geo.profession === 'geologist'; i++) { stepAI(s, ai, seq); s.advance(1) }
  expect(geo.profession).toBe('carrier')
  expect(s.state.ledger[1]!.recovered.hammer).toBe(1)
  expect(audit(s.context)).toEqual([])
  s.dispose()
})

test('a carrier can cancel a specific survey before pickup without spending the hammer or cancelling a newer dispatch', () => {
  const s = createSession({ rules, seed: 3, map: landscape(), players: [{
    name: 'Rome', civilization: 'roman', start: anchors.castle,
    scenario: { buildings: [{ type: 'castle', ...anchors.castle }], settlers: [
      { profession: 'carrier', x: 42, y: 52 }, { profession: 'carrier', x: 43, y: 52 }, { profession: 'carrier', x: 44, y: 52 },
    ] },
  }], piles: [{ good: 'hammer', x: 37, y: 30, amount: 1 }] })
  const trip = { profession: 'geologist', count: 1, x: 28, y: 28 }
  order(s, 'specialists', trip)
  const [recruit] = surveyTeam(s, 1)
  expect(recruit?.mode).toBe('equipping')
  expect(recruit?.target).toEqual({ x: 28, y: 28 })
  expect(surveyTeam(s, 2)).toEqual([])
  const cancel = { settler: recruit!.id, action: 'cancel', job: recruit!.job }
  const hammer = [...s.state.stacks.values()].find(st => st.good === 'hammer')!
  expect(hammer.reservedOut).toBe(1)
  expect(() => order(s, 'geologist', { ...cancel, job: 0 })).toThrow()
  expect(hammer.reservedOut).toBe(1)
  order(s, 'geologist', cancel)
  expect(hammer.reservedOut).toBe(0)
  expect(hammer.amount).toBe(1)
  expect(surveyTeam(s, 1)).toEqual([])
  order(s, 'specialists', trip)
  expect(() => order(s, 'geologist', cancel)).toThrow()
  expect(hammer.reservedOut).toBe(1)
  until(s, () => s.view(1).professions.geologist === 1, 900)
  expect(s.state.ledger[1]!.equipped.hammer).toBe(1)
  expect(audit(s.context)).toEqual([])
  s.dispose()
})

test('a geologist can return across a large plain even when a radial search exhausts its budget', () => {
  const map = describeMap(rules, { width: 384, height: 384, base: 'grass', seed: 5, features: [] })
  const s = createSession({ rules, seed: 5, map, players: [{
    name: 'Rome', civilization: 'roman', start: anchors.castle,
    scenario: {
      buildings: [{ type: 'castle', ...anchors.castle }],
      settlers: [{ profession: 'geologist', x: 260, y: 260 }],
    },
  }] })
  const [person] = surveyTeam(s, 1)
  order(s, 'geologist', { action: 'recall', settler: person!.id })
  const home = surveyTeam(s, 1)[0]!.target!
  expect(s.state.map.owner[home.y * map.width + home.x]).toBe(1)
  until(s, () => !s.state.settlers.get(person!.id)!.program, 2400, false)
  expect(surveyTeam(s, 1)[0]?.mode).toBe('ready')
  expect(audit(s.context)).toEqual([])
  s.dispose()
})

test('an isolated surveyor refuses recall and dismissal, and other players cannot take control', () => {
  const center = { x: 79, y: 43 }
  const ring = [[1, 0], [1, 1], [0, 1], [-1, 0], [-1, -1], [0, -1]]
  const map = landscape(ring.map(([x, y]) => ({ kind: 'terrain', id: 'water', x: center.x + x!, y: center.y + y!, radius: 0 })))
  const s = createSession({ rules, map, seed: 5, players: [
    { name: 'Rome', civilization: 'roman', start: anchors.castle, scenario: {
      buildings: [{ type: 'castle', ...anchors.castle }], settlers: [{ profession: 'geologist', ...center }],
    } },
    { name: 'Other', civilization: 'roman', start: { x: 78, y: 78 } },
  ] })
  const [person] = surveyTeam(s, 1)
  expect(person?.mode).toBe('away')
  const settler = person!.id
  expect(surveyTeam(s, 2)).toEqual([])
  expect(() => order(s, 'geologist', { action: 'survey', settler, ...center }, 2)).toThrow('your geologists')
  expect(() => order(s, 'dismiss', { profession: 'geologist', count: 1, settler })).toThrow('idle')
  order(s, 'geologist', { action: 'survey', settler, ...center })
  expect(() => order(s, 'geologist', { action: 'recall', settler })).toThrow('No land route')
  expect(surveyTeam(s, 1)[0]?.mode).toBe('surveying')
  expect(audit(s.context)).toEqual([])
  s.dispose()
})

test('the last published rules keep their previous specialist behavior across restoration', () => {
  const previous = publishedProfile('roman-engineering', '0.38.0')
  const { s, geo, first } = ridge(previous)
  const copy = restore(save(s), PUBLISHED_RULES)
  expect(surveyTeam(copy, 1)).toEqual([])
  expect(() => order(copy, 'geologist', { action: 'recall', settler: geo.id })).toThrow('no individual')
  order(copy, 'dismiss', { profession: 'geologist', count: 1, settler: geo.id })
  expect(copy.state.settlers.get(first.id)?.profession).toBe('carrier')
  expect(copy.state.settlers.get(geo.id)?.profession).toBe('geologist')
  expect(audit(copy.context)).toEqual([])
  s.dispose()
  copy.dispose()
})

function ridge(profile = rules) {
  const map = landscape([
    { kind: 'terrain', id: 'mountain', x: 74, y: 40, radius: 2 },
    { kind: 'resource', id: 'goldore', x: 74, y: 40, radius: 1, amount: 5 },
  ])
  const s = createSession({ rules: profile, map, seed: 43, players: [
    { name: 'Rome', civilization: 'roman', start: anchors.castle, goods: {}, settlers: { carrier: 8, geologist: 2 } },
  ] })
  const people = [...s.state.settlers.values()].filter(p => p.profession === 'geologist')
  return { s, first: people[0]!, geo: people[1]! }
}

test('redirecting an equipped geologist interrupts only that survey and survives save and replay', () => {
  const { s, first, geo } = ridge()
  const tape = record(s)
  const send = (x: number, y: number) => {
    expect(tape.enqueue({ tick: s.state.tick, seq: s.state.tick, player: 1, type: 'geologist', settler: geo.id, action: 'survey', x, y })).toBeNull()
    tape.advance(1)
    expect(s.state.results.at(-1)?.ok).toBe(true)
  }
  send(28, 28)
  tape.advance(5)
  expect(geo.action).toBe('walking')
  send(74, 40)
  expect(first.program).toBeNull()
  expect(geo.program?.ref).toBe(40 * 96 + 74)
  const copy = restore(save(s), PUBLISHED_RULES)
  tape.advance(800)
  copy.advance(800)
  expect(copy.checksum()).toBe(s.checksum())
  expect(verify(tape.replay(), PUBLISHED_RULES).ok).toBe(true)
  expect(s.view(1).signs.some(sign => sign.good === 'goldore' && sign.amount === 5)).toBe(true)
  expect(s.view(1).signs.some(sign => sign.good === 'coal')).toBe(false)
  expect(audit(s.context)).toEqual([])
  copy.dispose()
  s.dispose()
})

test('recall interrupts surveying, keeps the hammer until home and returns the named worker only once', () => {
  const { s, first, geo } = ridge()
  order(s, 'geologist', { action: 'survey', settler: geo.id, x: 74, y: 40 })
  until(s, () => geo.action === 'working', 900)
  const release = { profession: 'geologist', count: 1, settler: geo.id }
  expect(() => order(s, 'dismiss', release)).toThrow('idle')
  order(s, 'geologist', { action: 'recall', settler: geo.id })
  expect(geo.program?.kind).toBe('survey-home')
  expect(geo.tool).toBe('hammer')
  expect(() => order(s, 'dismiss', release)).toThrow('idle')
  const copy = restore(save(s), PUBLISHED_RULES)
  const broken = save(s)
  broken.state.settlers.find(p => p.id === geo.id)!.program!.ref++
  expect(() => restore(broken, PUBLISHED_RULES)).toThrow('survey recall')
  const tick = s.state.tick
  until(s, () => !geo.program, 900)
  copy.advance(s.state.tick - tick)
  expect(copy.checksum()).toBe(s.checksum())
  expect(s.view(1).signs).toHaveLength(0)
  expect(s.state.map.owner[geo.y * 96 + geo.x]).toBe(1)
  order(s, 'dismiss', release)
  expect(() => order(s, 'dismiss', release)).toThrow('idle')
  expect(geo.profession).toBe('carrier')
  expect(first.profession).toBe('geologist')
  expect(s.state.ledger[1]!.recovered.hammer).toBe(1)
  expect(conserved(s, 1)).toBe(true)
  expect(audit(s.context)).toEqual([])
  copy.dispose()
  s.dispose()
})

test('invalid survey targets and unrelated settlers leave a live order intact', () => {
  const { s, geo } = ridge()
  order(s, 'geologist', { action: 'survey', settler: geo.id, x: 74, y: 40 })
  const mission = geo.program
  const carrier = [...s.state.settlers.values()].find(p => p.profession === 'carrier')!
  for (const fields of [{ x: -1 }, { x: 55, y: 42 }, { settler: carrier.id }, { action: 'other' }, { settler: -1 }]) {
    expect(() => order(s, 'geologist', { action: 'survey', settler: geo.id, x: 28, y: 28, ...fields })).toThrow()
    expect(geo.program).toBe(mission)
  }
  expect(audit(s.context)).toEqual([])
  s.dispose()
})
