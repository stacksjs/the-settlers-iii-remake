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

  union<U>(other: ReadonlySetLike<U>): Set<number | U> {
    const out = new Set<number | U>(this)
    const keys = other.keys()
    for (let step = keys.next(); !step.done; step = keys.next()) out.add(step.value)
    return out
  }

  intersection<U>(other: ReadonlySetLike<U>): Set<number & U> {
    const out = new Set<number & U>()
    const tiles = this.tiles, count = this.size
    for (let i = 0; i < count; i++) {
      const t = tiles[i]! as number & U
      if (other.has(t)) out.add(t)
    }
    return out
  }

  difference<U>(other: ReadonlySetLike<U>): Set<number> {
    const out = new Set<number>()
    const tiles = this.tiles, count = this.size
    for (let i = 0; i < count; i++) {
      const t = tiles[i]!
      if (!other.has(t as unknown as U)) out.add(t)
    }
    return out
  }

  symmetricDifference<U>(other: ReadonlySetLike<U>): Set<number | U> {
    const out = new Set<number | U>(this)
    const keys = other.keys()
    for (let step = keys.next(); !step.done; step = keys.next()) {
      if (out.has(step.value)) out.delete(step.value)
      else out.add(step.value)
    }
    return out
  }

  isSubsetOf(other: ReadonlySetLike<unknown>): boolean {
    if (this.size > other.size) return false
    const tiles = this.tiles, count = this.size
    for (let i = 0; i < count; i++) if (!other.has(tiles[i]!)) return false
    return true
  }

  isSupersetOf(other: ReadonlySetLike<unknown>): boolean {
    if (this.size < other.size) return false
    const keys = other.keys()
    for (let step = keys.next(); !step.done; step = keys.next()) {
      if (typeof step.value !== 'number' || !this.has(step.value)) return false
    }
    return true
  }

  isDisjointFrom(other: ReadonlySetLike<unknown>): boolean {
    const tiles = this.tiles, count = this.size
    for (let i = 0; i < count; i++) if (other.has(tiles[i]!)) return false
    return true
  }
}

export const EMPTY_TILE_SET: ReadonlySet<number> = new TileBitSet(new Uint8Array(0), new Int32Array(0), 0)
