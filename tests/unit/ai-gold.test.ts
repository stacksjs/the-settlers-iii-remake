import { expect, test } from 'bun:test'
import type { SkirmishConfig } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { audit } from '@stacksjs/ts-game-engine/simulation'
import { createLocalGame, restoreLocalGame } from '../../resources/game/local-game'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

test('a computer surveys and smelts enough gold to win an island race after restoring a live survey', () => {
  const config: SkirmishConfig = {
    seed: 77, template: 'archipelago', size: 'small', resources: 'medium', victory: 'economic-gold',
    players: [
      { name: 'Rome', civilization: 'roman', controller: 'human', team: 1 },
      { name: 'Asia', civilization: 'asian', controller: 'computer', team: 2, difficulty: 'normal' },
    ],
  }
  const game = createLocalGame(createSkirmishSession(config), config.players)
  expect(game.session.view(2).goods.gold ?? 0).toBe(0)
  game.advance(600)
  expect(game.session.view(2).signs.length).toBeGreaterThan(0)
  const resumed = restoreLocalGame(game.save())
  resumed.advance(3200)
  const working = resumed.session.view(2)
  for (const good of ['coal', 'goldore']) expect(working.signs.some(sign => sign.good === good)).toBe(true)
  for (const type of ['coal-mine', 'gold-mine', 'gold-smelter']) {
    expect(working.buildings.some(b => b.owner === 2 && b.type === type && b.phase === 'active' && b.worker)).toBe(true)
  }
  expect(working.mission?.outcome).toBe('playing')
  for (let i = 0; i < 30 && resumed.session.view(2).mission?.outcome === 'playing'; i++) resumed.advance(100)
  game.advance(resumed.session.state.tick - game.session.state.tick)
  const view = resumed.session.view(2)
  expect(view.results.filter(r => !r.ok)).toEqual([])
  expect(view.goods.gold ?? 0).toBeGreaterThanOrEqual(20)
  expect(view.mission?.outcome).toBe('won')
  expect(resumed.session.view(1).mission?.outcome).toBe('lost')
  expect(resumed.session.checksum()).toBe(game.session.checksum())
  expect(audit(resumed.session.context)).toEqual([])
  resumed.session.dispose()
  game.session.dispose()
}, 20_000)
