import { expect, test } from 'bun:test'
import { Buffer } from 'node:buffer'
import { packSprites } from '../../scripts/lib/atlas-layout'

function tile(width: number, height: number, color: number, offsetX = 0) {
  return { width, height, offsetX, offsetY: 0, data: Buffer.alloc(width * height * 4, color) }
}

test('the atlas reorders pixels only, keeps a transparent gutter and shares identical frames across anchors', () => {
  const sprites = [tile(2, 1, 1), tile(2, 2, 2), tile(2, 1, 1, -3), tile(1, 2, 1), tile(2, 1, 3), tile(0, 0, 0)]
  const { width, height, positions, pixels } = packSprites(sprites, 8)
  expect(positions).toHaveLength(sprites.length)
  expect(positions[0]).toEqual(positions[2])
  expect(positions[0]).not.toEqual(positions[3])
  expect(positions[0]).not.toEqual(positions[4])
  expect(positions[1]!.y).toBeLessThan(positions[0]!.y)
  expect(width).toBeLessThanOrEqual(8)
  expect(height).toBeLessThanOrEqual(8)
  for (const [index, sprite] of sprites.entries()) {
    const { x, y } = positions[index]!
    expect(x).toBeGreaterThan(0)
    expect(y).toBeGreaterThan(0)
    expect(x + sprite.width).toBeLessThan(width)
    expect(y + sprite.height).toBeLessThan(height)
    if (!sprite.width) continue
    for (let j = -1; j <= sprite.height; j++) {
      for (let i = -1; i <= sprite.width; i++) {
        const gutter = i < 0 || j < 0 || i === sprite.width || j === sprite.height
        const at = ((y + j) * width + x + i) * 4
        expect(pixels.subarray(at, at + 4)).toEqual(gutter ? Buffer.alloc(4) : sprite.data.subarray(0, 4))
      }
    }
  }
  expect(packSprites(sprites, 8)).toEqual({ width, height, positions, pixels })
})

test('invalid and overflowing sprites fail before writing an atlas', () => {
  expect(() => packSprites([tile(7, 1, 4)], 8)).toThrow('fit')
  expect(() => packSprites([tile(6, 4, 4), tile(6, 2, 1)], 8)).toThrow('fit')
  expect(() => packSprites([{ ...tile(3, 2, 1), width: 4 }], 8)).toThrow('Invalid')
})
