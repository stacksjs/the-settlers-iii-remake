import { expect, test } from 'bun:test'
import { createCampaignSession } from '../../resources/game/campaigns'
import { PUBLISHED_RULES, verify } from '@stacksjs/ts-game-engine/simulation'
import { advanceFrameTicks } from '@stacksjs/ts-game-engine/timing/frame-ticks'
import { createLocalGame, restoreLocalGame } from '../../resources/game/local-game'

test('a slow simulation yields after a complete tick, even during fast forward', () => {
  let time = 0
  const run = (cost: number, ticks: number) => advanceFrameTicks(ticks, () => { time += cost }, () => time)
  expect(run(9, 0)).toBe(0)
  expect(run(13, 40)).toBe(1)
  expect(run(6, 40)).toBe(2)
  expect(run(1, 40)).toBe(10)
  expect(run(0, 40)).toBe(32)
  expect(run(2, 3)).toBe(3)
  let calls = 0
  expect(advanceFrameTicks(18, () => ++calls < 3, () => time)).toBe(3)
  expect(calls).toBe(3)
})

test('carrying the unused ticks forward preserves every computer order and recorded checksum', () => {
  const game = createLocalGame(createCampaignSession('base-roman-02').session)
  const control = restoreLocalGame(game.save())
  try {
    for (const run of [game, control]) {
      run.startRecording()
      expect(run.send('settings', { settings: { carrierRatio: 45 } })).toBeNull()
    }
    let remaining = 40, frames = 0, time = 0
    while (remaining && frames++ < 40) {
      remaining -= advanceFrameTicks(remaining, () => {
        game.advance(1)
        time += 6
      }, () => time)
    }
    expect(frames).toBe(20)
    expect(remaining).toBe(0)
    control.advance(40)
    const tape = game.stopRecording()!
    expect(tape.submissions.some(s => s.command.player === 2)).toBe(true)
    expect(tape).toEqual(control.stopRecording()!)
    expect(verify(tape, PUBLISHED_RULES).ok).toBe(true)
  }
  finally { game.session.dispose(); control.session.dispose() }
}, 15000)
