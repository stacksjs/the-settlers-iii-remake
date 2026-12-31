import { expect, test } from 'bun:test'
import { CAMPAIGN_MISSIONS, createCampaignSession } from '../../resources/game/campaigns'
import { suggestedSite } from '../../resources/game/controller'
import { audit } from '@stacksjs/ts-game-engine/simulation'
import { embarkCandidates, ferryRallyOrder } from '@stacksjs/ts-game-engine/command/ferry'
import { createLocalGame } from '../../resources/game/local-game'

// Keep the low-stock islands and the mixed-civilization series in the same
// checks as the first Roman maps. Launch each seat with its real rival running.
for (const spec of CAMPAIGN_MISSIONS) {
  const island = spec.template === 'archipelago'
  if (!island && spec.archetype !== 'territory-expansion') continue
  const goal = island ? 'boards a landing party' : 'wins by expanding territory'
  test(`${spec.slot} ${goal} using the suggested sites`, () => {
    const { session } = createCampaignSession(spec.slot)
    const game = createLocalGame(session)
    try {
      const home = session.view(1).buildings.find(b => b.owner === 1 && b.type === 'castle')!
      const place = (building: string) => {
        const site = suggestedSite(session, 1, building, home)
        expect(site).not.toBeNull()
        expect(game.send('build', { building, ...site })).toBeNull()
      }
      if (island) {
        if (spec.size !== 'small') {
          place('small-tower')
          game.advance(800)
        }
        place('barracks')
        place('shipyard')
        expect(game.send('recruit', { profession: 'swordsman', count: 5 })).toBeNull()
        game.advance(1600)
        const yard = session.view(1).buildings.find(b => b.type === 'shipyard' && b.owner === 1)!
        expect(game.send('build-ship', { building: yard.id, kind: 'ferry' })).toBeNull()
        game.advance(1700)
        const ferry = session.view(1).ships!.find(ship => ship.owner === 1 && ship.kind === 'ferry')!
        const march = ferryRallyOrder(session, 1, ferry.id)
        if ('error' in march) throw new Error(march.error)
        expect(game.send('move-soldiers', march)).toBeNull()
        game.advance(800)
        const settlers = embarkCandidates(session, 1, ferry)
        expect(settlers).toHaveLength(4)
        expect(game.send('embark-ship', { ship: ferry.id, settlers })).toBeNull()
        expect(session.view(1).ships!.find(ship => ship.id === ferry.id)?.passengers).toHaveLength(4)
      }
      else {
        place('small-tower')
        game.advance(700)
        expect(session.view(1).mission?.outcome).toBe('won')
      }
      expect(audit(session.context)).toEqual([])
    }
    finally { session.dispose() }
  }, 15000)
}
