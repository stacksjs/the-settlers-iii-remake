import { expect, test } from 'bun:test'
import { snapshot } from '../../resources/game/controller'
import { PUBLISHED_RULES, restore, save } from '@stacksjs/ts-game-engine/simulation'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { skirmishPlayers } from '@stacksjs/ts-game-engine/generation/skirmish-setup'

test('the skirmish HUD keeps the map seed after simulation and restore', () => {
  for (const seed of [0, 4294967295]) {
    const session = createSkirmishSession({
      seed, size: 'medium', template: 'riverlands', victory: 'territory', resources: 'high',
      players: [
        { name: 'You', civilization: 'asian', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'amazon', controller: 'computer', team: 2, difficulty: 'hard' },
      ],
    })
    session.advance(10)
    const restored = restore(save(session), PUBLISHED_RULES)
    expect(snapshot(restored, null, '', 1)).toMatchObject({ map: 'Skirmish match', seed, civilization: 'asian' })
  }
})

test('the 2v2 setup puts allies on the same island with individual difficulty choices', () => {
  const players = skirmishPlayers('2v2', 'amazon', [
    { civilization: 'roman', difficulty: 'easy' },
    { civilization: 'asian', difficulty: 'normal' },
    { civilization: 'egyptian', difficulty: 'hard' },
  ])
  expect(players.map(p => [p.civilization, p.team, p.difficulty])).toEqual([
    ['amazon', 1, undefined], ['roman', 2, 'easy'], ['asian', 2, 'normal'], ['egyptian', 1, 'hard'],
  ])
  const session = createSkirmishSession({ seed: 7, size: 'small', template: 'archipelago', victory: 'elimination', resources: 'medium', players })
  const view = snapshot(session, null, '', 1)
  expect(view.diplomacy.map(p => [p.name, p.status])).toEqual([['Rival 1', 'war'], ['Rival 2', 'war'], ['Ally', 'ally']])
})
