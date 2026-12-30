/**
 * Dense Uint8Array-backed tile set implementing ReadonlySet<number> with O(1)
 * branchless membership tests and zero JS Set hash-table allocations.
 */
export class TileBitSet implements ReadonlySet<number> {
  readonly mask: Uint8Array
  private readonly tiles: Int32Array
  readonly size: number

  constructor(mask: Uint8Array, tiles: Int32Array, count: number) {
    this.mask = mask
    this.tiles = tiles
    this.size = count
  }

  has(tile: number): boolean {
    return tile >= 0 && tile < this.mask.length && this.mask[tile] === 1
  }

  forEach(callbackfn: (value: number, value2: number, set: ReadonlySet<number>) => void, thisArg?: unknown): void {
    const tiles = this.tiles, count = this.size
    for (let i = 0; i < count; i++) {
      const t = tiles[i]!
      callbackfn.call(thisArg, t, t, this)
    }
  }

  * [Symbol.iterator](): SetIterator<number> {
    const tiles = this.tiles, count = this.size
    for (let i = 0; i < count; i++) yield tiles[i]!
  }

  values(): SetIterator<number> {
    return this[Symbol.iterator]()
  }

  keys(): SetIterator<number> {
    return this[Symbol.iterator]()
  }

  * entries(): SetIterator<[number, number]> {
    const tiles = this.tiles, count = this.size
    for (let i = 0; i < count; i++) {
      const t = tiles[i]!
      yield [t, t]
    }
  }
}

export const EMPTY_TILE_SET: ReadonlySet<number> = new TileBitSet(new Uint8Array(0), new Int32Array(0), 0)
