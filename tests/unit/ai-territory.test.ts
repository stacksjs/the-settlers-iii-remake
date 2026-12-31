import { expect, test } from 'bun:test'
import type { SkirmishConfig } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { audit } from '@stacksjs/ts-game-engine/simulation'
import { createLocalGame, restoreLocalGame } from '../../resources/game/local-game'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

const race: SkirmishConfig = {
  seed: 77, template: 'continent', size: 'large', resources: 'low', victory: 'territory',
  players: [
    { name: 'Rome', civilization: 'roman', controller: 'human', team: 1 },
    { name: 'Egypt', civilization: 'egyptian', controller: 'computer', team: 2, difficulty: 'hard' },
  ],
}

test('a computer wins on land after restoring a tower under construction', () => {
  const game = createLocalGame(createSkirmishSession(race), race.players)
  game.advance(500)
  const view = game.session.view(2)
  expect(view.mission?.outcome).toBe('playing')
  expect(view.buildings.some(b => b.owner === 2 && b.type === 'small-tower' && b.phase !== 'active')).toBe(true)
  const resumed = restoreLocalGame(game.save())
  for (let i = 0; i < 50 && resumed.session.view(2).mission?.outcome === 'playing'; i++) resumed.advance(100)
  game.advance(resumed.session.state.tick - game.session.state.tick)
  const result = resumed.session.view(2)
  expect(result.results.filter(r => !r.ok)).toEqual([])
  expect(result.mission?.outcome).toBe('won')
  expect(resumed.session.view(1).mission?.outcome).toBe('lost')
  expect(resumed.session.view(1).buildings.some(b => b.owner === 1 && b.type === 'castle')).toBe(true)
  expect(resumed.session.state.map.owner.filter(player => player === 2).length).toBeGreaterThanOrEqual(8960)
  expect(resumed.session.checksum()).toBe(game.session.checksum())
  expect(audit(resumed.session.context)).toEqual([])
  resumed.session.dispose()
  game.session.dispose()
}, 20_000)

test('island rivals start expanding sooner on harder settings', () => {
  for (const difficulty of ['easy', 'normal', 'hard'] as const) {
    const players = [race.players[0]!, { ...race.players[1]!, difficulty }]
    const game = createLocalGame(createSkirmishSession({ ...race, size: 'small', template: 'archipelago', players }), players)
    const hasTower = () => game.session.view(2).buildings.some(b => b.owner === 2 && b.type === 'small-tower')
    game.advance(450)
    expect(hasTower()).toBe(difficulty === 'hard')
    game.advance(400)
    expect(hasTower()).toBe(difficulty !== 'easy')
    game.advance(1650)
    expect(game.session.view(2).mission?.outcome).toBe('won')
    expect(game.session.view(1).buildings.some(b => b.owner === 1 && b.type === 'castle')).toBe(true)
    game.session.dispose()
  }
}, 15_000)

test('a hidden human tower does not change where a computer expands', () => {
  function firstTower(build: boolean) {
    const players = [race.players[0]!, { ...race.players[1]!, difficulty: 'normal' as const }]
    const game = createLocalGame(createSkirmishSession({ ...race, players }), players)
    if (build) expect(game.send('build', { building: 'small-tower', x: 55, y: 55 })).toBeNull()
    game.advance(480 - game.session.state.tick)
    expect(game.session.view(1).buildings.some(b => b.type === 'small-tower' && b.phase === 'active')).toBe(build)
    expect(game.session.view(2).buildings.some(b => b.owner === 1)).toBe(false)
    game.advance(1)
    const tower = game.session.view(2).buildings.find(b => b.owner === 2 && b.type === 'small-tower')
    expect(tower).toBeDefined()
    game.session.dispose()
    return tower && { x: tower.x, y: tower.y }
  }
  expect(firstTower(true)).toEqual(firstTower(false))
})
