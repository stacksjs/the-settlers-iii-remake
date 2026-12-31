import { expect, test } from 'bun:test'
import { snapshot } from '../../resources/game/controller'
import { footprint, ruleOf, tileOf } from '@stacksjs/ts-game-engine/simulation/context'
import { visibleEnemyForts, visibleFortAt } from '@stacksjs/ts-game-engine/command/troops'
import { siegeField } from '../fixtures/siege'

test('the army finder cycles only forts a player can attack, including a partially visible wall', () => {
  const { s, tower, hall } = siegeField()
  const enemy = [...s.state.buildings.values()].find(b => b.owner === 2 && b.type === 'castle')!
  const player = s.state.players[0]!
  const targets = () => visibleEnemyForts(s, 1)
  const ids = () => targets().map(t => t.id)
  expect(ids()).toEqual([tower.id])
  expect(snapshot(s, null, '', 0).enemyForts).toBe(1)
  const edge = footprint(ruleOf(s.context, enemy), enemy).find(p => p.x !== enemy.x)!
  player.visible[tileOf(s.context, edge)] = 1
  expect(ids()).toEqual([tower.id, enemy.id])
  expect(targets()[1]).toMatchObject({ x: edge.x, y: edge.y })
  for (const target of targets()) expect(visibleFortAt(s, 1, target)?.id).toBe(target.id)
  player.visible.fill(1)
  expect(ids()).toEqual([tower.id, enemy.id])
  expect(ids()).not.toContain(hall.id)
  s.state.diplomacy = { '1:2': 'peace' }
  expect(ids()).toEqual([])
  s.state.diplomacy['1:2'] = 'ally'
  expect(ids()).toEqual([])
  s.state.diplomacy['1:2'] = 'war'
  player.explored.fill(1)
  player.visible.fill(0)
  expect(ids()).toEqual([])
  expect(snapshot(s, null, '', 0).enemyForts).toBe(0)
  s.dispose()
})
