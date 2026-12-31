import { expect, test } from 'bun:test'
import type { SkirmishConfig } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { audit } from '@stacksjs/ts-game-engine/simulation'
import { createLocalGame } from '../../resources/game/local-game'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

test('an island rival recruits, ferries soldiers and takes the opposing castle with ordinary orders', () => {
  const config: SkirmishConfig = {
    seed: 77, template: 'archipelago', size: 'small', resources: 'medium', victory: 'elimination',
    players: [
      { name: 'Home', civilization: 'roman', controller: 'human', team: 1 },
      { name: 'Rival', civilization: 'roman', controller: 'computer', team: 2, difficulty: 'normal' },
    ],
  }
  const game = createLocalGame(createSkirmishSession(config), config.players)
  const { session } = game
  try {
    const castle = session.view(1).buildings.find(b => b.type === 'castle' && b.owner === 1)!
    const orders = new Set<string>(), refused = new Set<string>()
    for (let i = 0; i < 300 && session.view(1).mission?.outcome === 'playing'; i++) {
      game.advance(100)
      for (const result of session.state.results) {
        if (result.ok) orders.add(result.type)
        else refused.add(result.reason ?? result.type)
      }
    }
    expect(session.view(1).mission?.outcome).toBe('lost')
    expect(session.view(2).mission?.outcome).toBe('won')
    expect(session.view(2).buildings.find(b => b.id === castle.id)?.owner).toBe(2)
    for (const action of ['build-ship', 'embark-ship', 'move-ship', 'disembark-ship', 'attack']) expect(orders.has(action)).toBe(true)
    expect(audit(session.context)).toEqual([])
    expect([...refused]).toEqual([])
  }
  finally { session.dispose() }
}, 30000)
