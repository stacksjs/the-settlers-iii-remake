import type { Session } from '../../resources/game/engine'
import { expect, test } from 'bun:test'
import { audit, createSession, PUBLISHED_RULES, restore, save } from '../../resources/game/engine'
import { scene } from '../../resources/game/scene'
import { visibleInvaders } from '../../resources/game/minimap'
import { anchors, conserved, landscape, order, rules, until } from '../fixtures/engine'
import { borderPost, lookout, stash } from '../fixtures/thieves'

function recruit(s: Session) {
  expect(s.skipped).toEqual({})
  order(s, 'thieves', { count: 1 })
  return [...s.state.settlers.values()].find(p => p.owner === 1 && p.thief)!
}

test('a thief who scouts before looting returns to friendly ground after a save in flight', () => {
  const s = borderPost()
  try {
    const t = recruit(s)
    order(s, 'thief', { thief: t.id, ...lookout })
    until(s, () => !t.program, 1000)
    expect(s.state.map.owner[t.y * 96 + t.x]).toBe(2)
    order(s, 'thief', { thief: t.id, ...stash, steal: true })
    until(s, () => t.cargo === 'plank' && t.action === 'walking', 1000)
    const copy = restore(save(s), PUBLISHED_RULES)
    try {
      s.advance(1400)
      copy.advance(1400)
      expect(t.cargo).toBeNull()
      expect(s.state.map.owner[t.y * 96 + t.x]).toBe(1)
      expect(s.state.ledger[1]!.gained).toEqual({ plank: 1 })
      expect(s.state.ledger[2]!.lost).toEqual({ plank: 1 })
      expect(s.state.events.filter(e => e.type === 'thief-delivered')).toHaveLength(1)
      expect(copy.checksum()).toBe(s.checksum())
      expect(audit(copy.context)).toEqual([])
      expect(conserved(s, 1) && conserved(s, 2)).toBe(true)
    }
    finally { copy.dispose() }
  }
  finally { s.dispose() }
})

test('recall interrupts a raid mid-step and only the requested thief returns to carrying', () => {
  const s = borderPost()
  try {
    const first = recruit(s)
    order(s, 'thieves', { count: 1 })
    const t = [...s.state.settlers.values()].find(p => p.thief && p.id !== first.id)!
    order(s, 'thief', { thief: t.id, ...stash, steal: true })
    until(s, () => t.x >= lookout.x && t.action === 'walking' && t.step === 2, 1000)
    const step = t.next
    expect(() => order(s, 'recall-thief', { thief: t.id }, 2)).toThrow('Choose one of your thieves')
    order(s, 'recall-thief', { thief: t.id })
    expect(t.next).toBe(step)
    expect(s.view(1).settlers.find(p => p.id === t.id)?.thief).toMatchObject({ returning: true, stealing: false })
    const other = s.view(2).settlers.find(p => p.id === t.id)
    expect(other?.profession).toBe('carrier')
    expect(other?.thief).toBeUndefined()
    expect(scene(s, { player: 2 }).find(item => item.kind === 'settler' && item.entity === t.id)?.health).toBeUndefined()
    expect(visibleInvaders(s.view(2))).toEqual([])
    expect(() => order(s, 'dismiss', { profession: 'thief', count: 1, settler: t.id })).toThrow('No idle thief')
    until(s, () => !t.program && t.action === 'idle', 1000)
    order(s, 'dismiss', { profession: 'thief', count: 1, settler: t.id })
    expect(t.profession).toBe('carrier')
    expect(first.profession).toBe('thief')
    expect(s.state.ledger[2]!.lost?.plank ?? 0).toBe(0)
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
})

test('another settler standing on the pile does not trap a thief in a loop', () => {
  const s = borderPost(rules, true)
  try {
    const t = recruit(s)
    order(s, 'thief', { thief: t.id, ...stash, steal: true })
    s.advance(1100)
    expect(s.state.ledger[1]!.gained?.plank).toBe(1)
    expect(t.cargo).toBeNull()
    expect(s.view(2).settlers.some(p => p.x === stash.x && p.y === stash.y && p.owner === 2)).toBe(true)
    expect(conserved(s, 1) && conserved(s, 2)).toBe(true)
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
})

test('an empty raid does not reveal or pursue a concealed pile across the border', () => {
  const s = borderPost()
  try {
    const t = recruit(s)
    order(s, 'thief', { thief: t.id, x: 59, y: 46, steal: true })
    s.advance(1000)
    expect(s.state.ledger[2]!.lost?.plank ?? 0).toBe(0)
    expect(s.view(1).explored[stash.y * 96 + stash.x]).toBe(0)
    expect(s.state.events.some(e => e.type === 'thief-empty')).toBe(true)
  }
  finally { s.dispose() }
})

test('a second raid cannot replace cargo in transit and a recall still brings it home', () => {
  const s = borderPost()
  try {
    const t = recruit(s)
    order(s, 'thief', { thief: t.id, ...stash, steal: true })
    until(s, () => !!t.cargo, 1000)
    expect(() => order(s, 'thief', { thief: t.id, ...stash, steal: true })).toThrow('Bring the first good home')
    order(s, 'recall-thief', { thief: t.id })
    until(s, () => !t.cargo, 1000)
    expect(s.state.ledger[2]!.lost).toEqual({ plank: 1 })
    expect(conserved(s, 1) && conserved(s, 2)).toBe(true)
  }
  finally { s.dispose() }
})

test('an idle thief outside the border cannot become a stranded carrier', () => {
  const s = borderPost()
  try {
    const t = recruit(s)
    order(s, 'thief', { thief: t.id, ...lookout })
    until(s, () => !t.program, 1000)
    expect(() => order(s, 'dismiss', { profession: 'thief', count: 1 })).toThrow('No idle thief')
    expect(t.profession).toBe('thief')
  }
  finally { s.dispose() }
})

function isolated(guards: number) {
  const river = Array.from({ length: 96 }, (_, y) => ({ kind: 'terrain' as const, id: 'water', x: 66, y, radius: 0 }))
  return createSession({
    rules, map: landscape(river), seed: 17,
    players: [
      { name: 'Rome', civilization: 'roman', start: anchors.castle, scenario: {
        buildings: [{ type: 'castle', ...anchors.castle }], settlers: [{ profession: 'thief', ...stash }],
      } },
      { name: 'Guards', civilization: 'roman', start: { x: 80, y: 40 }, scenario: {
        buildings: [{ type: 'castle', x: 80, y: 40 }],
        settlers: Array.from({ length: guards }, (_, i) => ({ profession: 'swordsman', x: 74 + i, y: 47 })),
      } },
    ],
    piles: [{ good: 'plank', ...stash, amount: 2 }],
  })
}

test('across a river cargo stays in hand and one warning survives a save', () => {
  const s = isolated(0)
  try {
    const t = [...s.state.settlers.values()].find(p => p.thief)!
    order(s, 'thief', { thief: t.id, ...stash, steal: true })
    expect(t.cargo).toBe('plank')
    expect(t.diagnostic).toBe('no route home')
    expect(() => order(s, 'recall-thief', { thief: t.id })).toThrow('No route')
    const copy = restore(save(s), PUBLISHED_RULES)
    try {
      copy.advance(300)
      expect(copy.state.settlers.get(t.id)?.cargo).toBe('plank')
      expect(copy.state.events.filter(e => e.type === 'thief-stranded')).toHaveLength(1)
      expect(audit(copy.context)).toEqual([])
    }
    finally { copy.dispose() }
  }
  finally { s.dispose() }
})

test('guards expose a raider without revealing orders and death leaves the actual stolen good', () => {
  // Some swordsmen take posts inside the castle. Leave a field patrol outside.
  const s = isolated(6)
  try {
    const t = [...s.state.settlers.values()].find(p => p.thief)!
    order(s, 'thief', { thief: t.id, ...stash, steal: true })
    expect(t.cargo).toBe('plank')
    expect(visibleInvaders(s.view(2)).some(u => u.id === t.id)).toBe(true)
    expect(s.view(2).settlers.find(p => p.id === t.id)?.thief).toBeUndefined()
    expect(scene(s, { player: 2 }).find(i => i.kind === 'settler' && i.entity === t.id)?.health).toBeGreaterThan(0)
    until(s, () => !s.state.settlers.has(t.id), 2000)
    const drops = [...s.state.stacks.values()].filter(p => p.good === 'plank' && p.amount)
    expect(drops.map(p => [p.owner, p.amount]).sort()).toEqual([[1, 1], [2, 1]])
    expect(s.state.events.some(e => e.type === 'thief-delivered')).toBe(false)
    expect(conserved(s, 1) && conserved(s, 2)).toBe(true)
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
})

test('a saved 0.28.0 settlement retains the earlier order policy', () => {
  const profile = PUBLISHED_RULES.find(p => p.id === rules.id && p.version === '0.28.0')!
  const s = borderPost(profile)
  try {
    const t = recruit(s)
    order(s, 'thief', { thief: t.id, ...lookout })
    until(s, () => !t.program, 1000)
    order(s, 'thief', { thief: t.id, ...stash, steal: true })
    expect(t.thief?.home).toBe(lookout.y * 96 + lookout.x)
    const copy = restore(save(s), PUBLISHED_RULES)
    try {
      expect(copy.rules.thiefOrders).toBeUndefined()
      expect(() => order(copy, 'recall-thief', { thief: t.id })).toThrow('no thief recall')
    }
    finally { copy.dispose() }
  }
  finally { s.dispose() }
})

test.each(['peace', 'ally'])('an agreement of %s during approach protects the other settlement', (status) => {
  const s = borderPost()
  try {
    const t = recruit(s)
    order(s, 'thief', { thief: t.id, ...stash, steal: true })
    order(s, 'diplomacy', { target: 2, status })
    order(s, 'diplomacy', { target: 1, status }, 2)
    s.advance(1200)
    expect(s.state.ledger[2]!.lost?.plank ?? 0).toBe(0)
    expect(s.state.events.some(e => e.type === 'thief-empty')).toBe(true)
    expect(t.cargo).toBeNull()
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
})
