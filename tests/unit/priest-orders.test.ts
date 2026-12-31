import { expect, test } from 'bun:test'
import { snapshot } from '../../resources/game/controller'
import { decideWarfareAndReligion, DIFFICULTY_PROFILES } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { audit, observe, createSession, describeMap, GOLD_ENGINEERING, PUBLISHED_RULES, restore, save } from '@stacksjs/ts-game-engine/simulation'
import { t } from '../../resources/game/i18n'
import { order } from '../fixtures/engine'

function arena(civilization: string, rules = GOLD_ENGINEERING) {
  const map = describeMap(rules, { width: 96, height: 96, base: 'grass', seed: 43, features: [] })
  const s = createSession({
    rules, seed: 43, map,
    players: [
      { name: 'Priest', civilization, start: { x: 24, y: 24 }, scenario: {
        buildings: [{ type: 'castle', x: 24, y: 24 }], settlers: [{ profession: 'priest', x: 31, y: 31 }],
      } },
      { name: 'Archer', civilization: 'roman', start: { x: 72, y: 72 }, scenario: {
        buildings: [{ type: 'castle', x: 72, y: 72 }], settlers: [{ profession: 'bowman', x: 35, y: 35 }],
      } },
    ],
  })
  s.state.players[0]!.religion = { manna: 500, produced: 500, promotions: 0, levels: {}, templeLost: false }
  const priest = [...s.state.settlers.values()].find(p => p.owner === 1)!
  const archer = [...s.state.settlers.values()].find(p => p.owner === 2)!
  return { s, priest, archer }
}

for (const [civilization, spell] of [
  ['roman', 'conversion'], ['roman', 'festering-fear'], ['egyptian', 'bowmen-to-bordermen'],
  ['egyptian', 'banning-foes'], ['amazon', 'freeze-foes'], ['amazon', 'destroy-arrows'],
] as const) {
  test(`${spell} spares archers after a truce and during an alliance`, () => {
    for (const status of ['peace', 'ally']) {
      const { s, priest, archer } = arena(civilization)
      try {
        order(s, 'diplomacy', { target: 2, status })
        order(s, 'diplomacy', { target: 1, status }, 2)
        const aim = spell === 'banning-foes' ? 60 : 35
        const mannaBefore = s.state.players[0]!.religion!.manna
        order(s, 'cast', { priest: priest.id, spell, x: aim, y: aim })
        expect(s.state.events.some(e => e.type === 'spell-failed')).toBe(true)
        expect(s.state.events.some(e => e.type === 'intervention')).toBe(false)
        expect(s.state.players[0]!.religion!.manna).toBe(mannaBefore)
        expect(s.state.players[0]!.religion!.casts?.[spell] ?? 0).toBe(0)
        expect(archer).toMatchObject({ owner: 2, profession: 'bowman', x: 35, y: 35 })
        expect(archer.effects).toBeUndefined()
        expect(audit(s.context)).toEqual([])
      }
      finally { s.dispose() }
    }
  })
}

test('a refreshed spell stays restorable after nine applications and expires after the last one', () => {
  const { s, priest, archer } = arena('amazon')
  try {
    for (let n = 0; n < 9; n++) order(s, 'cast', { priest: priest.id, spell: 'freeze-foes', x: archer.x, y: archer.y })
    const copy = restore(save(s), PUBLISHED_RULES)
    try {
      expect(archer.effects).toHaveLength(1)
      expect(copy.checksum()).toBe(s.checksum())
      const end = archer.effects![0]!.until
      expect(end).toBe(s.state.tick - 1 + 10 * s.rules.tickRate)
      copy.advance(end - copy.state.tick + 1)
      expect(copy.state.settlers.get(archer.id)?.effects).toBeUndefined()
    }
    finally { copy.dispose() }
  }
  finally { s.dispose() }
})

test('a priest reaches casting distance from a lake center, can stop on the way and resume from a save', () => {
  const rules = GOLD_ENGINEERING
  const lake = { x: 60, y: 40 }
  const map = describeMap(rules, { width: 96, height: 96, base: 'grass', seed: 42, features: [{ kind: 'terrain', id: 'water', ...lake, radius: 6 }] })
  const s = createSession({ rules, map, seed: 42, players: [{ name: 'River', civilization: 'asian', start: { x: 24, y: 24 },
    scenario: { buildings: [{ type: 'castle', x: 24, y: 24 }], settlers: [{ profession: 'priest', x: 29, y: 29 }] } }] })
  try {
    s.state.players[0]!.religion = { manna: 100, produced: 100, promotions: 0, levels: {}, templeLost: false }
    const priest = [...s.state.settlers.values()][0]!
    const request = { priest: priest.id, spell: 'flood-of-fish', ...lake }
    const tile = lake.y * 96 + lake.x
    order(s, 'cast', request)
    s.advance(45)
    expect(priest.cast?.tile).toBe(tile)
    const copy = restore(save(s), PUBLISHED_RULES)
    try {
      order(s, 'cancel-cast', { priest: priest.id })
      s.advance(500)
      expect(priest.cast).toBeUndefined()
      expect(priest.program).toBeNull()
      expect(s.view(1).religion!.manna).toBe(100)
      expect(s.state.map.resourceAmount[tile]).toBe(0)
      order(s, 'cast', request)
      for (const game of [s, copy]) {
        game.advance(1500)
        expect(game.state.map.resourceAmount[tile]).toBeGreaterThan(0)
        expect(game.view(1).religion!.manna).toBe(100 - rules.religion!.interventions!.find(i => i.id === request.spell)!.manna)
        expect(audit(game.context)).toEqual([])
      }
    }
    finally { copy.dispose() }
  }
  finally { s.dispose() }
})

test('a priest order stays private, can be cancelled only by its owner, and preserves the player budget', () => {
  const { s, priest } = arena('roman')
  try {
    s.state.players[0]!.religion!.manna = 15
    const think = () => decideWarfareAndReligion(observe(s, 1), DIFFICULTY_PROFILES.normal)
    expect(think().filter(o => o.type === 'promote' || o.type === 'cast')).toHaveLength(1)
    order(s, 'cast', { priest: priest.id, spell: 'festering-fear', x: 46, y: 46 })
    const panel = snapshot(s, null, '', 1).faith
    expect(panel.priests).toMatchObject([{ id: priest.id, order: { x: 46, y: 46, spell: 'festering-fear' } }])
    const seen = s.view(2).settlers.find(p => p.id === priest.id)
    expect(seen).toBeDefined()
    expect(seen?.cast).toBeUndefined()
    expect(think().some(o => o.type === 'cast' || o.type === 'promote')).toBe(false)
    expect(() => order(s, 'cancel-cast', { priest: priest.id }, 2)).toThrow('Choose one of your priests')
    expect(priest.cast).toBeDefined()
    order(s, 'cancel-cast', { priest: priest.id })
    expect(() => order(s, 'cancel-cast', { priest: priest.id })).toThrow('no intervention')
    expect(s.view(1).religion!.manna).toBe(15)
  }
  finally { s.dispose() }
})

test('the four player menus match all eight faction spells, costs and timed vision', () => {
  for (const race of ['roman', 'egyptian', 'asian', 'amazon']) {
    const { s, priest } = arena(race)
    try {
      const panel = () => snapshot(s, null, '', 1).faith
      expect(panel().spells).toHaveLength(8)
      for (const { id } of panel().spells) for (const language of ['en', 'de', 'fr'] as const)
        expect(t('faith.' + id, language)).not.toBe('faith.' + id)
      expect(panel().spells.map(i => i.id)).toEqual(s.view(1).religion!.interventions.map(i => i.id))
      expect(panel().priests[0]!.order).toBeNull()
      if (race !== 'roman') continue
      const eye = () => panel().spells.find(i => i.id === 'magic-eye')!
      expect(eye()).toMatchObject({ cost: 10, radius: 10, seconds: 6, presence: false })
      order(s, 'cast', { priest: priest.id, spell: 'magic-eye', x: 86, y: 82 })
      expect(eye().cost).toBe(11)
      expect(panel().effects).toMatchObject([{ id: 'magic-eye', x: 86, y: 82, seconds: 6 }])
      expect(snapshot(s, null, '', 1, null, false, true, 0, 2).faith.effects).toEqual([])
      s.advance(6 * s.rules.tickRate)
      expect(panel().effects).toEqual([])
    }
    finally { s.dispose() }
  }
})

test('a late truce protects enemy gold while a priest travels, and declared war makes it a valid target again', () => {
  const rules = GOLD_ENGINEERING
  const map = describeMap(rules, { width: 96, height: 96, seed: 39, base: 'grass', features: [] })
  const target = { x: 65, y: 67 }
  const s = createSession({ rules, seed: 39, map, piles: [{ good: 'gold', amount: 7, ...target }], players: [
    { name: 'Town', civilization: 'amazon', start: { x: 24, y: 24 }, scenario: { buildings: [{ type: 'castle', x: 24, y: 24 }], settlers: [{ profession: 'priest', x: 30, y: 30 }] } },
    { name: 'Fort', civilization: 'roman', start: { x: 72, y: 72 }, scenario: { buildings: [{ type: 'castle', x: 72, y: 72 }], settlers: [] } },
  ] })
  try {
    s.state.players[0]!.religion = { manna: 100, produced: 100, promotions: 0, levels: {}, templeLost: false }
    const priest = [...s.state.settlers.values()][0]!
    const request = { priest: priest.id, spell: 'gold-to-stone', ...target }
    expect(s.view(2).goods.gold).toBe(7)
    order(s, 'cast', request)
    s.advance(25)
    expect(priest.cast).toBeDefined()
    order(s, 'diplomacy', { target: 2, status: 'peace' })
    order(s, 'diplomacy', { target: 1, status: 'peace' }, 2)
    s.advance(1300)
    expect(priest.cast).toBeUndefined()
    expect(s.view(2).goods.gold).toBe(7)
    order(s, 'diplomacy', { target: 2, status: 'war' })
    order(s, 'cast', request)
    expect(s.view(2).goods.stone).toBe(7)
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
})

test('mixed saves reject orders and use counts belonging to another faction', () => {
  const { s, priest } = arena('roman')
  try {
    order(s, 'cast', { priest: priest.id, spell: 'grassland-galore', x: 63, y: 40 })
    const wrongSpell = save(s)
    wrongSpell.state.settlers.find(p => p.id === priest.id)!.cast!.spell = 'freeze-foes'
    expect(() => restore(wrongSpell, PUBLISHED_RULES)).toThrow('intervention order is invalid')
    const wrongHistory = save(s)
    wrongHistory.state.players[0]!.religion!.casts = { 'freeze-foes': 1 }
    expect(() => restore(wrongHistory, PUBLISHED_RULES)).toThrow('religion is invalid')
  }
  finally { s.dispose() }
})

test('Gold 0.5 saves retain earlier targeting and produce the same result on both sides of a restore', () => {
  const prior = PUBLISHED_RULES.find(r => r.id === 'gold-engineering' && r.version === '0.5.0')!
  const { s, priest, archer } = arena('roman', prior)
  try {
    order(s, 'diplomacy', { target: 2, status: 'peace' })
    order(s, 'diplomacy', { target: 1, status: 'peace' }, 2)
    const copy = restore(save(s), PUBLISHED_RULES)
    try {
      for (const game of [s, copy]) {
        expect(game.enqueue({ tick: game.state.tick, player: 1, seq: 3, type: 'cast', priest: priest.id, spell: 'conversion', x: archer.x, y: archer.y })).toBeNull()
        game.advance(1)
      }
      expect(archer.owner).toBe(1)
      expect(copy.checksum()).toBe(s.checksum())
    }
    finally { copy.dispose() }
  }
  finally { s.dispose() }
})
