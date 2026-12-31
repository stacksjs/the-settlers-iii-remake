import { expect, test } from 'bun:test'
import type { SkirmishConfig } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { createCampaignSession } from '../../resources/game/campaigns'
import { rivalSession } from '../../resources/game/controller'
import { audit, PUBLISHED_RULES, restore, save } from '@stacksjs/ts-game-engine/simulation'
import { createLocalGame, restartLocalGame, restoreLocalGame } from '../../resources/game/local-game'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

const config: SkirmishConfig = {
  seed: 33, template: 'archipelago', size: 'small', resources: 'high', victory: 'elimination',
  players: [
    { name: 'Player', civilization: 'roman', controller: 'human', team: 1 },
    { name: 'Slow', civilization: 'egyptian', controller: 'computer', team: 2, difficulty: 'easy' },
    { name: 'Fast', civilization: 'asian', controller: 'computer', team: 3, difficulty: 'hard' },
  ],
}

test('restart after loading uses the original island, teams and computer orders without retaining old progress', async () => {
  const first = createLocalGame(createSkirmishSession(config), config.players)
  const initial = first.session.checksum()
  const ready = first.rememberOpening()
  first.advance(320)
  await ready
  const packed = first.save()
  const current = restoreLocalGame(packed)
  const again = await restartLocalGame(current, new AbortController().signal)
  expect(current.session.checksum()).toBe(first.session.checksum())
  expect(again.session.checksum()).toBe(initial)
  expect(again.lineup).toEqual(first.lineup)
  expect(again.session.state.tick).toBe(0)
  again.advance(320)
  expect(again.session.checksum()).toBe(current.session.checksum())
  expect(again.session.state.results).toEqual(first.session.state.results)
  expect(again.save().length).toBe(packed.length)
  const repeated = await restartLocalGame(restoreLocalGame(again.save()), new AbortController().signal)
  expect(repeated.session.checksum()).toBe(initial)
  for (const match of [first, current, again, repeated]) match.session.dispose()
}, 20000)

test('unavailable, corrupt, cancelled and mismatched openings never replace the settlement', async () => {
  const source = createLocalGame(rivalSession(2))
  const other = createLocalGame(rivalSession(3))
  await source.rememberOpening()
  source.advance(20)
  other.advance(20)
  await other.rememberOpening()
  expect(other.canRestart()).toBe(false)
  const raw = JSON.parse(source.save())
  const swapped = JSON.parse(other.save())
  swapped.local.restart = raw.local.restart
  const wrong = restoreLocalGame(JSON.stringify(swapped))
  const signal = new AbortController().signal
  await expect(restartLocalGame(wrong, signal)).rejects.toThrow()
  expect(wrong.session.checksum()).toBe(other.session.checksum())
  await expect(restartLocalGame(source, AbortSignal.abort())).rejects.toThrow()
  raw.local.restart.sha256 = '0'.repeat(64)
  const broken = restoreLocalGame(JSON.stringify(raw))
  await expect(restartLocalGame(broken, signal)).rejects.toThrow()
  expect(broken.session.checksum()).toBe(source.session.checksum())
  for (const match of [source, other, wrong, broken]) match.session.dispose()
})

test('an island match resumes the same computer orders at the configured difficulty for each seat', () => {
  const game = createLocalGame(createSkirmishSession(config), config.players)
  // Roll the computers' opening orders out of the last 128 results.
  for (let i = 0; i < 129; i++) expect(game.send('settings', { settings: { carrierRatio: 20 + i % 2 } })).toBeNull()
  expect(game.session.state.results.every(r => r.player === 1)).toBe(true)
  game.advance(300 - game.session.state.tick)
  const saved = game.save()
  expect(restore(saved, PUBLISHED_RULES).checksum()).toBe(game.session.checksum())
  const resumed = restoreLocalGame(saved)
  game.advance(441)
  resumed.advance(441)
  const orders = resumed.session.state.results.filter(r => r.ok && r.tick > 0)
  expect(orders.some(r => r.player === 3 && r.tick === 300)).toBe(true)
  expect(orders.filter(r => r.type === 'build-ship').map(r => r.player)).toEqual([3, 2])
  expect(orders.some(r => r.player === 2 && r.tick % 240 !== 0)).toBe(false)
  expect(resumed.session.state.results).toEqual(game.session.state.results)
  expect(resumed.session.checksum()).toBe(game.session.checksum())
  expect(audit(resumed.session.context)).toEqual([])
}, 20_000)

test('a player order on a decision tick lets every computer act before the clock moves', () => {
  const game = createLocalGame(createSkirmishSession(config), config.players)
  expect(game.send('settings', { settings: { carrierRatio: 20 } })).toBeNull()
  expect(game.session.state.tick).toBe(1)
  expect([...new Set(game.session.state.results.filter(r => r.ok).map(r => r.player))]).toEqual([1, 2, 3])
})

test('earlier engine checkpoints retain the Roman rival, campaign difficulty and ordinary skirmish defaults', () => {
  const { session } = createCampaignSession('tutorial')
  session.identity.content = { id: 'generated', digest: 'unverified' }
  for (const [match, policies] of [
    [session, ['human', 'easy']],
    [rivalSession(2), ['human', 'rival']],
    [createSkirmishSession(config), ['human', 'normal', 'normal']],
  ] as const) {
    const original = createLocalGame(match)
    original.advance(1)
    const restored = restoreLocalGame(JSON.stringify(save(match)))
    expect(JSON.parse(restored.save()).local.seats.map((seat: { policy: string }) => seat.policy)).toEqual([...policies])
    original.advance(480)
    restored.advance(480)
    expect(restored.session.checksum()).toBe(match.checksum())
    expect(restored.session.state.results).toEqual(match.state.results)
  }
}, 20_000)

test('malformed local settings cannot control a human seat or rewind a computer sequence', () => {
  const game = createLocalGame(createSkirmishSession(config), config.players)
  game.advance(1)
  const saved = JSON.parse(game.save())
  saved.local.seats[0].policy = 'hard'
  expect(() => restoreLocalGame(JSON.stringify(saved))).toThrow(/player 1/i)
  saved.local.seats[0].policy = 'human'
  saved.local.seats[1].next = 1
  expect(() => restoreLocalGame(JSON.stringify(saved))).toThrow(/player 2/i)
  saved.local.version = 2
  expect(() => restoreLocalGame(JSON.stringify(saved))).toThrow(/version/i)
})
