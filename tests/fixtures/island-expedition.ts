import type { CampaignMissionSpec } from '../../resources/game/campaigns'
import type { LocalGame } from '../../resources/game/local-game'
import { suggestedSite } from '../../resources/game/controller'
import { embarkCandidates, ferryRallyOrder } from '@stacksjs/ts-game-engine/command/ferry'

/** Ordinary orders on generated two-island campaigns. Only attack visible forts. */
export function playIsland(game: LocalGame, spec: CampaignMissionSpec): void {
  const { session } = game
  const view = () => session.view(1)
  const fail = (reason: string): never => { throw new Error(`${spec.slot} tick ${view().tick}: ${reason}`) }
  const home = view().buildings.find(b => b.owner === 1 && b.type === 'castle') ?? fail('no home castle')
  const send = (type: string, fields: Record<string, unknown>) => {
    const error = game.send(type, fields)
    if (error) fail(`${type}: ${error}`)
  }
  const place = (building: string) => {
    const site = suggestedSite(session, 1, building, home)
    if (!site) fail(`no site for ${building}`)
    send('build', { building, ...site })
  }
  if (spec.size !== 'small') {
    place('small-tower')
    game.advance(800)
  }
  place('barracks')
  place('shipyard')
  send('recruit', { profession: 'swordsman', count: 5 })
  game.advance(1200)
  const yard = view().buildings.find(b => b.type === 'shipyard' && b.owner === 1 && b.phase === 'active') ?? fail('no active shipyard')
  send('build-ship', { building: yard.id, kind: 'ferry' })
  game.advance(1000)
  const ferry = view().ships?.find(ship => ship.owner === 1 && ship.kind === 'ferry') ?? fail('no ferry launched')
  const march = ferryRallyOrder(session, 1, ferry.id)
  if ('error' in march) return fail(march.error)
  send('move-soldiers', march)
  game.advance(650)
  const party = embarkCandidates(session, 1, ferry)
  if (party.length !== 4) fail(`expected four ready to board, found ${party.length}`)
  send('embark-ship', { ship: ferry.id, settlers: party })
  // The generated channel divides two symmetric starting regions. Head
  // for the far shore, then scout inland instead of reading the enemy seat.
  const { width, height } = view(), mid = width / 2
  const x = width - home.x, y = height - home.y
  send('move-ship', { ship: ferry.id, x: mid + 4, y: y - 6 })
  game.advance(1100)
  send('disembark-ship', { ship: ferry.id, x: mid + 7, y: y - 6 })
  // A blocked approach may leave the party on the beach. Try adjacent
  // approaches, then follow up each capture while the next fort is in sight.
  const approaches = [{ x: x - 5, y: y - 2 }, { x: x - 11, y }, { x: x + 11, y }, { x, y: y + 11 }]
  // A well supplied opponent may establish additional outposts beyond castle
  // sight. Look around the perimeter of the explored settlement before giving up.
  for (const radius of [16, 25]) {
    for (const [dx, dy] of [[1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1], [1, 1]] as const) {
      const at = { x: x + radius * dx, y: y + radius * dy }
      if (at.x > mid + 5 && at.x < width && at.y >= 0 && at.y < height) approaches.push(at)
    }
  }
  const limit = approaches.length + party.length * 2
  for (let i = 0; i < limit; i++) {
    const visible = view()
    if (visible.mission?.outcome === 'won') return
    // After a capture the entire party can enter the fort. Select them
    // again if needed. The march order keeps the last guard in each fort.
    const survivors = visible.settlers.filter(s => s.owner === 1 && party.includes(s.id) && !s.aboard)
    const field = survivors.filter(s => !s.inside)
    const soldiers = (field.length ? field : survivors).map(s => s.id)
    if (!soldiers.length) fail('no free soldiers to assault the next fort')
    const target = visible.buildings.find(b => b.owner !== 1 && b.phase === 'active' && ['castle', 'small-tower', 'large-tower'].includes(b.type))
    if (target) {
      send('attack', { soldiers, building: target.id })
      game.advance(600)
    }
    else {
      const scout = approaches.shift()
      if (!scout) break
      send('move-soldiers', { soldiers, ...scout })
      game.advance(550)
    }
  }
  if (view().mission?.outcome !== 'won') fail('landing party did not capture every fort')
}
