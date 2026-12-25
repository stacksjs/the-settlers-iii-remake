import type { CampaignMissionSpec } from '../../resources/game/campaigns'
import type { LocalGame } from '../../resources/game/local-game'
import { DEFENSE_MINUTES } from '../../resources/game/campaigns'
import { snapshot, suggestedSite, suggestedSurvey } from '../../resources/game/controller'

/** A defensive opening through player orders. The rival plays until the last second. */
export function playDefense(game: LocalGame, spec: CampaignMissionSpec): void {
  const { session } = game
  const view = () => session.view(1)
  const order = (type: string, fields: Record<string, unknown>) => {
    const error = game.send(type, fields)
    if (error) throw new Error(`${spec.slot} ${type} at tick ${view().tick} failed. ${error}`)
  }
  const castle = view().buildings.find(b => b.owner === 1 && b.type === 'castle')
  const mountain = suggestedSurvey(session, 1)
  if (!castle || !mountain) throw new Error(`${spec.slot} needs a castle and an accessible mountain.`)
  order('specialists', { profession: 'geologist', count: 1, ...mountain })
  game.advance(100 * session.rules.tickRate)

  // Keep a hammer for the smith and reserve the miners' preferred meals.
  order('settings', { settings: snapshot(session, null, '', 4).armySetup })
  for (const building of ['coal-mine', 'iron-mine', 'iron-smelter', 'weaponsmith', 'barracks']) {
    const site = suggestedSite(session, 1, building, castle)
    if (!site) throw new Error(`${spec.slot} has no suitable site for ${building}.`)
    order('build', { building, ...site })
  }

  // Verify that actual recruits took up the defense, even on a quiet map.
  const second = session.rules.tickRate
  game.advance(5 * 60 * second - view().tick)
  if (!view().buildings.some(b => b.id === castle.id && b.owner === 1 && b.garrison))
    throw new Error(`${spec.slot} failed to garrison the castle within five minutes.`)

  // The mission checks the timer at the start of a tick.
  const end = DEFENSE_MINUTES * 60 * second + 1
  while (view().mission?.outcome === 'playing' && view().tick < end)
    game.advance(Math.min(60 * second, end - view().tick))
  if (view().mission?.outcome !== 'won')
    throw new Error(`${spec.slot} failed to hold the settlement at tick ${view().tick}.`)
}
