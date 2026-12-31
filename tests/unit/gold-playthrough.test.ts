import { expect, test } from 'bun:test'
import { CAMPAIGN_MISSIONS, createCampaignSession } from '../../resources/game/campaigns'
import { snapshot, suggestedSite, suggestedSurvey } from '../../resources/game/controller'
import { audit } from '@stacksjs/ts-game-engine/simulation'
import { createLocalGame, restoreLocalGame } from '../../resources/game/local-game'

// The HUD and ordinary orders cover the generated missions. Browser input is tested separately.
for (const { slot } of CAMPAIGN_MISSIONS.filter(m => m.archetype === 'economy-gold')) {
  test(`${slot} can survey and stockpile ten bars across a checkpoint`, () => {
    let game = createLocalGame(createCampaignSession(slot).session)
    const hint = () => snapshot(game.session, null, '', 4).tutorialTip
    const initial = game.session.view(1)
    const castle = initial.buildings.find(b => b.owner === 1 && b.type === 'castle')!
    expect(hint()).toContain('Geologist')
    expect(suggestedSite(game.session, 1, 'gold-mine', castle)).toBeNull()
    expect(suggestedSite(game.session, 1, 'coal-mine', castle)).toBeNull()
    const targets = new Set<number>()
    for (let i = 0; i < 2; i++) {
      const target = suggestedSurvey(game.session, 1)
      expect(target).not.toBeNull()
      const tile = target!.y * initial.width + target!.x
      expect(initial.explored[tile]).toBe(1)
      expect(initial.owner[tile]).toBe(1)
      targets.add(tile)
      expect(game.send('specialists', { profession: 'geologist', ...target, count: 1 })).toBeNull()
    }
    expect(targets.size).toBe(2)
    expect(snapshot(game.session, null, '', 0).tutorialTip).toContain('Play')
    game.advance(200)
    const resumed = restoreLocalGame(game.save())
    expect(resumed.session.checksum()).toBe(game.session.checksum())
    game.session.dispose()
    game = resumed
    for (const [building, name] of [['gold-mine', 'Gold mine'], ['coal-mine', 'Coal mine'], ['gold-smelter', 'Gold smelting works'], ['storage', 'Storage area']] as const) {
      for (let i = 0; i < 100 && !hint().includes(name); i++) game.advance(20)
      expect(hint()).toContain(name)
      const site = suggestedSite(game.session, 1, building, castle)
      expect(site).not.toBeNull()
      expect(game.send('build', { building, ...site })).toBeNull()
    }
    expect(hint()).toContain('fish')
    expect(hint()).toContain('bread')
    expect(game.send('settings', { settings: { stored: [] } })).toBeNull()
    expect(hint()).toContain('Transport')
    expect(game.send('settings', { settings: { stored: ['gold'] } })).toBeNull()
    for (let i = 0; i < 60 && game.session.view(1).mission?.outcome === 'playing'; i++) game.advance(100)
    const view = game.session.view(1)
    expect(view.results.filter(r => !r.ok)).toEqual([])
    expect(view.goods.gold).toBeGreaterThanOrEqual(10)
    expect(view.stacks.some(s => s.owner === 1 && s.good === 'gold' && s.role === 'storage' && s.amount > 0)).toBe(true)
    expect(view.mission?.outcome).toBe('won')
    expect(game.session.view(2).mission?.outcome).toBe('lost')
    expect(audit(game.session.context)).toEqual([])
    game.session.dispose()
  }, 15000)
}
