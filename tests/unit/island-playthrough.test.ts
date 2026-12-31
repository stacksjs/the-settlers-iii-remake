import { expect, test } from 'bun:test'
import { campaignBriefing } from '../../resources/game/campaign-briefing'
import { CampaignProgress, createCampaignSession } from '../../resources/game/campaigns'
import { embarkCandidates, snapshot, suggestedSite } from '../../resources/game/controller'
import { audit } from '@stacksjs/ts-game-engine/simulation'
import { createLocalGame, restoreLocalGame } from '../../resources/game/local-game'

// Exercise the opening via player orders. Separate browser checks cover the HUD.
test('a Roman expedition resumes at sea and captures the opposing castle and guard tower', () => {
  let game = createLocalGame(createCampaignSession('base-roman-03').session)
  let s = game.session
  const hint = () => snapshot(s, null, '', 4).tutorialTip
  expect(hint()).toContain('Barracks')
  for (const seat of [1, 2]) expect(s.view(seat).goods).toMatchObject({ sword: 5, iron: 2 })
  const home = s.view(1).buildings[0]!
  for (const building of ['barracks', 'shipyard']) {
    const site = suggestedSite(s, 1, building, home)
    expect(site).not.toBeNull()
    expect(game.send('build', { building, ...site })).toBeNull()
  }
  expect(hint()).toContain('swordsman')
  expect(game.send('recruit', { profession: 'swordsman', count: 5 })).toBeNull()
  game.advance(1200)
  const yard = s.view(1).buildings.find(b => b.type === 'shipyard')!
  expect(hint()).toContain('Build ferry')
  expect(yard.phase).toBe('active')
  expect(game.send('build-ship', { building: yard.id, kind: 'ferry' })).toBeNull()
  game.advance(1000)
  expect(s.view(1).professions.swordsman).toBe(5)
  const ferry = s.state.ships?.find(ship => ship.owner === 1)!
  expect(hint()).toContain('Rally')
  expect(ferry.kind).toBe('ferry')
  const troops = [...s.state.settlers.values()].filter(p => p.owner === 1 && p.soldier)
  expect(game.send('move-soldiers', { soldiers: troops.map(t => t.id), x: 41, y: 16 })).toBeNull()
  game.advance(500)
  const settlers = embarkCandidates(s, 1, ferry)
  expect(hint()).toContain('Embark')
  expect(settlers.length).toBe(4)
  expect(game.send('embark-ship', { ship: ferry.id, settlers })).toBeNull()
  expect(game.send('move-ship', { ship: ferry.id, x: 52, y: 69 })).toBeNull()
  game.advance(300)
  const resumed = restoreLocalGame(game.save())
  expect(resumed.session.checksum()).toBe(s.checksum())
  s.dispose()
  game = resumed
  s = resumed.session
  game.advance(600)
  expect(hint()).toContain('Land')
  expect(game.send('disembark-ship', { ship: ferry.id, x: 55, y: 69 })).toBeNull()
  expect(game.send('move-soldiers', { soldiers: settlers, x: 70, y: 73 })).toBeNull()
  game.advance(500)
  expect(hint()).toContain('Send soldiers')
  const enemy = (type: string) => s.view(1).buildings.find(b => b.owner === 2 && b.type === type)
  expect(game.send('attack', { soldiers: settlers, building: enemy('castle')!.id })).toBeNull()
  game.advance(600)
  expect(game.send('move-soldiers', { soldiers: settlers, x: 86, y: 75 })).toBeNull()
  game.advance(400)
  expect(game.send('attack', { soldiers: settlers, building: enemy('small-tower')!.id })).toBeNull()
  game.advance(600)
  expect(s.view(1).mission?.outcome).toBe('won')
  expect(s.view(2).mission?.outcome).toBe('lost')
  expect(audit(s.context)).toEqual([])
  s.dispose()
}, 15000)

test('the larger island briefing explains how to gain a shipyard site', () => {
  const { session, spec } = createCampaignSession('base-roman-04')
  const brief = campaignBriefing(spec, new CampaignProgress())
  expect(snapshot(session, null, '', 1).tutorialTip).toContain('guard tower')
  expect(brief.opening).toContain('guard tower')
  expect(brief.supplies).toContain('5 swords')
  expect(brief.supplies).toContain('2 iron')
  const game = createLocalGame(session)
  const home = session.view(1).buildings[0]!
  expect(suggestedSite(session, 1, 'shipyard', home)).toBeNull()
  const tower = suggestedSite(session, 1, 'small-tower', home)
  expect(tower).not.toBeNull()
  expect(game.send('build', { building: 'small-tower', ...tower })).toBeNull()
  game.advance(900)
  expect(suggestedSite(session, 1, 'shipyard', home)).not.toBeNull()
  session.dispose()
})
