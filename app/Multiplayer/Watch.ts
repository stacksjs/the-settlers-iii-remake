import type { Session } from '../../resources/game/engine'
import { perceivedHeight, perceivedTerrain } from '../../resources/game/engine/perception'
import { scene } from '../../resources/game/scene'
import type { WatchMap, WatchItem } from '../../resources/game/watch-frame'

/** Project the same painter inputs as the player's map. The world, entity IDs,
 * commands, unrevealed tiles and private player records never cross this seam. */
export function watchMap(session: Session, player: number): WatchMap {
  const { map, players } = session.state
  const viewer = players[player - 1]!
  const known = (tile: number) => viewer.visible[tile] === 1 || (!!viewer.memory && viewer.explored[tile] === 1)
  const strips: number[][] = []
  let strip: number[] | undefined
  for (let tile = 0; tile < map.width * map.height; tile++) {
    if (!known(tile)) { strip = undefined; continue }
    if (!strip) { strip = [tile]; strips.push(strip) }
    strip.push((viewer.visible[tile]! << 16) | (perceivedHeight(map, viewer, tile) << 8) | perceivedTerrain(map, viewer, tile))
  }
  const items: WatchItem[] = []
  for (const item of scene(session, { player, shared: true })) {
    if (!known(item.tile)) continue
    const { kind, sprite, frame, view, owner, growth, working, health, phase, reveal, suspended, progress, ammo, variant } = item
    items.push({
      kind, sprite, frame, view, owner, growth, working, health, phase, reveal, suspended, progress, ammo, variant,
      action: item.action === 'working' ? 'working' : undefined,
      passengers: kind === 'ship' ? (item.cargoCount ?? 0) + (item.passengers ?? 0) : undefined,
      good: kind === 'donkey' && item.good ? 'loaded' : undefined,
    })
  }
  return { width: map.width, height: map.height, strips, items }
}
