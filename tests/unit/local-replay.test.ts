import { expect, test } from 'bun:test'
import { createCampaignSession } from '../../resources/game/campaigns'
import { createReplayPlayer, PUBLISHED_RULES, verify } from '@stacksjs/ts-game-engine/simulation'
import { createLocalGame, restoreLocalGame } from '../../resources/game/local-game'
import { createTimeline, readReplayFile } from '../../resources/game/replay-viewer'
import { playEconomy } from '../fixtures/campaign-economy'

test('recorded player orders and AI decisions reproduce a campaign victory without changing the live session', () => {
  const { session, spec } = createCampaignSession('base-roman-02')
  const game = createLocalGame(session)
  const control = restoreLocalGame(game.save())
  try {
    game.startRecording()
    expect(() => game.startRecording()).toThrow(/already/)
    playEconomy(game, spec)
    playEconomy(control, spec)
    const replay = game.recording()!
    expect(JSON.parse(game.save())).toEqual(JSON.parse(control.save()))
    expect(replay.submissions.some(s => s.command.player === 1)).toBe(true)
    expect(replay.submissions.some(s => s.command.player === 2)).toBe(true)
    expect(replay.checksums.length).toBe(session.state.tick)
    const player = createReplayPlayer(JSON.parse(JSON.stringify(replay)), PUBLISHED_RULES)
    try {
      expect(player.world().state.tick).toBe(0)
      expect(player.advance(10).result).toBeNull()
      expect(player.world().state.tick).toBe(10)
      expect(player.advance(1000).result).toEqual({ ok: true, ticks: replay.end, checksum: session.checksum() })
      expect(player.world().view(1).mission?.outcome).toBe('won')
      expect(player.world().checksum()).toBe(session.checksum())
    }
    finally { player.dispose() }
    expect(() => player.world()).toThrow(/disposed/)
    expect(session.view(1).mission?.outcome).toBe('won')
    expect(game.stopRecording()).toEqual(replay)
    game.advance(5)
    expect(game.recording()).toBeNull()
    expect(replay.end).toBe(session.state.tick - 5)
  }
  finally { session.dispose(); control.session.dispose() }
}, 30000)

test('a recording can begin after a load and pinpoints an altered order on the absolute timeline', () => {
  const first = createLocalGame(createCampaignSession('base-roman-01').session)
  first.advance(34)
  const game = restoreLocalGame(first.save())
  first.session.dispose()
  try {
    game.startRecording()
    game.advance(7)
    expect(game.send('settings', { settings: { carrierRatio: 50 } })).toBeNull()
    game.advance(4)
    const replay = game.stopRecording()!
    expect(replay.start.tick).toBe(34)
    expect(verify(replay, PUBLISHED_RULES).ok).toBe(true)
    const order = replay.submissions.find(s => s.command.player === 1)!
    order.command = { ...order.command, type: 'settings', settings: { carrierRatio: 70 } }
    const player = createReplayPlayer(replay, PUBLISHED_RULES)
    try {
      const result = player.advance(100)
      expect(result.result).toMatchObject({ ok: false, tick: 41, reason: 'divergence' })
      expect(player.advance(1)).toEqual(result)
      expect(player.world().state.tick).toBe(42)
    }
    finally { player.dispose() }
  }
  finally { game.session.dispose() }
})

test('playback supports pause, speed, interruptible seeking and backwards jumps from a nonzero start', () => {
  const game = createLocalGame(createCampaignSession('base-roman-01').session)
  game.advance(12)
  game.startRecording()
  game.advance(82)
  const replay = game.stopRecording()!
  game.session.dispose()
  const timeline = createTimeline(replay)
  try {
    replay.checksums[0] = 'changed after opening'
    expect(timeline.advance(500)).toBe(false)
    expect(timeline.status()).toMatchObject({ tick: 12, speed: 0, time: '0:00 / 0:04' })
    timeline.speed(2)
    timeline.advance(25)
    expect(timeline.status().tick).toBe(13)
    timeline.seek(94)
    timeline.advance(0)
    expect(timeline.status().tick).toBeLessThanOrEqual(45)
    expect(timeline.status().destination).toBe(94)
    timeline.speed(0)
    expect(timeline.advance(500)).toBe(false)
    timeline.seek(12)
    expect(timeline.status().tick).toBe(12)
    expect(() => timeline.seek(11)).toThrow(RangeError)
    expect(() => timeline.seek(95)).toThrow(RangeError)
    expect(() => timeline.speed(3)).toThrow(RangeError)
    timeline.seek(94)
    for (let i = 0; i < 82 && !timeline.status().finished; i++) timeline.advance(0)
    expect(timeline.status()).toMatchObject({ tick: 94, destination: null, finished: true, failed: false, speed: 0 })
    expect(timeline.world().checksum()).toBe(replay.checksum)
    timeline.seek(19)
    for (let i = 0; i < 7; i++) timeline.advance(0)
    expect(timeline.status()).toMatchObject({ tick: 19, finished: false, speed: 0 })
    expect(timeline.world().checksum()).toBe(replay.checksums[6]!)
  }
  finally { timeline.dispose() }
})

test('an empty recording verifies immediately and an invalid submission stops playback before advancing', () => {
  const game = createLocalGame(createCampaignSession('base-roman-01').session)
  game.startRecording()
  const empty = createTimeline(game.recording()!)
  expect(empty.status()).toMatchObject({ tick: 0, finished: true, failed: false })
  empty.dispose()
  game.send('settings', { settings: { carrierRatio: 50 } })
  const replay = game.stopRecording()!
  game.session.dispose()
  replay.submissions[0]!.command.player = -1
  const timeline = createTimeline(replay)
  try {
    timeline.speed(1)
    expect(timeline.advance(60)).toBe(true)
    expect(timeline.status()).toMatchObject({ tick: 0, failed: true, finished: true, speed: 0 })
    expect(timeline.status().status).toContain('Replay stopped at tick 0')
    expect(timeline.advance(60)).toBe(false)
  }
  finally { timeline.dispose() }
})

test('replay import rejects oversized, incompatible, malformed and cancelled reads', async () => {
  const abort = new AbortController()
  const { signal } = abort
  const file = (data: string) => ({ size: data.length, text: async () => data })
  await expect(readReplayFile({ ...file(''), size: 64 * 1024 * 1024 + 1 }, signal)).rejects.toThrow(/64 MiB/)
  await expect(readReplayFile(file('{}'), signal)).rejects.toThrow(/replay file/)
  await expect(readReplayFile(file('{'), signal)).rejects.toThrow(/read/)
  const pending = readReplayFile(file('{}'), signal)
  abort.abort(new Error('cancelled'))
  await expect(pending).rejects.toThrow(/cancelled/)
})
