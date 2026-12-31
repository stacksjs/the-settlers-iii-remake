import { expect, test } from 'bun:test'
import { campaignBriefing } from '../../resources/game/campaign-briefing'
import { CampaignProgress, createCampaignSession } from '../../resources/game/campaigns'
import { snapshot, suggestedSite, suggestedSurvey } from '../../resources/game/controller'
import { audit } from '@stacksjs/ts-game-engine/simulation'
import { createLocalGame } from '../../resources/game/local-game'

test('low-stock land expeditions supply a pickaxe for each mine and the quarry, on both sides', () => {
  for (const slot of ['base-roman-08', 'base-egyptian-08', 'base-asian-08', 'amazons-12']) {
    const { spec, session } = createCampaignSession(slot)
    const brief = campaignBriefing(spec, new CampaignProgress())
    expect(brief.supplies).toContain('3 pickaxes')
    for (const p of session.state.players) expect(session.view(p.id).goods.pickaxe).toBe(3)
    session.dispose()
  }
})

test('a player can order the whole defensive economy without losing the smith’s hammer', () => {
  const { session } = createCampaignSession('base-roman-06')
  const game = createLocalGame(session)
  const hud = () => snapshot(session, null, '', 4)
  const castle = session.view(1).buildings[0]!
  expect(hud().tutorialTip).toContain('Geologist')
  const target = suggestedSurvey(session, 1)
  expect(game.send('specialists', { profession: 'geologist', ...target, count: 1 })).toBeNull()
  expect(hud().armySetup?.builderLimit).toBe(4)
  expect(game.send('settings', { settings: hud().armySetup })).toBeNull()
  expect(hud().armySetup).toBeNull()
  expect(suggestedSite(session, 1, 'iron-mine', castle)).toBeNull()
  game.advance(2000)
  for (const type of ['coal-mine', 'iron-mine', 'iron-smelter', 'weaponsmith', 'barracks']) {
    const item = hud().catalog.find(b => b.id === type)!
    expect(hud().tutorialTip).toContain(item.name)
    const site = suggestedSite(session, 1, type, castle)
    expect(site).not.toBeNull()
    expect(game.send('build', { building: type, ...site })).toBeNull()
  }
  game.advance(5000)
  expect(session.view(1).buildings.find(b => b.id === castle.id)!.garrison).toBeGreaterThan(0)
  expect(hud().army.automatic).toBe(true)
  expect(audit(session.context)).toEqual([])
  session.dispose()
}, 30000)
