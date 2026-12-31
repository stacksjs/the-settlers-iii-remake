import type { Session } from '@stacksjs/ts-game-engine/simulation'
import { scene } from '@stacksjs/ts-game-engine/rendering/scene'
import type { WatchMap, WatchItem } from '@stacksjs/ts-game-engine/netcode/watch-frame'

/** Project the same painter inputs as the player's map. The world, entity IDs,
 * commands, unrevealed tiles and private player records never cross this seam. */
export function watchMap(session: Session, player: number): WatchMap {
  const { map, players } = session.state
  const viewer = players[player - 1]!
  const vis = viewer.visible, exp = viewer.explored, mem = viewer.memory
  const mapElev = map.elevation, mapTerr = map.terrain
  const memElev = mem?.elevation, memTerr = mem?.terrain
  const strips: number[][] = []
  let strip: number[] | undefined
  for (let tile = 0, len = map.width * map.height; tile < len; tile++) {
    const isSeen = vis[tile] === 1
    if (!isSeen && !(mem && exp[tile] === 1)) { strip = undefined; continue }
    if (!strip) { strip = [tile]; strips.push(strip) }
    const useMem = !isSeen && mem !== undefined
    const elev = useMem ? memElev![tile]! : mapElev[tile]!
    const terr = useMem ? memTerr![tile]! : mapTerr[tile]!
    strip.push(((isSeen ? 1 : 0) << 16) | (elev << 8) | terr)
  }
  const items: WatchItem[] = []
  for (const item of scene(session, { player, shared: true })) {
    const t = item.tile
    if (vis[t] !== 1 && !(mem && exp[t] === 1)) continue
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
