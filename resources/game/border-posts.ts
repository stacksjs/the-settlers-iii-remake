import type { MapState, RulesProfile } from './engine'
import { DIRECTIONS } from './engine/geometry'

// MapObjectDrawer.nextFrame/drawPlayerBorderObject, pinned remake 6ad8c42.
export const borderPostImage = { key: 'border-post', file: 13, sequence: 65, frame: 0 } as const
export const borderReferencePaths = [
  'jsettlers.graphics/src/main/java/jsettlers/graphics/map/draw/MapObjectDrawer.java',
  'jsettlers.graphics/src/main/java/jsettlers/graphics/map/MapContent.java',
  'jsettlers.logic/src/main/java/jsettlers/algorithms/borders/BordersThread.java',
  'jsettlers.logic/src/main/java/jsettlers/logic/map/grid/MainGrid.java',
  'jsettlers.logic/src/main/java/jsettlers/logic/map/grid/landscape/LandscapeGrid.java',
] as const

const DX = new Int8Array(DIRECTIONS.map(d => d[0]))
const DY = new Int8Array(DIRECTIONS.map(d => d[1]))

/** BordersThread ignores blocked landscape and neighbors beyond the map. */
export function borderPostAt(map: MapState, rules: RulesProfile, tile: number, sight?: Uint8Array): boolean {
  const owners = map.owner, owner = owners[tile]
  if (!owner) return false
  const width = map.width, height = map.height
  const y = (tile / width) | 0, x = tile - y * width
  if (!sight && x > 0 && x < width - 1 && y > 0 && y < height - 1
    && owners[tile - 1] === owner && owners[tile + 1] === owner
    && owners[tile - width] === owner && owners[tile + width] === owner
    && owners[tile - width - 1] === owner && owners[tile + width + 1] === owner) {
    return false
  }
  const terrains = rules.terrain, terrain = map.terrain
  if (!terrains[terrain[tile]!]!.walkable) return false
  for (let i = 0; i < 6; i++) {
    const nx = x + DX[i]!, ny = y + DY[i]!
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
    const neighbor = ny * width + nx
    if (sight && !sight[neighbor]) continue
    if (owners[neighbor] !== owner && terrains[terrain[neighbor]!]!.walkable) return true
  }
  return false
}
