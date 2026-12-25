import type { CampaignMissionSpec } from '../../resources/game/campaigns'
import type { LocalGame } from '../../resources/game/local-game'
import { snapshot, suggestedSite, suggestedSurvey } from '../../resources/game/controller'

// Run the generated land routes from the player's side. Only attack targets
// actually in view, even though the corner layout is known from the map type.
export function playLand(game: LocalGame, spec: CampaignMissionSpec): void {
  const { session } = game
  const view = () => session.view(1)
  const home = view().buildings.find(b => b.owner === 1 && b.type === 'castle')!
  const send = (type: string, fields: Record<string, unknown>) => {
    const error = game.send(type, fields)
    if (error) throw new Error(`${spec.slot}, tick ${view().tick}, ${type}: ${error}`)
  }
  const build = (building: string) => {
    const site = suggestedSite(session, 1, building, home)
    if (!site) throw new Error(`${spec.slot} has no site for ${building}`)
    send('build', { building, ...site })
  }
  const low = spec.resources === 'low'
  // The two ends of the starting ridge can be surveyed in parallel. Keep a
  // hammer for the weaponsmith and reserve each miner's preferred food.
  for (let i = 0; i < 2; i++) {
    const site = suggestedSurvey(session, 1)
    if (!site) throw new Error(`${spec.slot} needs two survey sites.`)
    send('specialists', { profession: 'geologist', count: 1, ...site })
  }
  send('settings', { settings: snapshot(session, null, '', 4).armySetup })
  // Mixed armies and single-faction maps can have different construction costs.
  const works = ['coal-mine', 'iron-mine', 'iron-smelter', 'weaponsmith', 'barracks']
  const cost = (good: string) => works.reduce((sum, type) => sum + (session.rules.buildings.find(b => b.id === type)!.cost[good] ?? 0), 0)
  if (cost('plank') > (view().goods.plank ?? 0)) {
    build('woodcutter')
    build('sawmill')
  }
  if (cost('stone') > (view().goods.stone ?? 0)) build('stonecutter')
  game.advance(1800)
  for (const building of works) build(building)
  game.advance(low ? 5800 : 3800)
  // Release the idle construction crew once the army starts assembling.
  if (!view().buildings.some(b => b.owner === 1 && b.type === 'barracks' && b.phase === 'active'))
    throw new Error(`${spec.slot}: barracks construction stalled`)
  send('settings', { settings: { diggerLimit: 0, builderLimit: 0 } })
  game.advance(500)
  const soldiers = () => view().settlers.filter(p => p.owner === 1 && p.rank !== undefined).map(p => p.id)
  if (!soldiers().length) throw new Error(`${spec.slot}: no soldiers recruited`)
  const far = view().width - home.x
  const objectives = [
    { player: 3, x: far, y: home.y },
    { player: 2, x: far, y: far },
    { player: 4, x: home.x, y: far },
  ].filter(goal => (spec.opponents[goal.player - 2]?.team ?? 1) !== 1)
  const playing = () => view().mission?.outcome === 'playing'
  for (let pass = 0; pass < 2; pass++) {
    for (const { player, x, y } of objectives) {
      if (!playing()) return
      const forts = () => view().buildings.filter(b => b.owner === player && b.phase === 'active' && ['castle', 'small-tower', 'large-tower'].includes(b.type))
      if (!forts().length) {
        send('move-soldiers', { soldiers: soldiers(), x: x - 4, y: y + 3 })
        for (let t = 0; t < 10 && playing() && !forts().length; t++) game.advance(150)
      }
      for (let i = 0; i < 10 && playing(); i++) {
        const target = forts()[0]
        if (!target) break
        send('attack', { soldiers: soldiers(), building: target.id })
        for (let t = 0; t < 7 && playing() && forts().some(b => b.id === target.id); t++) game.advance(150)
      }
    }
  }
  if (playing()) throw new Error(`${spec.slot}: did not find every enemy fort`)
}
