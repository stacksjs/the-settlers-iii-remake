import type { CampaignMissionSpec } from '../../resources/game/campaigns'
import type { LocalGame } from '../../resources/game/local-game'
import { snapshot, suggestedSite, suggestedSurvey } from '../../resources/game/controller'

export function playEconomy(game: LocalGame, spec: CampaignMissionSpec): void {
  const s = game.session
  const home = s.view(1).buildings.find(b => b.owner === 1 && b.type === 'castle')!
  const order = (type: string, fields: Record<string, unknown>) => {
    const error = game.send(type, fields)
    if (error) throw new Error(`${spec.slot} ${type} failed. ${error}`)
  }
  const build = (building: string) => {
    const site = suggestedSite(s, 1, building, home)
    if (!site) throw new Error(`${spec.slot} has no site for ${building}.`)
    order('build', { building, ...site })
  }
  if (spec.archetype === 'tutorial-economy') {
    for (const type of ['woodcutter', 'sawmill', 'storage']) build(type)
    order('settings', { settings: { stored: ['plank'] } })
  }
  else if (spec.archetype === 'territory-expansion') {
    build('small-tower')
  }
  else if (spec.archetype === 'economy-gold') {
    for (let i = 0; i < 2; i++) {
      const site = suggestedSurvey(s, 1)
      if (!site) throw new Error(`${spec.slot} has no survey site.`)
      order('specialists', { profession: 'geologist', count: 1, ...site })
    }
    for (let i = 0; i < 100 && !snapshot(s, null, '', 4).tutorialTip.includes('Gold mine'); i++) game.advance(20)
    for (const type of ['gold-mine', 'coal-mine', 'gold-smelter', 'storage']) build(type)
  }
  else {
    throw new Error(`Unsupported economic objective in ${spec.slot}.`)
  }
  for (let i = 0; i < 120 && s.view(1).mission?.outcome === 'playing'; i++) game.advance(100)
}
