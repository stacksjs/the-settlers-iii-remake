import { expect, test } from 'bun:test'
import { Room } from '../../app/Multiplayer/Room'
import { SeatReader } from '@stacksjs/ts-game-engine/netcode/seat-frame'
import { createCampaignSession } from '../../resources/game/campaigns'
import { prepareDemolition } from '../../resources/game/demolition'
import type { Session } from '@stacksjs/ts-game-engine/simulation'
import { audit, PUBLISHED_RULES, restore, save } from '@stacksjs/ts-game-engine/simulation'
import { anchors, conserved, order, place, session, site, until } from '../fixtures/engine'

test('a completed workplace remains intact until its one-use confirmation is accepted', () => {
  const s = session({ goods: { plank: 30, stone: 30 } })
  const id = place(s, 'woodcutter', anchors.forest)
  until(s, () => s.state.buildings.get(id)!.phase === 'active', 6000)
  const before = s.checksum(), people = s.state.settlers.size
  const target = prepareDemolition(() => s, 1, id, building => { order(s, 'demolish', { building }); return null })!
  expect(target.name).toBe("Woodcutter's hut")
  expect(s.checksum()).toBe(before)
  expect(target.confirm()).toBeNull()
  expect(s.state.buildings.has(id)).toBe(false)
  expect(s.state.settlers.size).toBe(people)
  expect(conserved(s)).toBe(true)
  expect(audit(s.context)).toEqual([])
  const after = s.checksum()
  expect(target.confirm()).toContain('already been answered')
  expect(s.checksum()).toBe(after)
  expect(s.state.results.filter(result => result.type === 'demolish')).toHaveLength(1)
})

test('abandoning an unfinished site confirmation changes no state or command history', () => {
  const s = session({ goods: { plank: 30, stone: 30 } }), id = place(s, 'sawmill', anchors.west)
  expect(s.state.buildings.get(id)!.phase).not.toBe('active')
  const before = save(s)
  expect(prepareDemolition(() => s, 1, id, () => { throw new Error('Cancellation sent an order') })?.name).toBe('Sawmill')
  expect(save(s)).toEqual(before)
  const target = prepareDemolition(() => s, 1, id, building => { order(s, 'demolish', { building }); return null })!
  expect(target.confirm()).toBeNull()
  expect(s.state.buildings.has(id)).toBe(false)
  expect(conserved(s)).toBe(true)
  expect(audit(s.context)).toEqual([])
})

test('a removed building or replacement session cannot redirect a pending confirmation', () => {
  const s = session({ goods: { plank: 30, stone: 30 } }), first = place(s, 'sawmill', anchors.west), second = place(s, 'woodcutter', anchors.forest)
  let current: Session | null = s
  const send = (building: number) => { order(current!, 'demolish', { building }); return null }
  const removed = prepareDemolition(() => current, 1, first, send)!
  const replaced = prepareDemolition(() => current, 1, second, send)!
  order(s, 'demolish', { building: first })
  const before = s.checksum()
  expect(removed.confirm()).toContain('no longer available')
  expect(s.state.buildings.has(second)).toBe(true)
  expect(s.checksum()).toBe(before)
  current = restore(JSON.parse(JSON.stringify(save(s))), PUBLISHED_RULES)
  expect(current.state.buildings.has(second)).toBe(true)
  const restored = current.checksum()
  expect(replaced.confirm()).toContain('no longer available')
  expect(current.checksum()).toBe(restored)
  expect(current.state.results.filter(result => result.type === 'demolish')).toHaveLength(1)
})

test('unavailable, foreign and castle targets cannot create a confirmation; refused orders cannot repeat', () => {
  const s = session({ goods: { plank: 30, stone: 30 } }), id = place(s, 'woodcutter', anchors.forest)
  const send = () => 'That order was refused.'
  expect(prepareDemolition(() => null, 1, id, send)).toBeNull()
  expect(prepareDemolition(() => s, 1, -1, send)).toBeNull()
  expect(prepareDemolition(() => s, 2, id, send)).toBeNull()
  expect(prepareDemolition(() => s, 1, [...s.state.buildings.values()].find(b => b.type === 'castle')!.id, send)).toBeNull()
  const target = prepareDemolition(() => s, 1, id, send)!, before = s.checksum()
  expect(target.confirm()).toBe('That order was refused.')
  expect(target.confirm()).toContain('already been answered')
  expect(s.checksum()).toBe(before)
})

test('a tower captured while confirmation is open cannot be demolished by its former owner', () => {
  const s = session({ players: [
    { name: 'Rome', civilization: 'roman', start: anchors.castle, scenario: { buildings: [{ type: 'small-tower', x: 30, y: 42 }], settlers: [] } },
    { name: 'Enemy', civilization: 'roman', start: { x: 70, y: 40 }, scenario: { buildings: [], settlers: [{ profession: 'swordsman', x: 32, y: 46 }] } },
  ] })
  expect(s.skipped).toEqual({})
  const tower = [...s.state.buildings.values()].find(b => b.type === 'small-tower')!
  const target = prepareDemolition(() => s, 1, tower.id, () => { throw new Error('Former owner issued demolition') })!
  const soldier = [...s.state.settlers.values()].find(p => p.owner === 2 && p.soldier)!
  order(s, 'attack', { soldiers: [soldier.id], building: tower.id }, 2)
  until(s, () => tower.owner === 2, 1000)
  const before = s.checksum()
  expect(target.confirm()).toContain('no longer available')
  expect(s.checksum()).toBe(before)
  expect(s.state.buildings.has(tower.id)).toBe(true)
  expect(audit(s.context)).toEqual([])
})

test('a confirmation survives verified server updates for the same building and seat', () => {
  const room = new Room('DEMOLISH', { id: 11, name: 'Host' }, 11)
  room.join({ id: 22, name: 'Guest' })
  room.start(11)
  const reader = new SeatReader(1)
  let frame = reader.open(room.snapshotFor(11).envelope)
  const castle = [...frame.state.buildings.values()].find(b => b.owner === 1 && b.type === 'castle')!
  room.submit(11, 'build', { building: 'woodcutter', ...site(frame, 'woodcutter', castle) })
  const tick = () => {
    room.step()
    frame.dispose()
    frame = reader.open(room.turnFor(11))
  }
  tick()
  const hut = [...frame.state.buildings.values()].find(b => b.type === 'woodcutter')!
  const target = prepareDemolition(() => frame, 1, hut.id, building => {
    room.submit(11, 'demolish', { building })
    return null
  }, 'live-seat')!
  tick()
  tick()
  expect(target.confirm()).toBeNull()
  tick()
  expect(frame.state.buildings.has(hut.id)).toBe(false)
  expect(frame.state.buildings.has(castle.id)).toBe(true)
  expect(target.confirm()).toContain('already been answered')
  frame.dispose()
})

test('losing the castle requires a fresh warning before tearing down the last completed tower', () => {
  const { session: s } = createCampaignSession('base-roman-03')
  const castle = [...s.state.buildings.values()].find(b => b.owner === 1 && b.type === 'castle')!
  const tower = place(s, 'small-tower', castle)
  until(s, () => s.state.buildings.get(tower)!.phase === 'active', 3000)
  const siteId = place(s, 'large-tower', castle)
  const ask = () => prepareDemolition(() => s, 1, tower, building => {
    order(s, 'demolish', { building })
    return null
  })!
  const initial = ask()
  expect(initial.lastFort).toBe(false)
  order(s, 'demolish', { building: castle.id })
  expect(initial.confirm()).toContain('last completed fort')
  expect(s.state.buildings.has(tower)).toBe(true)
  expect(prepareDemolition(() => s, 1, siteId, () => null)?.lastFort).toBe(false)
  const final = ask()
  expect(final.lastFort).toBe(true)
  expect(final.confirm()).toBeNull()
  until(s, () => s.view(1).mission?.outcome === 'lost', 40)
  expect(s.view(1).mission?.objectives[0]?.status).toBe('failed')
  expect(audit(s.context)).toEqual([])
  s.dispose()
})
