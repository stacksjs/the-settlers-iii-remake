import { expect, test } from 'bun:test'
import { audit, PUBLISHED_RULES, record, restore, save, verify } from '../../resources/game/engine'
import type { Session } from '../../resources/game/engine'
import { anchors, conserved, order, place, session, until } from '../fixtures/engine'

function destinations(s: Session) {
  return [...s.state.jobs.values()].flatMap(job => job.kind === 'deliver' ? [s.state.stacks.get(job.target)!.building] : [])
}

test('a priority change routes the only plank to the chosen site and retains the rest of the queue after saving and replaying', () => {
  const s = session({ goods: { plank: 1 }, settlers: { carrier: 8 } })
  s.advance(1)
  const a = place(s, 'woodcutter', anchors.west)
  const b = place(s, 'woodcutter', anchors.east)
  const c = place(s, 'woodcutter', anchors.north)
  expect(destinations(s)).toEqual([])
  const normal = restore(save(s), PUBLISHED_RULES)
  try {
    normal.advance(1)
    expect(destinations(normal)).toEqual([a])
    const recorder = record(s)
    const promote = (seq: number, building: number) => {
      expect(recorder.enqueue({ type: 'prioritize-site', building, player: 1, seq, tick: s.state.tick })).toBeNull()
      recorder.advance(1)
      expect(s.state.results.at(-1)?.ok).toBe(true)
    }
    const queue = (game: Session) => [...game.state.buildings.values()].filter(b => b.phase !== 'active').sort((x, y) => x.order - y.order).map(b => b.id)
    promote(10, c)
    expect(queue(s)).toEqual([c, a, b])
    expect(destinations(s)).toEqual([c])
    promote(11, c)
    expect(queue(s)).toEqual([c, a, b])
    promote(12, b)
    expect(queue(s)).toEqual([b, c, a])
    expect(destinations(s)).toEqual([c])
    const copy = restore(JSON.parse(JSON.stringify(save(s))), PUBLISHED_RULES)
    try {
      expect(queue(copy)).toEqual([b, c, a])
      recorder.advance(300)
      copy.advance(300)
      expect(copy.checksum()).toBe(s.checksum())
      expect([...s.state.stacks.values()].some(st => st.building === c && st.good === 'plank' && st.amount === 1)).toBe(true)
      expect(verify(recorder.replay(), PUBLISHED_RULES)).toMatchObject({ ok: true, checksum: s.checksum() })
      expect(conserved(s)).toBe(true)
      expect(audit(s.context)).toEqual([])
    }
    finally { copy.dispose() }
  }
  finally { normal.dispose(); s.dispose() }
})

test('an active building, a foreign site, and an invalid id cannot change site priority', () => {
  const s = session({ players: [
    { name: 'West', civilization: 'roman', start: anchors.castle },
    { name: 'East', civilization: 'roman', start: { x: 80, y: 80 } },
  ] })
  try {
    const castle = s.view(1).buildings.find(b => b.type === 'castle')!.id
    const foreign = place(s, 'woodcutter', { x: 71, y: 80 }, 2)
    const own = place(s, 'woodcutter', anchors.west)
    const prior = [...s.state.buildings.values()].map(b => b.order)
    for (const building of [castle, foreign, -1, String(own)]) expect(() => order(s, 'prioritize-site', { building })).toThrow(/unfinished site|not yours/)
    expect([...s.state.buildings.values()].map(b => b.order)).toEqual(prior)
    until(s, () => s.state.buildings.get(own)!.phase === 'active', 6000)
    expect(() => order(s, 'prioritize-site', { building: own })).toThrow(/unfinished site/)
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
}, 20000)

test('priority selects the next builder, preserves a busy crew and handles tied site slots in a save', () => {
  const source = session({ goods: { stone: 12, plank: 12, hammer: 2 }, settlers: { carrier: 16 } })
  try {
    order(source, 'settings', { settings: { builderLimit: 0 } })
    const first = place(source, 'woodcutter', anchors.west)
    const second = place(source, 'woodcutter', anchors.east)
    until(source, () => [...source.state.stacks.values()].filter(p => p.role === 'construction').reduce((sum, pile) => sum + pile.amount, 0) === 8, 1200)
    source.state.buildings.get(second)!.order = source.state.buildings.get(first)!.order
    const s = restore(save(source), PUBLISHED_RULES)
    try {
      const a = s.state.buildings.get(first)!, b = s.state.buildings.get(second)!
      order(s, 'prioritize-site', { building: second })
      expect(b.order).toBeLessThan(a.order)
      order(s, 'settings', { settings: { builderLimit: 1 } })
      until(s, () => !!(a.workers.length || b.workers.length), 100)
      expect(a.workers).toHaveLength(0)
      expect(b.workers).toHaveLength(1)
      const builder = b.workers[0]!
      order(s, 'prioritize-site', { building: first })
      expect(b.workers).toEqual([builder])
      until(s, () => b.phase === 'active', 1000)
      until(s, () => a.workers.includes(builder), 200)
      expect(conserved(s)).toBe(true)
      expect(audit(s.context)).toEqual([])
    }
    finally { s.dispose() }
  }
  finally { source.dispose() }
})
