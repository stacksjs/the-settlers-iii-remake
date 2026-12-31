import { expect, test } from 'bun:test'
import { CampaignProgress } from '../../resources/game/campaigns'
import { audit, PUBLISHED_RULES, save, verify } from '@stacksjs/ts-game-engine/simulation'
import { createLocalGame, restoreLocalGame } from '../../resources/game/local-game'
import { createSaveCopy, openSaveCopy } from '../../resources/game/saved-games'
import { createTroops, marchingParty, troopRoster } from '@stacksjs/ts-game-engine/command/troops'
import { fieldHospital } from '../fixtures/field-hospital'
import { fieldOrders } from '../fixtures/field-orders'
import { frontier } from '../fixtures/frontier'

test('groups belong to the saved settlement, while the current selection and replay remain independent', () => {
  const { s, swords, bow } = fieldOrders()
  const game = createLocalGame(s)
  const before = s.checksum()
  game.startRecording()
  game.troops.band(swords)
  game.troops.key(1, { alt: true })
  game.troops.toggle(bow)
  game.troops.toggle(swords[0]!)
  game.troops.key(9, { alt: true })
  expect(game.troops.selected()).toEqual([swords[1]!, bow])
  const text = game.save(), progress = new CampaignProgress()
  const named = createSaveCopy('West', 'Two groups', text, progress)
  game.troops.clear()
  game.troops.key(1, { alt: true })
  expect(game.troops.groupSizes()[0]).toBe(0)
  expect(s.checksum()).toBe(before)
  expect(game.recording()?.submissions).toEqual([])
  expect(JSON.stringify(game.recording())).not.toContain('"groups"')
  for (const copy of [restoreLocalGame(text), openSaveCopy(named, progress).game]) {
    expect(copy.session.checksum()).toBe(before)
    expect(copy.troops.selected()).toEqual([])
    expect(copy.troops.groupSizes()).toEqual([2, 0, 0, 0, 0, 0, 0, 0, 2])
    expect(copy.troops.key(9)).toBeNull()
    expect(copy.troops.selected()).toEqual([swords[1]!, bow])
    copy.troops.key(1)
    expect(copy.troops.selected()).toEqual(swords)
    expect(copy.troops.key(1)).not.toBeNull()
    copy.session.dispose()
  }
  const legacy = restoreLocalGame(JSON.stringify(save(s)))
  expect(legacy.troops.groupSizes()).toEqual(Array(9).fill(0))
  legacy.session.dispose()
  game.troops.key(9)
  const order = game.troops.order({ x: 46, y: 50 }, { ctrl: true })!
  expect(game.send(order.type, order)).toBeNull()
  game.advance(15)
  expect(verify(game.stopRecording()!, PUBLISHED_RULES)).toMatchObject({ ok: true, checksum: s.checksum() })
  expect(audit(s.context)).toEqual([])
  s.dispose()
})

test('a foreign soldier, civilian, duplicate or missing soldier cannot enter a saved group', () => {
  const { s, soldier, rival, hut } = fieldHospital()
  const game = createLocalGame(s)
  game.troops.band([soldier.id, hut.worker, rival.id])
  game.troops.key(1, { alt: true })
  const saved = JSON.parse(game.save())
  expect(saved.local.groups[0]).toEqual([soldier.id])
  for (const group of [[rival.id], [hut.worker], [soldier.id, soldier.id], [-1], [null], 'invalid']) {
    saved.local.groups[0] = group
    expect(() => restoreLocalGame(JSON.stringify(saved))).toThrow(/group/)
  }
  saved.local.groups = Array(10).fill([])
  expect(() => restoreLocalGame(JSON.stringify(saved))).toThrow(/group/)
  s.dispose()
})

test('a recalled group centers on a real member when its patrols are far apart', () => {
  const { s, soldier } = fieldHospital()
  const troops = createTroops(() => s, 1)
  const pike = [...s.state.settlers.values()].find(p => p.profession === 'pikeman')!
  troops.band([soldier.id, pike.id])
  troops.key(4, { alt: true })
  troops.clear()
  troops.key(4)
  expect(troops.key(4)).toEqual({ x: soldier.x, y: soldier.y })
  s.dispose()
})

test('only field troops are marked in bulk, a retreat does not get overwritten and other players stay private', () => {
  const { s, soldier, hut } = fieldHospital()
  const game = createLocalGame(s)
  game.troops.field()
  expect(game.troops.selected()).toEqual([soldier.id])
  expect(game.send('seek-healing', { soldier: soldier.id })).toBeNull()
  const roster = troopRoster(s, 1, game.troops.selected())
  expect(roster).toHaveLength(2)
  expect(roster.find(p => p.id === soldier.id)).toMatchObject({ health: 90, full: 100, marked: true, duty: 'healing', destination: '28, 55' })
  expect(roster.find(p => p.profession === 'pikeman')).toMatchObject({ duty: 'inside', marked: false })
  game.troops.field()
  expect(game.troops.selected()).toEqual([])
  expect(soldier.soldier?.treatment).toBe(hut.id)
  s.dispose()
})

test('a mixed selection respects the last guard and reports the actual number that can depart', () => {
  const { s, castle } = frontier()
  const guards = [...s.state.settlers.values()].filter(p => p.inside === castle.id).map(p => p.id)
  expect(marchingParty(s, 1, guards)).toEqual(guards.slice(0, 2))
  const game = createLocalGame(s)
  expect(game.send('move-soldiers', { soldiers: marchingParty(s, 1, guards), x: 40, y: 54, mode: 'patrol' })).toBeNull()
  const rows = troopRoster(s, 1, guards)
  expect(rows.filter(p => p.duty === 'inside')).toHaveLength(1)
  expect(rows.filter(p => p.duty === 'patrol').map(p => p.destination)).toEqual(['40, 54', '40, 54'])
  expect(marchingParty(s, 1, guards)).toEqual(guards.slice(0, 2))
  expect(audit(s.context)).toEqual([])
  s.dispose()
})

test('patrol and waypoints aimed inside a castle use its door and stay active after the march', () => {
  const { s, swords } = fieldOrders()
  const game = createLocalGame(s)
  const target = { x: 38, y: 37 }
  game.troops.band(swords)
  const waypoint = game.troops.order(target, { shift: true })!
  expect(waypoint).toMatchObject({ type: 'move-soldiers', x: 39, y: 43, append: true })
  const patrol = game.troops.order(target, { alt: true })!
  expect(patrol).toMatchObject({ x: 39, y: 43, mode: 'patrol' })
  expect(game.send(patrol.type, patrol)).toBeNull()
  const copy = restoreLocalGame(game.save())
  for (const world of [s, copy.session]) {
    const visits = new Set<number>()
    for (let i = 0; i < 350; i++) {
      world.advance(1)
      for (const id of swords) {
        const p = world.state.settlers.get(id)!
        if (p.x === 39 && p.y === 43) visits.add(id)
      }
    }
    expect(visits.size).toBe(2)
    expect(troopRoster(world, 1, swords).filter(p => p.duty === 'patrol')).toHaveLength(2)
    expect(audit(world.context)).toEqual([])
  }
  expect(copy.session.checksum()).toBe(s.checksum())
  copy.session.dispose()
  s.dispose()
})

test('an unseen fort cannot influence the coordinates of a move or waypoint', () => {
  const { s, soldier } = fieldHospital()
  const fort = [...s.state.buildings.values()].find(b => b.owner === 2)!
  const troops = createTroops(() => s, 1)
  troops.band([soldier.id])
  for (const mods of [{}, { ctrl: true }, { shift: true }, { alt: true }])
    expect(troops.order(fort, mods)).toMatchObject({ type: 'move-soldiers', x: fort.x, y: fort.y })
  s.dispose()
})
