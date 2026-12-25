import type { Sprite } from './s3-dat'
import { Buffer } from 'node:buffer'

interface Tile { sprite: Sprite, position: { x: number, y: number } }

/** Pack tall frames first, leaving one transparent pixel on every side.
 * Output positions stay in animation order. Only exact RGBA matches of the
 * same dimensions share storage. Every anchor and source stays in the index. */
export function packSprites(sprites: readonly Sprite[], width = 4096) {
  if (!Number.isInteger(width) || width < 3 || width > 4096) throw new Error('Invalid atlas width')
  const tiles = new Map<string, Tile>()
  const positions = sprites.map(sprite => {
    const { width: w, height: h, data } = sprite
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 0 || h < 0 || !w !== !h || data.length !== w * h * 4)
      throw new Error('Invalid sprite dimensions or RGBA byte count')
    if (!w) return { x: 1, y: 1 }
    if (w + 2 > width || h + 2 > width) throw new Error('Sprite does not fit in the atlas')
    const key = `${w}x${h}:${Bun.SHA256.hash(data, 'hex')}`
    const existing = tiles.get(key)
    if (existing) {
      if (!existing.sprite.data.equals(data)) throw new Error('Conflicting sprite data')
      return existing.position
    }
    const position = { x: 0, y: 0 }
    tiles.set(key, { sprite, position })
    return position
  })

  const ordered = [...tiles.values()].sort((a, b) => b.sprite.height - a.sprite.height || b.sprite.width - a.sprite.width)
  let x = 1, y = 1, rowHeight = 0
  for (const { sprite, position } of ordered) {
    if (x + sprite.width + 1 > width) {
      y += rowHeight + 2
      rowHeight = 0
      x = 1
    }
    position.x = x
    position.y = y
    rowHeight = Math.max(rowHeight, sprite.height)
    x += sprite.width + 2
  }

  const height = y + rowHeight + 1
  if (height > width) throw new Error('Frames do not fit in the atlas')
  const pixels = Buffer.alloc(width * height * 4)
  for (const { sprite, position } of ordered) {
    const stride = sprite.width * 4
    for (let row = 0; row < sprite.height; row++)
      sprite.data.copy(pixels, ((position.y + row) * width + position.x) * 4, row * stride, (row + 1) * stride)
  }
  return { width, height, positions, pixels }
}
