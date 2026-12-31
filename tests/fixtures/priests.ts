import { audit } from '@stacksjs/ts-game-engine/simulation'
import { anchors, landscape, place, session, until } from './engine'

/** Complete both temples with carriers and builders. All manna comes from construction and wine deliveries. */
export function templeSettlement() {
  const desert = { x: 66, y: 55 }
  const map = landscape([{ kind: 'terrain', id: 'desert', ...desert, radius: 2 }])
  const s = session({ seed: 43, map, goods: { plank: 36, stone: 42, wine: 12, hammer: 4, shovel: 4 } })
  const small = place(s, 'small-temple', anchors.west)
  const large = place(s, 'large-temple', anchors.south)
  until(s, () => s.state.players[0]!.religion?.manna === 20 && [...s.state.settlers.values()].some(p => p.profession === 'priest'), 18000, false)
  const priest = [...s.state.settlers.values()].find(p => p.profession === 'priest')!
  if (s.state.ledger[1]?.consumed.wine !== 12 || audit(s.context).length) throw new Error('Invalid temple opening')
  return { s, small: s.state.buildings.get(small)!, large: s.state.buildings.get(large)!, priest, desert }
}
