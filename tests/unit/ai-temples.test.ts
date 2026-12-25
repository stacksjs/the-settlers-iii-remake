import { expect, test } from 'bun:test'
import { audit, createSession, describeMap, GOLD_ENGINEERING as rules, observe, PUBLISHED_RULES, restore, save, stepAI } from '../../resources/game/engine'
import { createFullAI } from '../../resources/game/engine/ai-advanced'
import { RACES } from '../../resources/game/engine/faction-names'
import { conserved } from '../fixtures/engine'

const drinks = { wine: 12, keg: 12, liquor: 12, mead: 12 }
function opening(civilization: string, temples: boolean, ingredients = false) {
  const map = describeMap(rules, { width: 96, height: 96, seed: 59, base: 'grass', features: ingredients ? [{ kind: 'elevation', x: 38, y: 19, radius: 5, amount: 14 }] : [] })
  const piles = Object.entries(ingredients ? { plank: 56, stone: 48, coal: 8, water: 8, grain: 8, scythe: 2 } : { plank: 32, stone: 34, ...drinks })
    .flatMap(([good, amount], row) => Array.from({ length: Math.ceil(amount / 8) }, (_, col) => ({
      good, amount: Math.min(8, amount - col * 8), x: 32 + col, y: 24 + row,
    })))
  const s = createSession({ rules, seed: 59, map, piles, players: [
    { civilization, name: 'Town', controller: 'computer', start: { x: 24, y: 24 }, scenario: {
      buildings: [{ type: 'castle', x: 24, y: 24 }, ...(ingredients ? [{ type: 'barracks', x: 16, y: 33 }] : []), ...(temples ? [{ type: 'small-temple', x: 34, y: 37 }] : [])],
      settlers: [...Array.from({ length: 24 }, (_, i) => ({ profession: 'carrier', x: 25 + i % 6, y: 31 + Math.floor(i / 6) })),
        { profession: 'builder', x: 26, y: 36 }, { profession: 'builder', x: 27, y: 36 }, { profession: 'digger', x: 28, y: 36 }],
    } },
    { name: 'Watch', civilization: 'roman', start: { x: 76, y: 76 }, scenario: { buildings: [{ type: 'castle', x: 76, y: 76 }], settlers: [] } },
  ] })
  expect(s.skipped).toEqual({})
  return s
}

test.each([...RACES])('%s carriers leave foreign drinks available for trade', (race) => {
  const s = opening(race, true)
  try {
    s.advance(1500)
    const offering = rules.religion!.offerings![race]!
    const inputs = s.view(1).stacks.filter(st => st.role === 'input')
    expect([...new Set(inputs.map(st => st.good))]).toEqual([offering])
    expect(s.view(1).religion!.manna).toBeGreaterThan(0)
    expect(conserved(s, 1)).toBe(true)
  }
  finally { s.dispose() }
})

test.each([...RACES])('%s computer builds temples and earns a promotion and priest without a manna grant', (race) => {
  const s = opening(race, false)
  const ai = createFullAI(1, { difficulty: 'normal', naval: false })
  const seq = { next: 1 }
  try {
    expect(s.view(1).religion!.manna).toBe(0)
    expect(ai.decide(observe(s, 1)).some(o => o.building === 'small-temple')).toBe(true)
    for (let i = 0; i < 12000; i++) {
      stepAI(s, ai, seq)
      s.advance(1)
      if (s.state.players[0]!.religion?.produced === 20 && [...s.state.settlers.values()].some(p => p.profession === 'priest') && i % 120 === 0) break
    }
    expect(s.state.players[0]!.religion).toMatchObject({ produced: 20, promotions: 1 })
    expect(s.view(1).professions.priest).toBeGreaterThan(0)
    const scouting = race === 'roman' ? 'magic-eye' : race === 'amazon' ? 'disperse-fog' : undefined
    if (scouting) {
      const faith = s.state.players[0]!.religion!
      for (let i = 0; i < 240 && !faith.casts?.[scouting]; i++) {
        stepAI(s, ai, seq)
        s.advance(1)
      }
      expect(faith.casts?.[scouting]).toBe(1)
      expect(faith.manna).toBe(0)
    }
    expect(s.state.ledger[1]!.consumed[rules.religion!.offerings![race]!]).toBe(12)
    expect(s.state.events.some(e => e.type === 'spell-failed')).toBe(false)
    expect(audit(s.context)).toEqual([])
    expect(conserved(s, 1)).toBe(true)
    const copy = restore(save(s), PUBLISHED_RULES)
    try { expect(copy.checksum()).toBe(s.checksum()) }
    finally { copy.dispose() }
  }
  finally { s.dispose() }
}, 30000)

test.each([...RACES])('%s computer produces its drink before spending earned manna', (race) => {
  const s = opening(race, false, true)
  const ai = createFullAI(1, { difficulty: 'normal', naval: false })
  const seq = { next: 1 }
  const drink = rules.religion!.offerings![race]!
  try {
    expect(s.view(1).goods[drink] ?? 0).toBe(0)
    const first = { roman: 'winery', egyptian: 'brewery', asian: 'rice-farm', amazon: 'beekeeper' }[race]
    expect(ai.decide(observe(s, 1)).find(o => o.type === 'build')?.building).toBe(first)
    while (s.state.tick < 18000 && !s.state.players[0]!.religion?.promotions) {
      stepAI(s, ai, seq)
      s.advance(1)
    }
    expect(s.state.ledger[1]?.produced[drink]).toBeGreaterThanOrEqual(2)
    expect(s.state.ledger[1]?.consumed[drink]).toBeGreaterThanOrEqual(2)
    expect(s.state.players[0]!.religion?.promotions).toBe(1)
    expect(conserved(s, 1)).toBe(true)
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
}, 30000)
