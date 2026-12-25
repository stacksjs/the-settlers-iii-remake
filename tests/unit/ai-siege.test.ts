import { expect, test } from 'bun:test'
import { audit, createSession, describeMap, GOLD_ENGINEERING as rules, observe, PUBLISHED_RULES, restore, save, stepAI } from '../../resources/game/engine'
import { createFullAI } from '../../resources/game/engine/ai-advanced'
import { RACES } from '../../resources/game/engine/faction-names'
import { conserved } from '../fixtures/engine'

function campaign(civilization: string, visible: boolean) {
  const map = describeMap(rules, { width: 96, height: 96, base: 'grass', seed: 19, features: [] })
  const piles = Object.entries({ plank: 42, stone: 40, iron: 8, gold: 2, coal: 6, gunpowder: 6, gems: 8 })
    .flatMap(([good, amount], row) => Array.from({ length: Math.ceil(amount / 8) }, (_, col) => ({
      good, amount: Math.min(8, amount - col * 8), x: 30 + col, y: 22 + row,
    })))
  return createSession({
    rules, seed: 19, map, piles,
    players: [
      { name: 'Army', civilization, controller: 'computer', start: { x: 24, y: 24 }, scenario: {
        buildings: [{ type: 'castle', x: 24, y: 24 }],
        settlers: [
          ...Array.from({ length: 28 }, (_, i) => ({ profession: 'carrier', x: 26 + i % 7, y: 30 + Math.floor(i / 7) })),
          { profession: 'builder', x: 29, y: 34 }, { profession: 'builder', x: 30, y: 34 },
          { profession: 'digger', x: 31, y: 34 }, { profession: 'thief', x: visible ? 57 : 35, y: 29 },
        ],
      } },
      { name: 'Fort', civilization: 'roman', start: { x: 62, y: 28 }, scenario: {
        buildings: [{ type: 'small-tower', x: 62, y: 28 }], settlers: [{ profession: 'swordsman', x: 65, y: 32 }],
      } },
    ],
  })
}

test.each([...RACES])('%s computer sees a tower, founds the correct hall, supplies and wins a siege with normal orders', (race) => {
  const hall = rules.buildings.find(b => b.siege && b.civilizations?.includes(race))!
  const ai = createFullAI(1, { difficulty: 'easy', naval: false })
  const hidden = campaign(race, false)
  try {
    expect(ai.decide(observe(hidden, 1)).some(o => o.building === hall.id)).toBe(false)
  }
  finally { hidden.dispose() }
  const s = campaign(race, true)
  const seq = { next: 1 }
  try {
    expect(s.skipped).toEqual({})
    const target = [...s.state.buildings.values()].find(b => b.owner === 2)!
    expect(s.view(1).buildings.some(b => b.id === target.id)).toBe(true)
    stepAI(s, ai, seq)
    expect(s.state.pending.some(o => o.type === 'build' && o.building === hall.id)).toBe(true)
    s.advance(1)
    while (s.state.tick < 8500 && s.state.buildings.has(target.id)) {
      stepAI(s, ai, seq)
      s.advance(1)
    }
    expect(s.state.siege?.map(e => e.kind)).toEqual([hall.siege!.kind])
    expect(s.state.buildings.has(target.id)).toBe(false)
    expect(s.state.ledger[1]?.consumed[hall.siege!.ammoGood]).toBeGreaterThan(0)
    expect(s.state.events.some(e => e.type === 'siege-destroyed-target' && e.entity === target.id)).toBe(true)
    expect(s.state.results.filter(r => r.type.includes('siege') && !r.ok)).toEqual([])
    expect(conserved(s, 1)).toBe(true)
    expect(audit(s.context)).toEqual([])
    const copy = restore(save(s), PUBLISHED_RULES)
    try { expect(copy.checksum()).toBe(s.checksum()) }
    finally { copy.dispose() }
  }
  finally { s.dispose() }
}, 30000)
