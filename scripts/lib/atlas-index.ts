import type { AtlasFrame } from '@stacksjs/ts-game-engine/rendering/assets'

/** The proof manifest keeps the converter's source IDs and selection history.
 * Only geometry, layer links and the player palette are needed at runtime. */
export function atlasIndex(manifest: {
  version: number, atlas: string, width: number, height: number, playerSlots: unknown, sprites: readonly AtlasFrame[]
}): string {
  const { version, atlas, width, height, playerSlots } = manifest
  const sprites = manifest.sprites.map(f => ({
    key: f.key, frame: f.frame, x: f.x, y: f.y, width: f.width, height: f.height,
    offsetX: f.offsetX, offsetY: f.offsetY, torso: f.torso, shadow: f.shadow,
  }))
  return JSON.stringify({ version, atlas, width, height, playerSlots, sprites })
}
