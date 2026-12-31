import { expect, test } from 'bun:test'
import { createCampaignSession } from '../../resources/game/campaigns'
import { snapshot } from '../../resources/game/controller'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

test('the gold race shows only the local stockpile, including gold in hand', () => {
  const game = createSkirmishSession({
    seed: 77, template: 'continent', size: 'small', resources: 'low', victory: 'economic-gold',
    players: [
      { name: 'Rome', civilization: 'roman', controller: 'human', team: 1 },
      { name: 'Asia', civilization: 'asian', controller: 'computer', team: 2 },
      { name: 'Egypt', civilization: 'egyptian', controller: 'computer', team: 1 },
    ],
  })
  const progress = () => snapshot(game, null, '', 1).goalProgress
  expect(progress()).toEqual({ label: 'hud.goldBars', value: '0 / 20' })
  for (const player of [1, 2, 3]) {
    const carrier = [...game.state.settlers.values()].find(s => s.owner === player && s.profession === 'carrier')!
    carrier.cargo = 'gold'
  }
  expect(progress()?.value).toBe('1 / 20')
  const stock = [...game.state.stacks.values()].find(s => s.owner === 2)!
  stock.good = 'gold'
  stock.amount = 20
  game.advance()
  const result = snapshot(game, null, '', 1)
  expect(result.outcome).toBe('lost')
  expect(result.goalProgress).toBeNull()
  expect(result.resultLabel).toBe('hud.gold.lost')
  const { session } = createCampaignSession('base-roman-01')
  expect(snapshot(session, null, '', 1).goalProgress?.value).toBe('0 / 10')
})

test('territory uses the campaign target and counts claimed tiles', () => {
  const { session } = createCampaignSession('base-roman-02')
  expect(snapshot(session, null, '', 1).goalProgress).toEqual({ label: 'hud.territory', value: '1654 / 2481' })
  session.state.map.owner[session.state.map.owner.indexOf(1)] = 0
  expect(snapshot(session, null, '', 1).goalProgress?.value).toBe('1653 / 2481')
})

test('holdout time rounds up to the next second and stops after a victory', () => {
  const { session } = createCampaignSession('base-roman-06')
  session.advance(session.rules.tickRate + 1)
  expect(snapshot(session, null, '', 0).goalProgress).toEqual({ label: 'hud.holdOut', value: '34:59' })
  session.state.tick = 35 * 60 * session.rules.tickRate - 1
  expect(snapshot(session, null, '', 1).goalProgress?.value).toBe('0:01')
  session.advance(2)
  expect(snapshot(session, null, '', 1)).toMatchObject({ outcome: 'won', goalProgress: null })
})

test('the tutorial keeps its building tip without a competing counter', () => {
  const { session } = createCampaignSession('tutorial')
  const view = snapshot(session, null, '', 1)
  expect(view.goalProgress).toBeNull()
  expect(view.tutorialTip).toContain('Woodcutter')
})
