import { expect, test } from 'bun:test'
import { record } from '@stacksjs/ts-game-engine/simulation'
import { createTimeline } from '../../resources/game/replay-viewer'
import { anchors, session } from '../fixtures/engine'

function finishSeek(timeline: ReturnType<typeof createTimeline>) {
  let count = 0
  while (timeline.status().destination !== null && count++ < 200) timeline.advance(0)
  expect(timeline.status().destination).toBeNull()
}

test('order jumps use execution ticks, include queued orders and restore the verified camera target on rewind', () => {
  const s = session()
  s.advance(7)
  expect(s.enqueue({ tick: 10, player: 1, seq: 0, type: 'build', building: 'woodcutter', ...anchors.west })).toBeNull()
  const r = record(s)
  expect(r.enqueue({ tick: 15, player: 1, seq: 3, type: 'build', building: 'sawmill', ...anchors.north })).toBeNull()
  expect(r.enqueue({ tick: 10, player: 1, seq: 1, type: 'settings', settings: { carrierRatio: 45 }, x: 15, y: 22 })).toBeNull()
  expect(r.enqueue({ tick: 30, player: 1, seq: 4, type: 'build', building: 'woodcutter', ...anchors.east })).toBeNull()
  r.advance(12)
  const tape = r.replay()
  const timeline = createTimeline(tape)
  try {
    expect(timeline.status()).toMatchObject({ tick: 7, previousOrder: null, nextOrder: 11, focus: null })
    timeline.seek(11)
    finishSeek(timeline)
    expect(timeline.status()).toMatchObject({ previousOrder: null, nextOrder: 16, focus: { ...anchors.west, tick: 10 } })
    timeline.seek(19)
    finishSeek(timeline)
    expect(timeline.status()).toMatchObject({ previousOrder: 16, nextOrder: null, finished: true, failed: false, focus: { ...anchors.north, tick: 15 } })
    expect(timeline.world().checksum()).toBe(s.checksum())
    timeline.seek(14)
    finishSeek(timeline)
    expect(timeline.status()).toMatchObject({ previousOrder: 11, nextOrder: 16, focus: { ...anchors.west, tick: 10 } })
    timeline.seek(7)
    expect(timeline.status()).toMatchObject({ focus: null, order: '' })
  }
  finally { timeline.dispose(); s.dispose() }
})

test('the camera ignores enemy orders and cannot reveal a hidden building through a refused attack', () => {
  const s = session({ players: [
    { name: 'West', civilization: 'roman', start: anchors.castle, settlers: { swordsman: 1 } },
    { name: 'East', civilization: 'roman', start: { x: 85, y: 80 }, settlers: { swordsman: 1 } },
  ] })
  const castle = [...s.state.buildings.values()].find(b => b.owner === 2 && b.type === 'castle')!
  const soldier = [...s.state.settlers.values()].find(u => u.owner === 2 && u.soldier)!
  const own = [...s.state.settlers.values()].find(u => u.owner === 1 && u.soldier)!
  expect(s.view(1).buildings.some(b => b.id === castle.id)).toBe(false)
  const r = record(s)
  expect(r.enqueue({ tick: 0, player: 2, seq: 0, type: 'move-soldiers', soldiers: [soldier.id], x: 63, y: 39 })).toBeNull()
  expect(r.enqueue({ tick: 1, player: 1, seq: 0, type: 'attack', soldiers: [own.id], building: castle.id })).toBeNull()
  r.advance(4)
  const timeline = createTimeline(r.replay())
  expect(timeline.status().nextOrder).toBe(2)
  timeline.seek(4)
  finishSeek(timeline)
  expect(timeline.status().order).toContain('refused')
  expect(timeline.status().focus).toBeNull()
  expect(timeline.status().failed).toBe(false)
  expect(s.state.results.find(r => r.player === 1)?.reason).toContain('visible enemy')
  timeline.dispose()
  s.dispose()
})

test('legacy playback jumps to the first verified frame after execution', () => {
  const s = session()
  const r = record(s)
  r.advance(3)
  expect(r.enqueue({ tick: 3, player: 1, seq: 1, type: 'build', building: 'woodcutter', ...anchors.west })).toBeNull()
  r.advance(4)
  const tape = r.replay()
  const timeline = createTimeline({ ...tape, version: 1, commands: tape.submissions.map(row => row.command) })
  expect(timeline.status().nextOrder).toBe(4)
  timeline.seek(4)
  finishSeek(timeline)
  expect(timeline.status().focus).toEqual({ ...anchors.west, tick: 3 })
  timeline.seek(7)
  finishSeek(timeline)
  expect(timeline.world().checksum()).toBe(s.checksum())
  timeline.dispose()
  s.dispose()
})

test('seeking to an order stops before following a divergent command', () => {
  const s = session()
  const r = record(s)
  expect(r.enqueue({ tick: 42, player: 1, seq: 0, type: 'build', building: 'woodcutter', ...anchors.west })).toBeNull()
  r.advance(50)
  const tape = r.replay()
  tape.checksums[42] = tape.checksums[42] === 'ffffffff' ? '00000000' : 'ffffffff'
  const timeline = createTimeline(tape)
  timeline.seek(43)
  finishSeek(timeline)
  expect(timeline.status()).toMatchObject({ failed: true, finished: true, focus: null, order: '' })
  expect(timeline.status().status).toContain('stopped at tick 42')
  timeline.dispose()
  s.dispose()
})
