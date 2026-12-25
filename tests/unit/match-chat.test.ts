import { afterEach, expect, test } from 'bun:test'
import { RoomError, roomOptions, sessionFromSnapshot } from '../../app/Multiplayer/Room'
import { Rooms } from '../../app/Multiplayer/Rooms'
import { newerChat, type ChatPolicy } from '../../resources/game/match-chat'

let now = 0
const events: { code: string, event: string, data: unknown, team?: number }[] = []
const sessions: Rooms[] = []
function lobby(chat: ChatPolicy = 'all') {
  const registry = new Rooms((code, event, data, team) => events.push({ code, event, data, team }), () => now)
  sessions.push(registry)
  const room = registry.create({ id: 101, name: 'Oak' }, 7, { maxPlayers: 4, chat })
  const { code } = room
  registry.join(code, { id: 202, name: 'Pine' })
  registry.join(code, { id: 303, name: 'Ash' }, { team: 1 })
  registry.join(code, { id: 404, name: 'Fir' }, { team: 2 })
  return { registry, room, code }
}
afterEach(() => {
  for (const registry of sessions.splice(0)) registry.dispose()
  events.length = 0
  now = 0
})

test('team messages reach only starting teammates and never enter match state or room broadcasts', () => {
  const { registry, room, code } = lobby()
  expect(() => registry.postChat(code, 101, 'team', 'Wait')).toThrow('started')
  registry.start(code, 101)
  const before = room.networkSave()
  registry.postChat(code, 101, 'team', '  Cover my bridge  ')
  registry.postChat(code, 202, 'team', 'Take the hill')
  registry.postChat(code, 404, 'all', 'Good luck!')
  expect(registry.readChat(code, 303)).toEqual({
    team: [{ id: 1, player: 1, text: 'Cover my bridge', turn: 0 }],
    all: [{ id: 1, player: 4, text: 'Good luck!', turn: 0 }],
  })
  expect(registry.readChat(code, 101)).toEqual(registry.readChat(code, 303))
  expect(registry.readChat(code, 404).team.map(m => m.text)).toEqual(['Take the hill'])
  expect(events.filter(e => e.event === 'chat').map(e => e.team)).toEqual([1, 2, undefined])
  expect(JSON.stringify(events)).not.toContain('Cover my bridge')
  expect(JSON.stringify(room.describe())).not.toContain('Take the hill')
  expect(room.networkSave()).toEqual(before)
  expect(room.step().commands).toEqual([])
  expect(() => registry.readChat(code, 505)).toThrow(RoomError)
  expect(() => registry.postChat(code, 505, 'all', 'Hi')).toThrow(RoomError)
})

test('disabled, team-only and solo seats cannot send to a forbidden audience', () => {
  expect(() => roomOptions({ chat: 'nearby' })).toThrow('Invalid chat policy')
  const disabled = lobby('off')
  disabled.registry.start(disabled.code, 101)
  expect(disabled.registry.readChat(disabled.code, 202)).toEqual({ team: [], all: [] })
  for (const scope of ['team', 'all'])
    expect(() => disabled.registry.postChat(disabled.code, 101, scope, 'Hi')).toThrow(RoomError)
  const { registry, code } = lobby('team')
  registry.leave(code, 303)
  registry.start(code, 101)
  expect(() => registry.postChat(code, 101, 'team', 'Alone')).toThrow('teammate')
  expect(() => registry.postChat(code, 202, 'all', 'Hello')).toThrow(RoomError)
  registry.disconnect(code, 101)
  registry.postChat(code, 202, 'team', 'Waiting')
  expect(registry.readChat(code, 404).team[0]?.text).toBe('Waiting')
  const copy = registry.networkSave(code, 101)
  const other = new Rooms(() => {})
  sessions.push(other)
  const restored = other.restoreMatch({ id: 101, name: 'Oak' }, copy)
  expect(restored.describe().chat).toBe('team')
  expect(other.readChat(code, 202)).toEqual({ all: [], team: [] })
  expect(() => other.postChat(code, 202, 'all', 'Hello')).toThrow(RoomError)
})

test('a completed duel preserves earlier messages and refuses new ones', () => {
  const registry = new Rooms(() => {})
  sessions.push(registry)
  const room = registry.create({ id: 101, name: 'Oak' }, 11)
  const { code } = room
  registry.join(code, { id: 202, name: 'Birch' })
  registry.start(code, 101)
  registry.postChat(code, 202, 'all', 'Well played')
  const mirror = sessionFromSnapshot(room.snapshot().envelope)
  const castle = [...mirror.state.buildings.values()].find(b => b.owner === 2 && b.type === 'castle')!
  mirror.dispose()
  room.submit(202, 'demolish', { building: castle.id })
  for (let i = 0; i < 40 && room.status === 'running'; i++) registry.tick(room)
  expect(room.status).toBe('over')
  expect(() => registry.postChat(code, 101, 'all', 'Late')).toThrow('ended')
  expect(registry.readChat(code, 101).all.map(m => m.text)).toEqual(['Well played'])
})

test('overlapping replies cannot roll back a newer team or public conversation', () => {
  const { registry, code } = lobby()
  registry.start(code, 101)
  const first = registry.postChat(code, 101, 'team', 'West bank')
  const second = registry.postChat(code, 303, 'team', 'Understood')
  const third = registry.postChat(code, 404, 'all', 'Hello')
  expect(newerChat(second, first)).toEqual(second)
  expect(newerChat(second, third)).toEqual(registry.readChat(code, 101))
  expect(newerChat(second, second)).toEqual(second)
})

test('chat limits apply per sender across both audiences and history stays bounded', () => {
  const { registry, code } = lobby()
  registry.start(code, 101)
  for (const text of [null, 7, {}, '   ', '\n', 'a'.repeat(241), '\u200b']) {
    expect(() => registry.postChat(code, 101, 'all', text)).toThrow(RoomError)
  }
  expect(() => registry.postChat(code, 101, 'other', 'hello')).toThrow(RoomError)
  for (let n = 1; n <= 5; n++) registry.postChat(code, 101, 'all', String(n))
  expect(() => registry.postChat(code, 101, 'team', '6')).toThrow('wait')
  registry.postChat(code, 303, 'team', 'Ready')
  for (let n = 6; n <= 56; n++) {
    now += 10000
    registry.postChat(code, 101, 'all', String(n))
  }
  const log = registry.readChat(code, 303)
  expect(log.all).toHaveLength(50)
  expect(log.all[0]?.id).toBe(7)
  expect(log.team[0]?.text).toBe('Ready')
  log.all.pop()
  expect(registry.readChat(code, 303).all).toHaveLength(50)
})
