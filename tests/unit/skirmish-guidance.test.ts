import { expect, test } from 'bun:test'
import type { SkirmishConfig } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { snapshot, suggestedSite, suggestedSurvey } from '../../resources/game/controller'
import { audit } from '@stacksjs/ts-game-engine/simulation'
import { createLocalGame } from '../../resources/game/local-game'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

function race(victory: SkirmishConfig['victory']) {
  const config: SkirmishConfig = {
    seed: 77, resources: 'low', size: 'small', template: 'continent', victory,
    players: [
      { name: 'Home', controller: 'human', civilization: 'roman', team: 1 },
      { name: 'Rival', controller: 'computer', civilization: 'asian', difficulty: 'easy', team: 2 },
    ],
  }
  return createLocalGame(createSkirmishSession(config), config.players)
}

for (const victory of ['territory', 'economic-gold'] as const) {
  test(`player suggestions can win a low-stock ${victory} race`, () => {
    const game = race(victory)
    const s = game.session
    try {
      const hint = () => snapshot(s, null, '', 4).tutorialTip
      const home = s.view(1).buildings[0]!
      const place = (building: string) => {
        const site = suggestedSite(s, 1, building, home)
        expect(site).not.toBeNull()
        expect(game.send('build', { building, ...site })).toBeNull()
      }
      if (victory === 'economic-gold') {
        expect(hint()).toContain('Geologist')
        expect(suggestedSite(s, 1, 'gold-mine', home)).toBeNull()
        for (let i = 0; i < 2; i++) {
          const mountain = suggestedSurvey(s, 1)
          expect(mountain).not.toBeNull()
          expect(game.send('specialists', { profession: 'geologist', ...mountain, count: 1 })).toBeNull()
        }
        for (let i = 0; i < 90 && !hint().includes('Gold mine'); i++) {
          game.advance(50)
          if (hint().includes('Open Settlers')) {
            const next = suggestedSurvey(s, 1)
            expect(next).not.toBeNull()
            expect(game.send('specialists', { profession: 'geologist', ...next, count: 1 })).toBeNull()
          }
        }
        expect(hint()).toContain('Gold mine')
        for (const type of ['gold-mine', 'coal-mine', 'gold-smelter', 'storage']) place(type)
      }
      else {
        expect(hint()).toContain('guard tower')
        for (let i = 0; i < 4 && s.view(1).mission?.outcome === 'playing'; i++) {
          place('small-tower')
          game.advance(550)
        }
      }
      for (let i = 0; i < 80 && s.view(1).mission?.outcome === 'playing'; i++) game.advance(100)
      expect(s.view(1).mission?.outcome).toBe('won')
      expect(hint()).toBe('')
      expect(audit(s.context)).toEqual([])
    }
    finally { s.dispose() }
  }, 15000)
}
