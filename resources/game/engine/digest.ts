import type { MissionState } from './mission'
import type { Building, Job, Ledger, Op, Player, Program, Settler, Soldier, Stack, State } from './state'
import { canonical } from './hash'
import { playerEntities } from './perception'

// The state checksum (save format 3 onward). Map and fog layers are hashed in
// square chunks; the checksum combines the chunk hashes with the canonical
// entity text. A session keeps the chunk hashes and rehashes only chunks the
// simulation wrote to, so per-tick cost follows what changed instead of the
// map size, while a full recomputation gives the same value on any host.

export const CHUNK = 32
export const LAYERS = ['terrain', 'elevation', 'resource', 'resourceAmount', 'object', 'objectAmount', 'objectSince', 'owner'] as const

/** Which chunks the simulation wrote to since their hashes were last taken. Derived, never saved. */
export interface ChunkDigest { columns: number, rows: number, dirty: Uint8Array, hashes: Uint32Array }

export function createDigest(width: number, height: number): ChunkDigest {
  const columns = Math.ceil(width / CHUNK), rows = Math.ceil(height / CHUNK)
  return { columns, rows, dirty: new Uint8Array(columns * rows).fill(1), hashes: new Uint32Array(columns * rows) }
}

/** Marks the chunk holding a tile as changed. Every write to a map or fog layer during play goes through here. */
export function touch(digest: ChunkDigest, width: number, tile: number): void {
  digest.dirty[Math.floor(Math.floor(tile / width) / CHUNK) * digest.columns + Math.floor((tile % width) / CHUNK)] = 1
}

// Hashes stay signed 32-bit integers until they are written out, so no step converts to a double.
const PRIME = 0x01000193, OFFSET = 0x811C9DC5 | 0
const PRIME_SQUARED = Math.imul(PRIME, PRIME)
const PRIME_POW_3 = Math.imul(PRIME_SQUARED, PRIME)
const PRIME_POW_4 = Math.imul(PRIME_SQUARED, PRIME_SQUARED)
const PRIME_POW_5 = Math.imul(PRIME_POW_4, PRIME)
const PRIME_POW_6 = Math.imul(PRIME_POW_5, PRIME)
const PRIME_POW_7 = Math.imul(PRIME_POW_6, PRIME)
const PRIME_POW_9 = Math.imul(Math.imul(PRIME_POW_4, PRIME_POW_4), PRIME)
const PRIME_POW_10 = Math.imul(PRIME_POW_9, PRIME)
const PRIME_POW_20 = Math.imul(PRIME_POW_10, PRIME_POW_10)
const PRIME_POW_30 = Math.imul(PRIME_POW_20, PRIME_POW_10)
const PRIME_POW_40 = Math.imul(PRIME_POW_20, PRIME_POW_20)
const PRIME_POW_46 = Math.imul(PRIME_POW_40, PRIME_POW_6)
const DIGIT_BUF = new Uint8Array(24)
const DIGIT_HUNDREDS = new Uint8Array(1000)
const DIGIT_TENS = new Uint8Array(1000)
const DIGIT_ONES = new Uint8Array(1000)
for (let i = 0; i < 1000; i++) {
  DIGIT_HUNDREDS[i] = 0x30 + ((i / 100) | 0)
  DIGIT_TENS[i] = 0x30 + (((i / 10) | 0) % 10)
  DIGIT_ONES[i] = 0x30 + (i % 10)
}

const chunkExploredScratch: Uint8Array[] = []
const chunkVisibleScratch: Uint8Array[] = []
const chunkMemTerrainScratch: (Uint8Array | null)[] = []
const chunkMemElevScratch: (Uint8Array | null)[] = []
const chunkMemObjScratch: (Uint8Array | null)[] = []
const chunkMemAmtScratch: (Uint16Array | null)[] = []
const chunkMemAgeScratch: (Uint32Array | null)[] = []

function chunkHash(state: State, players: Player[], chunk: number, columns: number): number {
  const map = state.map, width = map.width, height = map.height
  const cx = (chunk % columns) * CHUNK, cy = Math.floor(chunk / columns) * CHUNK
  const xEnd = cx + CHUNK < width ? cx + CHUNK : width
  const yEnd = cy + CHUNK < height ? cy + CHUNK : height
  const { terrain, elevation, resource, resourceAmount, object, objectAmount, objectSince, owner } = map
  const pCount = players.length
  let h = OFFSET
  // Fast zero-allocation specialization for the standard 4-player fog-of-war game.
  if (pCount === 4) {
    const p0 = players[0]!, p1 = players[1]!, p2 = players[2]!, p3 = players[3]!
    const m0 = p0.memory, m1 = p1.memory, m2 = p2.memory, m3 = p3.memory
    if (m0 && m1 && m2 && m3) {
      const e0 = p0.explored, v0 = p0.visible, mt0 = m0.terrain, me0 = m0.elevation, mo0 = m0.object, ma0 = m0.amount, mg0 = m0.age
      const e1 = p1.explored, v1 = p1.visible, mt1 = m1.terrain, me1 = m1.elevation, mo1 = m1.object, ma1 = m1.amount, mg1 = m1.age
      const e2 = p2.explored, v2 = p2.visible, mt2 = m2.terrain, me2 = m2.elevation, mo2 = m2.object, ma2 = m2.amount, mg2 = m2.age
      const e3 = p3.explored, v3 = p3.visible, mt3 = m3.terrain, me3 = m3.elevation, mo3 = m3.object, ma3 = m3.amount, mg3 = m3.age
      for (let y = cy; y < yEnd; y++) {
        const row = y * width
        for (let x = cx; x < xEnd; x++) {
          const t = row + x
          h = Math.imul(h ^ terrain[t]!, PRIME)
          h = Math.imul(h ^ elevation[t]!, PRIME)
          const res = resource[t]!, ra = resourceAmount[t]!, ob = object[t]!, oa = objectAmount[t]!, os = objectSince[t]!, ow = owner[t]!
          const s0 = e0[t]! | (v0[t]! << 1)
          const s1 = e1[t]! | (v1[t]! << 1)
          const s2 = e2[t]! | (v2[t]! << 1)
          const s3 = e3[t]! | (v3[t]! << 1)
          if ((res | ra | ob | oa | os | ow | s0 | s1 | s2 | s3) === 0) {
            h = Math.imul(h, PRIME_POW_46)
            continue
          }
          h = Math.imul(h ^ res, PRIME)
          if ((ra | ob | oa | os | ow) === 0) {
            h = Math.imul(h, PRIME_POW_5)
          }
          else {
            h = Math.imul(h ^ (ra & 255), PRIME)
            if (ra > 255) {
              h = Math.imul(h ^ ((ra >> 8) & 255), PRIME)
              h = Math.imul(h ^ ((ra >> 16) & 255), PRIME)
              h = Math.imul(h ^ ((ra >> 24) & 255), PRIME)
            }
            if ((ob | oa | os) === 0) {
              h = Math.imul(h, PRIME_POW_3)
            }
            else {
              h = Math.imul(h ^ ob, PRIME)
              h = Math.imul(h ^ (oa & 255), PRIME)
              if (oa > 255) {
                h = Math.imul(h ^ ((oa >> 8) & 255), PRIME)
                h = Math.imul(h ^ ((oa >> 16) & 255), PRIME)
                h = Math.imul(h ^ ((oa >> 24) & 255), PRIME)
              }
              h = Math.imul(h ^ (os & 255), PRIME)
              if (os > 255) {
                h = Math.imul(h ^ ((os >> 8) & 255), PRIME)
                h = Math.imul(h ^ ((os >> 16) & 255), PRIME)
                h = Math.imul(h ^ ((os >> 24) & 255), PRIME)
              }
            }
            h = Math.imul(h ^ ow, PRIME)
          }
          if ((s0 | s1 | s2 | s3) === 0) {
            h = Math.imul(h, PRIME_POW_40)
            continue
          }
          if (s0 !== 1 && s1 !== 1 && s2 !== 1 && s3 !== 1) {
            if ((s1 | s2 | s3) === 0) {
              h = Math.imul(Math.imul(h ^ s0, PRIME_POW_10), PRIME_POW_30)
            }
            else {
              h = Math.imul(h ^ s0, PRIME_POW_10)
              h = Math.imul(h ^ s1, PRIME_POW_10)
              h = Math.imul(h ^ s2, PRIME_POW_10)
              h = Math.imul(h ^ s3, PRIME_POW_10)
            }
            continue
          }
          if (s0 !== 1) h = Math.imul(h ^ s0, PRIME_POW_10)
          else {
            h = Math.imul(h ^ 1, PRIME)
            h = Math.imul(h ^ mt0[t]!, PRIME)
            h = Math.imul(h ^ me0[t]!, PRIME)
            const mo = mo0[t]!, amount = ma0[t]!, age = mg0[t]!
            if ((mo | amount | age) === 0) {
              h = Math.imul(h, PRIME_POW_7)
            }
            else {
              h = Math.imul(h ^ mo, PRIME)
              h = Math.imul(h ^ (amount & 255), PRIME)
              h = Math.imul(h ^ ((amount >>> 8) & 255), PRIME)
              h = Math.imul(h ^ (age & 255), PRIME)
              h = Math.imul(h ^ ((age >>> 8) & 255), PRIME)
              h = Math.imul(h ^ ((age >>> 16) & 255), PRIME)
              h = Math.imul(h ^ ((age >>> 24) & 255), PRIME)
            }
          }
          if (s1 !== 1) h = Math.imul(h ^ s1, PRIME_POW_10)
          else {
            h = Math.imul(h ^ 1, PRIME)
            h = Math.imul(h ^ mt1[t]!, PRIME)
            h = Math.imul(h ^ me1[t]!, PRIME)
            const mo = mo1[t]!, amount = ma1[t]!, age = mg1[t]!
            if ((mo | amount | age) === 0) {
              h = Math.imul(h, PRIME_POW_7)
            }
            else {
              h = Math.imul(h ^ mo, PRIME)
              h = Math.imul(h ^ (amount & 255), PRIME)
              h = Math.imul(h ^ ((amount >>> 8) & 255), PRIME)
              h = Math.imul(h ^ (age & 255), PRIME)
              h = Math.imul(h ^ ((age >>> 8) & 255), PRIME)
              h = Math.imul(h ^ ((age >>> 16) & 255), PRIME)
              h = Math.imul(h ^ ((age >>> 24) & 255), PRIME)
            }
          }
          if (s2 !== 1) h = Math.imul(h ^ s2, PRIME_POW_10)
          else {
            h = Math.imul(h ^ 1, PRIME)
            h = Math.imul(h ^ mt2[t]!, PRIME)
            h = Math.imul(h ^ me2[t]!, PRIME)
            const mo = mo2[t]!, amount = ma2[t]!, age = mg2[t]!
            if ((mo | amount | age) === 0) {
              h = Math.imul(h, PRIME_POW_7)
            }
            else {
              h = Math.imul(h ^ mo, PRIME)
              h = Math.imul(h ^ (amount & 255), PRIME)
              h = Math.imul(h ^ ((amount >>> 8) & 255), PRIME)
              h = Math.imul(h ^ (age & 255), PRIME)
              h = Math.imul(h ^ ((age >>> 8) & 255), PRIME)
              h = Math.imul(h ^ ((age >>> 16) & 255), PRIME)
              h = Math.imul(h ^ ((age >>> 24) & 255), PRIME)
            }
          }
          if (s3 !== 1) h = Math.imul(h ^ s3, PRIME_POW_10)
          else {
            h = Math.imul(h ^ 1, PRIME)
            h = Math.imul(h ^ mt3[t]!, PRIME)
            h = Math.imul(h ^ me3[t]!, PRIME)
            const mo = mo3[t]!, amount = ma3[t]!, age = mg3[t]!
            if ((mo | amount | age) === 0) {
              h = Math.imul(h, PRIME_POW_7)
            }
            else {
              h = Math.imul(h ^ mo, PRIME)
              h = Math.imul(h ^ (amount & 255), PRIME)
              h = Math.imul(h ^ ((amount >>> 8) & 255), PRIME)
              h = Math.imul(h ^ (age & 255), PRIME)
              h = Math.imul(h ^ ((age >>> 8) & 255), PRIME)
              h = Math.imul(h ^ ((age >>> 16) & 255), PRIME)
              h = Math.imul(h ^ ((age >>> 24) & 255), PRIME)
            }
          }
        }
      }
      return h
    }
  }
  const pExplored = chunkExploredScratch
  const pVisible = chunkVisibleScratch
  const pMemTerrain = chunkMemTerrainScratch
  const pMemElev = chunkMemElevScratch
  const pMemObj = chunkMemObjScratch
  const pMemAmt = chunkMemAmtScratch
  const pMemAge = chunkMemAgeScratch
  let anyMemory = false
  for (let pi = 0; pi < pCount; pi++) {
    const p = players[pi]!
    pExplored[pi] = p.explored
    pVisible[pi] = p.visible
    const mem = p.memory
    if (mem) {
      anyMemory = true
      pMemTerrain[pi] = mem.terrain
      pMemElev[pi] = mem.elevation
      pMemObj[pi] = mem.object
      pMemAmt[pi] = mem.amount
      pMemAge[pi] = mem.age
    }
    else {
      pMemTerrain[pi] = pMemElev[pi] = pMemObj[pi] = null
      pMemAmt[pi] = null
      pMemAge[pi] = null
    }
  }
  if (!anyMemory) {
    if (pCount === 1) {
      const e0 = pExplored[0]!, v0 = pVisible[0]!
      for (let y = cy; y < yEnd; y++) {
        const row = y * width
        for (let x = cx; x < xEnd; x++) {
          const t = row + x
          h = Math.imul(h ^ (terrain[t]! & 255), PRIME)
          h = Math.imul(h ^ (elevation[t]! & 255), PRIME)
          h = Math.imul(h ^ (resource[t]! & 255), PRIME)
          const ra = resourceAmount[t]!
          h = Math.imul(h ^ (ra & 255), PRIME)
          if (ra > 255) {
            h = Math.imul(h ^ ((ra >> 8) & 255), PRIME)
            h = Math.imul(h ^ ((ra >> 16) & 255), PRIME)
            h = Math.imul(h ^ ((ra >> 24) & 255), PRIME)
          }
          const ob = object[t]!, oa = objectAmount[t]!, os = objectSince[t]!
          if ((ob | oa | os) === 0) {
            h = Math.imul(h, PRIME_POW_3)
          }
          else {
            h = Math.imul(h ^ (ob & 255), PRIME)
            h = Math.imul(h ^ (oa & 255), PRIME)
            if (oa > 255) {
              h = Math.imul(h ^ ((oa >> 8) & 255), PRIME)
              h = Math.imul(h ^ ((oa >> 16) & 255), PRIME)
              h = Math.imul(h ^ ((oa >> 24) & 255), PRIME)
            }
            h = Math.imul(h ^ (os & 255), PRIME)
            if (os > 255) {
              h = Math.imul(h ^ ((os >> 8) & 255), PRIME)
              h = Math.imul(h ^ ((os >> 16) & 255), PRIME)
              h = Math.imul(h ^ ((os >> 24) & 255), PRIME)
            }
          }
          h = Math.imul(h ^ (owner[t]! & 255), PRIME)
          h = Math.imul(h ^ ((e0[t]! | (v0[t]! << 1)) & 255), PRIME)
        }
      }
      return h
    }
    for (let y = cy; y < yEnd; y++) {
      const row = y * width
      for (let x = cx; x < xEnd; x++) {
        const t = row + x
        h = Math.imul(h ^ (terrain[t]! & 255), PRIME)
        h = Math.imul(h ^ (elevation[t]! & 255), PRIME)
        h = Math.imul(h ^ (resource[t]! & 255), PRIME)
        const ra = resourceAmount[t]!
        h = Math.imul(h ^ (ra & 255), PRIME)
        if (ra > 255) {
          h = Math.imul(h ^ ((ra >> 8) & 255), PRIME)
          h = Math.imul(h ^ ((ra >> 16) & 255), PRIME)
          h = Math.imul(h ^ ((ra >> 24) & 255), PRIME)
        }
        const ob = object[t]!, oa = objectAmount[t]!, os = objectSince[t]!
        if ((ob | oa | os) === 0) {
          h = Math.imul(h, PRIME_POW_3)
        }
        else {
          h = Math.imul(h ^ (ob & 255), PRIME)
          h = Math.imul(h ^ (oa & 255), PRIME)
          if (oa > 255) {
            h = Math.imul(h ^ ((oa >> 8) & 255), PRIME)
            h = Math.imul(h ^ ((oa >> 16) & 255), PRIME)
            h = Math.imul(h ^ ((oa >> 24) & 255), PRIME)
          }
          h = Math.imul(h ^ (os & 255), PRIME)
          if (os > 255) {
            h = Math.imul(h ^ ((os >> 8) & 255), PRIME)
            h = Math.imul(h ^ ((os >> 16) & 255), PRIME)
            h = Math.imul(h ^ ((os >> 24) & 255), PRIME)
          }
        }
        h = Math.imul(h ^ (owner[t]! & 255), PRIME)
        for (let pi = 0; pi < pCount; pi++) {
          h = Math.imul(h ^ ((pExplored[pi]![t]! | (pVisible[pi]![t]! << 1)) & 255), PRIME)
        }
      }
    }
    return h
  }
  if (pCount === 2 && pMemTerrain[0] && pMemTerrain[1]) {
    const e0 = pExplored[0]!, v0 = pVisible[0]!, mt0 = pMemTerrain[0]!, me0 = pMemElev[0]!, mo0 = pMemObj[0]!, ma0 = pMemAmt[0]!, mg0 = pMemAge[0]!
    const e1 = pExplored[1]!, v1 = pVisible[1]!, mt1 = pMemTerrain[1]!, me1 = pMemElev[1]!, mo1 = pMemObj[1]!, ma1 = pMemAmt[1]!, mg1 = pMemAge[1]!
    for (let y = cy; y < yEnd; y++) {
      const row = y * width
      for (let x = cx; x < xEnd; x++) {
        const t = row + x
        h = Math.imul(h ^ (terrain[t]! & 255), PRIME)
        h = Math.imul(h ^ (elevation[t]! & 255), PRIME)
        h = Math.imul(h ^ (resource[t]! & 255), PRIME)
        const ra = resourceAmount[t]!
        h = Math.imul(h ^ (ra & 255), PRIME)
        if (ra > 255) {
          h = Math.imul(h ^ ((ra >> 8) & 255), PRIME)
          h = Math.imul(h ^ ((ra >> 16) & 255), PRIME)
          h = Math.imul(h ^ ((ra >> 24) & 255), PRIME)
        }
        const ob = object[t]!, oa = objectAmount[t]!, os = objectSince[t]!
        if ((ob | oa | os) === 0) {
          h = Math.imul(h, PRIME_POW_3)
        }
        else {
          h = Math.imul(h ^ (ob & 255), PRIME)
          h = Math.imul(h ^ (oa & 255), PRIME)
          if (oa > 255) {
            h = Math.imul(h ^ ((oa >> 8) & 255), PRIME)
            h = Math.imul(h ^ ((oa >> 16) & 255), PRIME)
            h = Math.imul(h ^ ((oa >> 24) & 255), PRIME)
          }
          h = Math.imul(h ^ (os & 255), PRIME)
          if (os > 255) {
            h = Math.imul(h ^ ((os >> 8) & 255), PRIME)
            h = Math.imul(h ^ ((os >> 16) & 255), PRIME)
            h = Math.imul(h ^ ((os >> 24) & 255), PRIME)
          }
        }
        h = Math.imul(h ^ (owner[t]! & 255), PRIME)
        const s0 = (e0[t]! | (v0[t]! << 1)) & 255
        h = Math.imul(h ^ s0, PRIME)
        if (s0 !== 1) h = Math.imul(h, PRIME_POW_9)
        else {
          h = Math.imul(h ^ (mt0[t]! & 255), PRIME)
          h = Math.imul(h ^ (me0[t]! & 255), PRIME)
          h = Math.imul(h ^ (mo0[t]! & 255), PRIME)
          const amount = ma0[t]!, age = mg0[t]!
          h = Math.imul(h ^ (amount & 255), PRIME)
          h = Math.imul(h ^ ((amount >>> 8) & 255), PRIME)
          h = Math.imul(h ^ (age & 255), PRIME)
          h = Math.imul(h ^ ((age >>> 8) & 255), PRIME)
          h = Math.imul(h ^ ((age >>> 16) & 255), PRIME)
          h = Math.imul(h ^ ((age >>> 24) & 255), PRIME)
        }
        const s1 = (e1[t]! | (v1[t]! << 1)) & 255
        h = Math.imul(h ^ s1, PRIME)
        if (s1 !== 1) h = Math.imul(h, PRIME_POW_9)
        else {
          h = Math.imul(h ^ (mt1[t]! & 255), PRIME)
          h = Math.imul(h ^ (me1[t]! & 255), PRIME)
          h = Math.imul(h ^ (mo1[t]! & 255), PRIME)
          const amount = ma1[t]!, age = mg1[t]!
          h = Math.imul(h ^ (amount & 255), PRIME)
          h = Math.imul(h ^ ((amount >>> 8) & 255), PRIME)
          h = Math.imul(h ^ (age & 255), PRIME)
          h = Math.imul(h ^ ((age >>> 8) & 255), PRIME)
          h = Math.imul(h ^ ((age >>> 16) & 255), PRIME)
          h = Math.imul(h ^ ((age >>> 24) & 255), PRIME)
        }
      }
    }
    return h
  }
  for (let y = cy; y < yEnd; y++) {
    const row = y * width
    for (let x = cx; x < xEnd; x++) {
      const t = row + x
      h = Math.imul(h ^ (terrain[t]! & 255), PRIME)
      h = Math.imul(h ^ (elevation[t]! & 255), PRIME)
      h = Math.imul(h ^ (resource[t]! & 255), PRIME)
      const ra = resourceAmount[t]!
      h = Math.imul(h ^ (ra & 255), PRIME)
      if (ra > 255) {
        h = Math.imul(h ^ ((ra >> 8) & 255), PRIME)
        h = Math.imul(h ^ ((ra >> 16) & 255), PRIME)
        h = Math.imul(h ^ ((ra >> 24) & 255), PRIME)
      }
      const ob = object[t]!, oa = objectAmount[t]!, os = objectSince[t]!
      if ((ob | oa | os) === 0) {
        h = Math.imul(h, PRIME_POW_3)
      }
      else {
        h = Math.imul(h ^ (ob & 255), PRIME)
        h = Math.imul(h ^ (oa & 255), PRIME)
        if (oa > 255) {
          h = Math.imul(h ^ ((oa >> 8) & 255), PRIME)
          h = Math.imul(h ^ ((oa >> 16) & 255), PRIME)
          h = Math.imul(h ^ ((oa >> 24) & 255), PRIME)
        }
        h = Math.imul(h ^ (os & 255), PRIME)
        if (os > 255) {
          h = Math.imul(h ^ ((os >> 8) & 255), PRIME)
          h = Math.imul(h ^ ((os >> 16) & 255), PRIME)
          h = Math.imul(h ^ ((os >> 24) & 255), PRIME)
        }
      }
      h = Math.imul(h ^ (owner[t]! & 255), PRIME)
      for (let pi = 0; pi < pCount; pi++) {
        const sight = (pExplored[pi]![t]! | (pVisible[pi]![t]! << 1)) & 255
        h = Math.imul(h ^ sight, PRIME)
        const mt = pMemTerrain[pi]
        if (mt) {
          // By world-memory invariant (verified in save.ts), unexplored (sight=0) and
          // currently visible (sight=3) tiles always hold all-zero memory fields, so
          // hashing 9 zero bytes collapses identically to Math.imul(h, PRIME^9).
          if (sight !== 1) {
            h = Math.imul(h, PRIME_POW_9)
          }
          else {
            h = Math.imul(h ^ (mt[t]! & 255), PRIME)
            h = Math.imul(h ^ (pMemElev[pi]![t]! & 255), PRIME)
            h = Math.imul(h ^ (pMemObj[pi]![t]! & 255), PRIME)
            const amount = pMemAmt[pi]![t]!, age = pMemAge[pi]![t]!
            h = Math.imul(h ^ (amount & 255), PRIME)
            h = Math.imul(h ^ ((amount >>> 8) & 255), PRIME)
            h = Math.imul(h ^ (age & 255), PRIME)
            h = Math.imul(h ^ ((age >>> 8) & 255), PRIME)
            h = Math.imul(h ^ ((age >>> 16) & 255), PRIME)
            h = Math.imul(h ^ ((age >>> 24) & 255), PRIME)
          }
        }
      }
    }
  }
  return h
}

// Stream FNV-1a over UTF-16 code units of canonical(value) without building a
// large intermediate JSON string. Matches canonical() + UTF-16 FNV-1a bit-for-bit.
// Module-level functions avoid per-call closure allocations and keep the hash
// accumulator out of a heap-captured lexical environment.
let h = OFFSET

function word(n: number): void {
  h = Math.imul(h ^ (n & 255), PRIME)
  h = Math.imul(h ^ ((n >>> 8) & 255), PRIME)
  h = Math.imul(h ^ ((n >>> 16) & 255), PRIME)
  h = Math.imul(h ^ ((n >>> 24) & 255), PRIME)
}

// ASCII code unit (high UTF-16 byte is 0, so two PRIME multiplications combine).
function ascii(code: number): void {
  h = Math.imul(h ^ code, PRIME_SQUARED)
}

function asciiText(s: string): void {
  let hash = h
  const len = s.length
  let i = 0
  const limit = len - 3
  while (i < limit) {
    hash = Math.imul(hash ^ s.charCodeAt(i), PRIME_SQUARED)
    hash = Math.imul(hash ^ s.charCodeAt(i + 1), PRIME_SQUARED)
    hash = Math.imul(hash ^ s.charCodeAt(i + 2), PRIME_SQUARED)
    hash = Math.imul(hash ^ s.charCodeAt(i + 3), PRIME_SQUARED)
    i += 4
  }
  while (i < len) {
    hash = Math.imul(hash ^ s.charCodeAt(i++), PRIME_SQUARED)
  }
  h = hash
}

function text(s: string): void {
  let hash = h
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c <= 255) hash = Math.imul(hash ^ c, PRIME_SQUARED)
    else {
      hash = Math.imul(hash ^ (c & 255), PRIME)
      hash = Math.imul(hash ^ (c >>> 8), PRIME)
    }
  }
  h = hash
}

function hashAsciiBytes(buf: Uint8Array): void {
  let hash = h
  const len = buf.length
  let i = 0
  const limit = len - 3
  while (i < limit) {
    hash = Math.imul(hash ^ buf[i]!, PRIME_SQUARED)
    hash = Math.imul(hash ^ buf[i + 1]!, PRIME_SQUARED)
    hash = Math.imul(hash ^ buf[i + 2]!, PRIME_SQUARED)
    hash = Math.imul(hash ^ buf[i + 3]!, PRIME_SQUARED)
    i += 4
  }
  while (i < len) {
    hash = Math.imul(hash ^ buf[i++]!, PRIME_SQUARED)
  }
  h = hash
}

function isSimpleAscii(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 0x20 || c === 0x22 || c === 0x5C || c > 0xFF) return false
  }
  return true
}

function encodeAsciiString(s: string): Uint8Array {
  const len = s.length
  const buf = new Uint8Array(len)
  for (let i = 0; i < len; i++) buf[i] = s.charCodeAt(i)
  return buf
}

const eventByteCache = new WeakMap<object, Uint8Array | null>()
const resultByteCache = new WeakMap<object, Uint8Array | null>()
const missionDefByteCache = new WeakMap<object, Uint8Array | null>()
const uint8WordsCache = new WeakMap<Uint8Array, Uint32Array | null>()

function wordsOfBytes(arr: Uint8Array): Uint32Array | null {
  let hit = uint8WordsCache.get(arr)
  if (hit === undefined) {
    hit = (arr.byteOffset & 3) === 0 && (arr.byteLength & 3) === 0
      ? new Uint32Array(arr.buffer, arr.byteOffset, arr.byteLength >>> 2)
      : null
    uint8WordsCache.set(arr, hit)
  }
  return hit
}

function isLatin1(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) > 0xFF) return false
  }
  return true
}

function visitStringRecord(rec: Record<string, string>): void {
  const keys = Object.keys(rec)
  if (keys.length === 0) { ascii(0x7B); ascii(0x7D); return }
  if (keys.length > 1) keys.sort()
  ascii(0x7B)
  let first = true
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!, member = rec[key]
    if (member === undefined) continue
    if (!first) ascii(0x2C)
    first = false
    quoted(key)
    ascii(0x3A)
    quoted(member)
  }
  ascii(0x7D)
}

function visitMission(m: MissionState): void {
  asciiText('{"definition":')
  let cached = missionDefByteCache.get(m.definition)
  if (cached === undefined) {
    const raw = canonical(m.definition)
    cached = isLatin1(raw) ? encodeAsciiString(raw) : null
    missionDefByteCache.set(m.definition, cached)
  }
  if (cached) hashAsciiBytes(cached)
  else visit(m.definition)
  asciiText(',"fired":[')
  const fired = m.fired
  for (let i = 0; i < fired.length; i++) {
    if (i > 0) ascii(0x2C)
    quoted(fired[i]!)
  }
  asciiText('],"objectives":')
  visitStringRecord(m.objectives)
  asciiText(',"outcome":')
  visitStringRecord(m.outcome)
  ascii(0x7D)
}

const quotedByteCache = new Map<string, Uint8Array>()

function quoted(s: string): void {
  const cached = quotedByteCache.get(s)
  if (cached) {
    hashAsciiBytes(cached)
    return
  }
  const slen = s.length
  let hash = Math.imul(h ^ 0x22, PRIME_SQUARED)
  let simpleAscii = slen <= 48 && quotedByteCache.size < 512
  let i = 0
  const limit = slen - 3
  while (i < limit) {
    const c0 = s.charCodeAt(i), c1 = s.charCodeAt(i + 1), c2 = s.charCodeAt(i + 2), c3 = s.charCodeAt(i + 3)
    if (c0 < 0x20 || c0 === 0x22 || c0 === 0x5C || c0 > 0xFF
      || c1 < 0x20 || c1 === 0x22 || c1 === 0x5C || c1 > 0xFF
      || c2 < 0x20 || c2 === 0x22 || c2 === 0x5C || c2 > 0xFF
      || c3 < 0x20 || c3 === 0x22 || c3 === 0x5C || c3 > 0xFF) {
      simpleAscii = false
      break
    }
    hash = Math.imul(hash ^ c0, PRIME_SQUARED)
    hash = Math.imul(hash ^ c1, PRIME_SQUARED)
    hash = Math.imul(hash ^ c2, PRIME_SQUARED)
    hash = Math.imul(hash ^ c3, PRIME_SQUARED)
    i += 4
  }
  for (; i < slen; i++) {
    const c = s.charCodeAt(i)
    if (c < 0x20 || c === 0x22 || c === 0x5C || c >= 0xD800) {
      text(JSON.stringify(s))
      return
    }
    if (c <= 255) hash = Math.imul(hash ^ c, PRIME_SQUARED)
    else {
      simpleAscii = false
      hash = Math.imul(hash ^ (c & 255), PRIME)
      hash = Math.imul(hash ^ (c >>> 8), PRIME)
    }
  }
  if (simpleAscii) {
    const buf = new Uint8Array(slen + 2)
    buf[0] = 0x22
    for (let j = 0; j < slen; j++) buf[j + 1] = s.charCodeAt(j)
    buf[slen + 1] = 0x22
    quotedByteCache.set(s, buf)
  }
  h = Math.imul(hash ^ 0x22, PRIME_SQUARED)
}

function intSlow(n: number): void {
  let hash = h
  let v = n
  if (v < 0) { hash = Math.imul(hash ^ 0x2D, PRIME_SQUARED); v = -v }
  if (v < 10) { h = Math.imul(hash ^ (0x30 + v), PRIME_SQUARED); return }
  if (v < 100) {
    hash = Math.imul(hash ^ DIGIT_TENS[v]!, PRIME_SQUARED)
    h = Math.imul(hash ^ DIGIT_ONES[v]!, PRIME_SQUARED)
    return
  }
  if (v < 1000) {
    hash = Math.imul(hash ^ DIGIT_HUNDREDS[v]!, PRIME_SQUARED)
    hash = Math.imul(hash ^ DIGIT_TENS[v]!, PRIME_SQUARED)
    h = Math.imul(hash ^ DIGIT_ONES[v]!, PRIME_SQUARED)
    return
  }
  if (v < 10000) {
    const hi = (v / 100) | 0
    const lo = v - hi * 100
    hash = Math.imul(hash ^ DIGIT_TENS[hi]!, PRIME_SQUARED)
    hash = Math.imul(hash ^ DIGIT_ONES[hi]!, PRIME_SQUARED)
    hash = Math.imul(hash ^ DIGIT_TENS[lo]!, PRIME_SQUARED)
    h = Math.imul(hash ^ DIGIT_ONES[lo]!, PRIME_SQUARED)
    return
  }
  if (v < 100000) {
    const hi = (v / 1000) | 0
    const lo = v - hi * 1000
    hash = Math.imul(hash ^ DIGIT_TENS[hi]!, PRIME_SQUARED)
    hash = Math.imul(hash ^ DIGIT_ONES[hi]!, PRIME_SQUARED)
    hash = Math.imul(hash ^ DIGIT_HUNDREDS[lo]!, PRIME_SQUARED)
    hash = Math.imul(hash ^ DIGIT_TENS[lo]!, PRIME_SQUARED)
    h = Math.imul(hash ^ DIGIT_ONES[lo]!, PRIME_SQUARED)
    return
  }
  let len = 0
  if (v <= 0x7FFFFFFF) {
    while (v > 0) {
      DIGIT_BUF[len++] = 0x30 + (v % 10)
      v = (v / 10) | 0
    }
  }
  else {
    while (v > 0) {
      DIGIT_BUF[len++] = 0x30 + (v % 10)
      v = Math.floor(v / 10)
    }
  }
  for (let i = len - 1; i >= 0; i--) hash = Math.imul(hash ^ DIGIT_BUF[i]!, PRIME_SQUARED)
  h = hash
}

function int(n: number): void {
  if (n >= 0 && n < 100000) {
    let hash = h
    if (n < 10) { h = Math.imul(hash ^ (0x30 + n), PRIME_SQUARED); return }
    if (n < 100) {
      hash = Math.imul(hash ^ DIGIT_TENS[n]!, PRIME_SQUARED)
      h = Math.imul(hash ^ DIGIT_ONES[n]!, PRIME_SQUARED)
      return
    }
    if (n < 1000) {
      hash = Math.imul(hash ^ DIGIT_HUNDREDS[n]!, PRIME_SQUARED)
      hash = Math.imul(hash ^ DIGIT_TENS[n]!, PRIME_SQUARED)
      h = Math.imul(hash ^ DIGIT_ONES[n]!, PRIME_SQUARED)
      return
    }
    const hi = (n / 1000) | 0, lo = n - hi * 1000
    if (hi < 10) {
      hash = Math.imul(hash ^ (0x30 + hi), PRIME_SQUARED)
    }
    else {
      hash = Math.imul(hash ^ DIGIT_TENS[hi]!, PRIME_SQUARED)
      hash = Math.imul(hash ^ DIGIT_ONES[hi]!, PRIME_SQUARED)
    }
    hash = Math.imul(hash ^ DIGIT_HUNDREDS[lo]!, PRIME_SQUARED)
    hash = Math.imul(hash ^ DIGIT_TENS[lo]!, PRIME_SQUARED)
    h = Math.imul(hash ^ DIGIT_ONES[lo]!, PRIME_SQUARED)
    return
  }
  intSlow(n)
}

function visit(value: unknown): void {
  if (value === null) { text('null'); return }
  const kind = typeof value
  if (kind === 'number') {
    const n = value as number
    if (!Number.isFinite(n)) throw new TypeError('Canonical values must be finite')
    if (Number.isInteger(n) && n >= -0x1FFFFFFFFFFFFF && n <= 0x1FFFFFFFFFFFFF) { int(n); return }
    text(String(n))
    return
  }
  if (kind === 'string') { quoted(value as string); return }
  if (kind === 'boolean') { text(value ? 'true' : 'false'); return }
  if (kind !== 'object') { text('null'); return }
  if (Array.isArray(value)) {
    ascii(0x5B)
    for (let i = 0; i < value.length; i++) {
      if (i > 0) ascii(0x2C)
      visit(value[i])
    }
    ascii(0x5D)
    return
  }
  if (ArrayBuffer.isView(value)) {
    const view = value as unknown as ArrayLike<number>
    ascii(0x5B)
    for (let i = 0; i < view.length; i++) {
      if (i > 0) ascii(0x2C)
      int(view[i]!)
    }
    ascii(0x5D)
    return
  }
  const obj = value as Record<string, unknown>
  let k0: string | undefined, k1: string | undefined, k2: string | undefined, kCount = 0
  for (const k in obj) {
    if (obj[k] === undefined) continue
    if (kCount === 0) k0 = k
    else if (kCount === 1) k1 = k
    else if (kCount === 2) k2 = k
    kCount++
    if (kCount > 3) break
  }
  if (kCount === 0) { ascii(0x7B); ascii(0x7D); return }
  if (kCount === 1) {
    ascii(0x7B); quoted(k0!); ascii(0x3A); visit(obj[k0!]); ascii(0x7D)
    return
  }
  if (kCount === 2) {
    const a = k0! < k1! ? k0! : k1!, b = k0! < k1! ? k1! : k0!
    ascii(0x7B); quoted(a); ascii(0x3A); visit(obj[a]); ascii(0x2C); quoted(b); ascii(0x3A); visit(obj[b]); ascii(0x7D)
    return
  }
  if (kCount === 3) {
    let a = k0!, b = k1!, c = k2!
    if (a > b) { const t = a; a = b; b = t }
    if (b > c) { const t = b; b = c; c = t }
    if (a > b) { const t = a; a = b; b = t }
    ascii(0x7B); quoted(a); ascii(0x3A); visit(obj[a]); ascii(0x2C); quoted(b); ascii(0x3A); visit(obj[b]); ascii(0x2C); quoted(c); ascii(0x3A); visit(obj[c]); ascii(0x7D)
    return
  }
  const keys = Object.keys(obj)
  keys.sort()
  ascii(0x7B)
  let first = true
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!, member = obj[key]
    if (member === undefined) continue
    if (!first) ascii(0x2C)
    first = false
    quoted(key)
    ascii(0x3A)
    visit(member)
  }
  ascii(0x7D)
}

function strOrNull(s: string | null): void {
  if (s === null) asciiText('null')
  else quoted(s)
}

function intArray(arr: ArrayLike<number>): void {
  const len = arr.length
  if (len === 0) {
    h = Math.imul(Math.imul(h ^ 0x5B, PRIME_SQUARED) ^ 0x5D, PRIME_SQUARED)
    return
  }
  let hash = Math.imul(h ^ 0x5B, PRIME_SQUARED)
  const v0 = arr[0]!
  if (v0 >= 0 && v0 < 10) {
    hash = Math.imul(hash ^ (0x30 + v0), PRIME_SQUARED)
  }
  else if (v0 >= 10 && v0 < 100) {
    hash = Math.imul(hash ^ DIGIT_TENS[v0]!, PRIME_SQUARED)
    hash = Math.imul(hash ^ DIGIT_ONES[v0]!, PRIME_SQUARED)
  }
  else if (v0 >= 100 && v0 < 1000) {
    hash = Math.imul(hash ^ DIGIT_HUNDREDS[v0]!, PRIME_SQUARED)
    hash = Math.imul(hash ^ DIGIT_TENS[v0]!, PRIME_SQUARED)
    hash = Math.imul(hash ^ DIGIT_ONES[v0]!, PRIME_SQUARED)
  }
  else if (v0 >= 1000 && v0 < 100000) {
    const hi = (v0 / 1000) | 0, lo = v0 - hi * 1000
    if (hi < 10) hash = Math.imul(hash ^ (0x30 + hi), PRIME_SQUARED)
    else {
      hash = Math.imul(hash ^ DIGIT_TENS[hi]!, PRIME_SQUARED)
      hash = Math.imul(hash ^ DIGIT_ONES[hi]!, PRIME_SQUARED)
    }
    hash = Math.imul(hash ^ DIGIT_HUNDREDS[lo]!, PRIME_SQUARED)
    hash = Math.imul(hash ^ DIGIT_TENS[lo]!, PRIME_SQUARED)
    hash = Math.imul(hash ^ DIGIT_ONES[lo]!, PRIME_SQUARED)
  }
  else {
    h = hash
    intSlow(v0)
    hash = h
  }
  let i = 1
  const words = arr instanceof Uint8Array && len >= 64 ? wordsOfBytes(arr) : null
  const limit4 = len - 3
  const limit8 = len - 7
  const limit32 = len - 31
  while (i < len) {
    // Fast 32/8/4-byte word zero-run paths for sparse typed arrays (e.g. state.trails Uint8Array(65536)).
    if (words && (i & 3) === 0) {
      const wi = i >>> 2
      if (i < limit32 && (words[wi]! | words[wi + 1]! | words[wi + 2]! | words[wi + 3]! | words[wi + 4]! | words[wi + 5]! | words[wi + 6]! | words[wi + 7]!) === 0) {
        for (let z = 0; z < 4; z++) {
          hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
          hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
          hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
          hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
          hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
          hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
          hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
          hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
        }
        i += 32
        continue
      }
      if (i < limit8 && (words[wi]! | words[wi + 1]!) === 0) {
        hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
        hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
        hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
        hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
        hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
        hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
        hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
        hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
        i += 8
        continue
      }
      if (i < limit4 && words[wi] === 0) {
        hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
        hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
        hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
        hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
        i += 4
        continue
      }
    }
    else if (i < limit4 && (arr[i]! | arr[i + 1]! | arr[i + 2]! | arr[i + 3]!) === 0) {
      hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
      hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
      hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
      hash = Math.imul(Math.imul(hash ^ 0x2C, PRIME_SQUARED) ^ 0x30, PRIME_SQUARED)
      i += 4
      continue
    }
    const v = arr[i++]!
    hash = Math.imul(hash ^ 0x2C, PRIME_SQUARED)
    if (v >= 0 && v < 10) {
      hash = Math.imul(hash ^ (0x30 + v), PRIME_SQUARED)
    }
    else if (v >= 10 && v < 100) {
      hash = Math.imul(hash ^ DIGIT_TENS[v]!, PRIME_SQUARED)
      hash = Math.imul(hash ^ DIGIT_ONES[v]!, PRIME_SQUARED)
    }
    else if (v >= 100 && v < 1000) {
      hash = Math.imul(hash ^ DIGIT_HUNDREDS[v]!, PRIME_SQUARED)
      hash = Math.imul(hash ^ DIGIT_TENS[v]!, PRIME_SQUARED)
      hash = Math.imul(hash ^ DIGIT_ONES[v]!, PRIME_SQUARED)
    }
    else if (v >= 1000 && v < 100000) {
      const hi = (v / 1000) | 0, lo = v - hi * 1000
      if (hi < 10) hash = Math.imul(hash ^ (0x30 + hi), PRIME_SQUARED)
      else {
        hash = Math.imul(hash ^ DIGIT_TENS[hi]!, PRIME_SQUARED)
        hash = Math.imul(hash ^ DIGIT_ONES[hi]!, PRIME_SQUARED)
      }
      hash = Math.imul(hash ^ DIGIT_HUNDREDS[lo]!, PRIME_SQUARED)
      hash = Math.imul(hash ^ DIGIT_TENS[lo]!, PRIME_SQUARED)
      hash = Math.imul(hash ^ DIGIT_ONES[lo]!, PRIME_SQUARED)
    }
    else {
      h = hash
      intSlow(v)
      hash = h
    }
  }
  h = Math.imul(hash ^ 0x5D, PRIME_SQUARED)
}

const intRecKeysScratch: string[] = []

function visitIntRecord(rec: Record<string, number>): void {
  let k0: string | undefined, k1: string | undefined, k2: string | undefined, kCount = 0
  for (const k in rec) {
    if (rec[k] === undefined) continue
    if (kCount === 0) k0 = k
    else if (kCount === 1) k1 = k
    else if (kCount === 2) k2 = k
    kCount++
    if (kCount > 3) break
  }
  if (kCount === 0) { ascii(0x7B); ascii(0x7D); return }
  if (kCount === 1) { ascii(0x7B); quoted(k0!); ascii(0x3A); int(rec[k0!]!); ascii(0x7D); return }
  if (kCount === 2) {
    const a = k0! < k1! ? k0! : k1!, b = k0! < k1! ? k1! : k0!
    ascii(0x7B); quoted(a); ascii(0x3A); int(rec[a]!); ascii(0x2C); quoted(b); ascii(0x3A); int(rec[b]!); ascii(0x7D)
    return
  }
  if (kCount === 3) {
    let a = k0!, b = k1!, c = k2!
    if (a > b) { const t = a; a = b; b = t }
    if (b > c) { const t = b; b = c; c = t }
    if (a > b) { const t = a; a = b; b = t }
    ascii(0x7B); quoted(a); ascii(0x3A); int(rec[a]!); ascii(0x2C); quoted(b); ascii(0x3A); int(rec[b]!); ascii(0x2C); quoted(c); ascii(0x3A); int(rec[c]!); ascii(0x7D)
    return
  }
  const keys = intRecKeysScratch
  keys.length = 0
  for (const k in rec) {
    if (rec[k] === undefined) continue
    let pos = keys.length
    keys.push(k)
    while (pos > 0 && keys[pos - 1]! > k) {
      keys[pos] = keys[pos - 1]!
      pos--
    }
    keys[pos] = k
  }
  ascii(0x7B)
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!
    if (i > 0) ascii(0x2C)
    quoted(key); ascii(0x3A); int(rec[key]!)
  }
  ascii(0x7D)
}

function visitStringArray(arr: readonly string[]): void {
  const len = arr.length
  if (len === 0) {
    h = Math.imul(Math.imul(h ^ 0x5B, PRIME_SQUARED) ^ 0x5D, PRIME_SQUARED)
    return
  }
  ascii(0x5B)
  for (let i = 0; i < len; i++) {
    if (i > 0) ascii(0x2C)
    quoted(arr[i]!)
  }
  ascii(0x5D)
}

function visitNestedIntRecord(rec: Record<string, Record<string, number>>): void {
  let k0: string | undefined, kCount = 0
  for (const k in rec) {
    if (rec[k] === undefined) continue
    if (kCount === 0) k0 = k
    kCount++
    if (kCount > 1) break
  }
  if (kCount === 0) { ascii(0x7B); ascii(0x7D); return }
  if (kCount === 1) { ascii(0x7B); quoted(k0!); ascii(0x3A); visitIntRecord(rec[k0!]!); ascii(0x7D); return }
  const keys = Object.keys(rec)
  keys.sort()
  ascii(0x7B)
  let first = true
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!, val = rec[key]
    if (val === undefined) continue
    if (!first) ascii(0x2C)
    first = false
    quoted(key); ascii(0x3A); visitIntRecord(val)
  }
  ascii(0x7D)
}

function visitSettings(s: Player['settings']): void {
  ascii(0x7B)
  let first = true
  if (s.autoRetreatPercent !== undefined) { asciiText('"autoRetreatPercent":'); int(s.autoRetreatPercent); first = false }
  if (!first) ascii(0x2C)
  asciiText('"builderLimit":'); int(s.builderLimit)
  asciiText(',"carrierRatio":'); int(s.carrierRatio)
  asciiText(',"diggerLimit":'); int(s.diggerLimit)
  if (s.distribution !== undefined) { asciiText(',"distribution":'); visitNestedIntRecord(s.distribution) }
  if (s.garrisonPolicy !== undefined) { asciiText(',"garrisonPolicy":'); quoted(s.garrisonPolicy) }
  if (s.rank !== undefined) { asciiText(',"rank":'); int(s.rank) }
  if (s.recruit !== undefined) {
    const rec = s.recruit
    asciiText(',"recruit":{"automatic":'); asciiText(rec.automatic ? 'true' : 'false')
    asciiText(',"queue":'); visitIntRecord(rec.queue)
    if (rec.ratios !== undefined) { asciiText(',"ratios":'); visitIntRecord(rec.ratios) }
    if (rec.waitForRank3 !== undefined) { asciiText(',"waitForRank3":'); asciiText(rec.waitForRank3 ? 'true' : 'false') }
    ascii(0x7D)
  }
  asciiText(',"stored":'); visitStringArray(s.stored)
  asciiText(',"toolWeights":'); visitIntRecord(s.toolWeights)
  asciiText(',"transportPriority":'); visitStringArray(s.transportPriority)
  asciiText(',"urgentTools":'); visitStringArray(s.urgentTools)
  ascii(0x7D)
}

function visitPlayer(p: Player): void {
  asciiText('{"civilization":'); quoted(p.civilization)
  asciiText(',"controller":'); quoted(p.controller)
  asciiText(',"craftCursor":'); int(p.craftCursor)
  if (p.craftCursors !== undefined) { asciiText(',"craftCursors":'); visitIntRecord(p.craftCursors) }
  if (p.delivered !== undefined) { asciiText(',"delivered":'); visitNestedIntRecord(p.delivered) }
  if (p.hardcore !== undefined) { asciiText(',"hardcore":'); asciiText(p.hardcore ? 'true' : 'false') }
  asciiText(',"id":'); int(p.id)
  if (p.memory !== undefined) {
    const mem = p.memory
    asciiText(',"memory":{"buildings":[')
    for (let i = 0; i < mem.buildings.length; i++) {
      if (i > 0) ascii(0x2C)
      const b = mem.buildings[i]!
      asciiText('{"elevation":'); int(b.elevation)
      asciiText(',"id":'); int(b.id)
      asciiText(',"owner":'); int(b.owner)
      asciiText(',"phase":'); quoted(b.phase)
      asciiText(',"type":'); quoted(b.type)
      asciiText(',"workRemaining":'); int(b.workRemaining)
      asciiText(',"x":'); int(b.x)
      asciiText(',"y":'); int(b.y)
      ascii(0x7D)
    }
    asciiText('],"signs":[')
    for (let i = 0; i < mem.signs.length; i++) {
      if (i > 0) ascii(0x2C)
      const s = mem.signs[i]!
      asciiText('{"amount":'); int(s.amount)
      asciiText(',"elevation":'); int(s.elevation)
      asciiText(',"good":'); strOrNull(s.good)
      asciiText(',"tile":'); int(s.tile)
      ascii(0x7D)
    }
    asciiText('],"stacks":[')
    for (let i = 0; i < mem.stacks.length; i++) {
      if (i > 0) ascii(0x2C)
      const st = mem.stacks[i]!
      asciiText('{"amount":'); int(st.amount)
      asciiText(',"elevation":'); int(st.elevation)
      asciiText(',"good":'); quoted(st.good)
      asciiText(',"id":'); int(st.id)
      asciiText(',"owner":'); int(st.owner)
      asciiText(',"tile":'); int(st.tile)
      ascii(0x7D)
    }
    asciiText(']}')
  }
  asciiText(',"name":'); quoted(p.name)
  if (p.religion !== undefined) {
    const r = p.religion
    ascii(0x2C); asciiText('"religion":{')
    if (r.casts !== undefined) { asciiText('"casts":'); visitIntRecord(r.casts); asciiText(',"levels":') }
    else asciiText('"levels":')
    visitIntRecord(r.levels)
    asciiText(',"manna":'); int(r.manna)
    asciiText(',"produced":'); int(r.produced)
    asciiText(',"promotions":'); int(r.promotions)
    asciiText(',"templeLost":'); asciiText(r.templeLost ? 'true' : 'false')
    ascii(0x7D)
  }
  asciiText(',"settings":'); visitSettings(p.settings)
  asciiText(',"signs":[')
  for (let i = 0; i < p.signs.length; i++) {
    if (i > 0) ascii(0x2C)
    const s = p.signs[i]!
    asciiText('{"amount":'); int(s.amount)
    asciiText(',"good":'); strOrNull(s.good)
    asciiText(',"tile":'); int(s.tile)
    asciiText(',"until":'); int(s.until)
    ascii(0x7D)
  }
  asciiText(']}')
}

function visitStack(st: Stack): void {
  asciiText('{"amount":'); int(st.amount)
  asciiText(',"building":'); int(st.building)
  asciiText(',"capacity":'); int(st.capacity)
  asciiText(',"good":'); quoted(st.good)
  asciiText(',"id":'); int(st.id)
  asciiText(',"owner":'); int(st.owner)
  asciiText(',"reservedIn":'); int(st.reservedIn)
  asciiText(',"reservedOut":'); int(st.reservedOut)
  asciiText(',"role":'); quoted(st.role)
  asciiText(',"tile":'); int(st.tile)
  ascii(0x7D)
}

function visitOp(op: Op): void {
  if (op.op === 'go') {
    if (op.adjacent !== undefined) { asciiText(op.adjacent ? '{"adjacent":true,"op":"go","tile":' : '{"adjacent":false,"op":"go","tile":') }
    else asciiText('{"op":"go","tile":')
    int(op.tile)
    ascii(0x7D)
    return
  }
  if (op.op === 'work') {
    asciiText('{"op":"work","ticks":'); int(op.ticks); ascii(0x7D)
    return
  }
  if (op.op === 'do') {
    if (op.args !== undefined) { asciiText('{"args":'); visit(op.args); asciiText(',"effect":') }
    else asciiText('{"effect":')
    quoted(op.effect)
    asciiText(',"op":"do"}')
    return
  }
  if (op.op === 'enter') {
    asciiText('{"building":'); int(op.building); asciiText(',"op":"enter"}')
    return
  }
  asciiText('{"op":"leave"}')
}

function visitProgram(p: Program): void {
  asciiText('{"kind":'); quoted(p.kind)
  asciiText(',"pc":'); int(p.pc)
  asciiText(',"ref":'); int(p.ref)
  asciiText(',"steps":[')
  for (let i = 0; i < p.steps.length; i++) {
    if (i > 0) ascii(0x2C)
    visitOp(p.steps[i]!)
  }
  asciiText(']}')
}

function visitSoldier(s: Soldier): void {
  asciiText('{"attack":'); int(s.attack)
  asciiText(',"cooldown":'); int(s.cooldown)
  if (s.forced !== undefined) { asciiText(',"forced":'); asciiText(s.forced ? 'true' : 'false') }
  asciiText(',"garrison":'); int(s.garrison)
  asciiText(',"health":'); int(s.health)
  asciiText(',"order":'); int(s.order)
  if (s.patrol !== undefined) { asciiText(',"patrol":['); int(s.patrol[0]); ascii(0x2C); int(s.patrol[1]); ascii(0x5D) }
  asciiText(',"rank":'); int(s.rank)
  if (s.route !== undefined) { asciiText(',"route":'); intArray(s.route) }
  if (s.stance !== undefined) { asciiText(',"stance":'); quoted(s.stance) }
  if (s.treatment !== undefined) { asciiText(',"treatment":'); int(s.treatment) }
  ascii(0x7D)
}

function visitEye(e: NonNullable<State['eyes']>[number]): void {
  asciiText('{"player":'); int(e.player)
  asciiText(',"radius":'); int(e.radius)
  asciiText(',"tile":'); int(e.tile)
  asciiText(',"until":'); int(e.until)
  ascii(0x7D)
}

function visitProjectile(p: NonNullable<State['projectiles']>[number]): void {
  asciiText('{"arrives":'); int(p.arrives)
  asciiText(',"damage":'); int(p.damage)
  asciiText(',"fired":'); int(p.fired)
  asciiText(',"from":'); int(p.from)
  asciiText(',"id":'); int(p.id)
  if (p.kind !== undefined) { asciiText(',"kind":'); quoted(p.kind) }
  asciiText(',"owner":'); int(p.owner)
  asciiText(',"target":'); int(p.target)
  asciiText(',"to":'); int(p.to)
  ascii(0x7D)
}

function visitSiegeEngine(s: NonNullable<State['siege']>[number]): void {
  asciiText('{"ammo":'); int(s.ammo)
  asciiText(',"attack":'); int(s.attack)
  asciiText(',"cooldown":'); int(s.cooldown)
  asciiText(',"dir":'); int(s.dir)
  asciiText(',"health":'); int(s.health)
  asciiText(',"id":'); int(s.id)
  asciiText(',"kind":'); quoted(s.kind)
  asciiText(',"next":'); int(s.next)
  asciiText(',"order":'); int(s.order)
  if (s.outOfAmmoReported !== undefined) { asciiText(',"outOfAmmoReported":'); asciiText(s.outOfAmmoReported ? 'true' : 'false') }
  asciiText(',"owner":'); int(s.owner)
  asciiText(',"path":'); intArray(s.path)
  if (s.resupply !== undefined) { asciiText(',"resupply":'); asciiText(s.resupply ? 'true' : 'false') }
  asciiText(',"step":'); int(s.step)
  asciiText(',"stepTicks":'); int(s.stepTicks)
  asciiText(',"x":'); int(s.x)
  asciiText(',"y":'); int(s.y)
  ascii(0x7D)
}

function visitDonkey(d: NonNullable<State['donkeys']>[number]): void {
  asciiText('{"cargo":'); strOrNull(d.cargo)
  if (d.cargoOwner !== undefined) { asciiText(',"cargoOwner":'); int(d.cargoOwner) }
  if (d.counted !== undefined) { asciiText(',"counted":'); asciiText(d.counted ? 'true' : 'false') }
  asciiText(',"dir":'); int(d.dir)
  asciiText(',"health":'); int(d.health)
  asciiText(',"id":'); int(d.id)
  asciiText(',"leg":'); quoted(d.leg)
  asciiText(',"marketplace":'); int(d.marketplace)
  asciiText(',"next":'); int(d.next)
  asciiText(',"owner":'); int(d.owner)
  asciiText(',"path":'); intArray(d.path)
  asciiText(',"step":'); int(d.step)
  asciiText(',"stepTicks":'); int(d.stepTicks)
  if (d.waypointIndex !== undefined) { asciiText(',"waypointIndex":'); int(d.waypointIndex) }
  asciiText(',"x":'); int(d.x)
  asciiText(',"y":'); int(d.y)
  ascii(0x7D)
}

function visitShip(sh: NonNullable<State['ships']>[number]): void {
  asciiText('{"cargo":[')
  for (let i = 0; i < sh.cargo.length; i++) {
    if (i > 0) ascii(0x2C)
    const c = sh.cargo[i]!
    if (c.counted !== undefined) { asciiText('{"counted":'); asciiText(c.counted ? 'true' : 'false'); asciiText(',"good":') }
    else asciiText('{"good":')
    quoted(c.good)
    asciiText(',"owner":'); int(c.owner); ascii(0x7D)
  }
  asciiText('],"dir":'); int(sh.dir)
  asciiText(',"health":'); int(sh.health)
  asciiText(',"id":'); int(sh.id)
  asciiText(',"kind":'); quoted(sh.kind)
  asciiText(',"next":'); int(sh.next)
  asciiText(',"order":'); int(sh.order)
  asciiText(',"owner":'); int(sh.owner)
  asciiText(',"passengers":'); intArray(sh.passengers)
  asciiText(',"path":'); intArray(sh.path)
  if (sh.route !== undefined) {
    const r = sh.route
    asciiText(',"route":{"fromHarbor":'); int(r.fromHarbor)
    asciiText(',"leg":'); quoted(r.leg)
    asciiText(',"orders":[')
    for (let i = 0; i < r.orders.length; i++) {
      if (i > 0) ascii(0x2C)
      const o = r.orders[i]!
      asciiText('{"good":'); quoted(o.good); asciiText(',"remaining":'); int(o.remaining); ascii(0x7D)
    }
    ascii(0x5D)
    if (r.recipient !== undefined) { asciiText(',"recipient":'); int(r.recipient) }
    asciiText(',"toHarbor":'); int(r.toHarbor)
    if (r.toTile !== undefined) { asciiText(',"toTile":'); int(r.toTile) }
    ascii(0x7D)
  }
  asciiText(',"step":'); int(sh.step)
  asciiText(',"stepTicks":'); int(sh.stepTicks)
  asciiText(',"x":'); int(sh.x)
  asciiText(',"y":'); int(sh.y)
  ascii(0x7D)
}

function visitTradeRoute(r: NonNullable<Building['tradeRoute']>): void {
  asciiText('{"orders":[')
  for (let i = 0; i < r.orders.length; i++) {
    if (i > 0) ascii(0x2C)
    const o = r.orders[i]!
    asciiText('{"good":'); quoted(o.good); asciiText(',"remaining":'); int(o.remaining); ascii(0x7D)
  }
  ascii(0x5D)
  if (r.paused !== undefined) { asciiText(',"paused":'); asciiText(r.paused ? 'true' : 'false') }
  if (r.recipient !== undefined) { asciiText(',"recipient":'); int(r.recipient) }
  asciiText(',"target":'); int(r.target)
  if (r.targetBuilding !== undefined) { asciiText(',"targetBuilding":'); int(r.targetBuilding) }
  if (r.waypoints !== undefined) { asciiText(',"waypoints":'); intArray(r.waypoints) }
  ascii(0x7D)
}

function visitCombatRules(c: NonNullable<State['combatRules']>): void {
  ascii(0x7B)
  let comma = false
  if (c.elevationBonus !== undefined) { asciiText('"elevationBonus":'); asciiText(c.elevationBonus ? 'true' : 'false'); comma = true }
  if (c.factionSiegeEffects !== undefined) { if (comma) ascii(0x2C); asciiText('"factionSiegeEffects":'); asciiText(c.factionSiegeEffects ? 'true' : 'false'); comma = true }
  if (c.gatehouseDoors !== undefined) { if (comma) ascii(0x2C); asciiText('"gatehouseDoors":'); asciiText(c.gatehouseDoors ? 'true' : 'false'); comma = true }
  if (c.gemWealth !== undefined) { if (comma) ascii(0x2C); asciiText('"gemWealth":'); asciiText(c.gemWealth ? 'true' : 'false'); comma = true }
  if (c.pikemanArmor !== undefined) { if (comma) ascii(0x2C); asciiText('"pikemanArmor":'); asciiText(c.pikemanArmor ? 'true' : 'false') }
  ascii(0x7D)
}

function visitSettler(s: Settler): void {
  if (s.aboard !== undefined) { asciiText('{"aboard":'); int(s.aboard); asciiText(',"action":') }
  else asciiText('{"action":')
  quoted(s.action)
  asciiText(',"cargo":'); strOrNull(s.cargo)
  if (s.cast !== undefined) {
    asciiText(',"cast":{"spell":'); quoted(s.cast.spell)
    asciiText(',"tile":'); int(s.cast.tile); ascii(0x7D)
  }
  asciiText(',"diagnostic":'); strOrNull(s.diagnostic)
  asciiText(',"dir":'); int(s.dir)
  if (s.effects !== undefined) {
    asciiText(',"effects":[')
    for (let i = 0; i < s.effects.length; i++) {
      if (i > 0) ascii(0x2C)
      const ef = s.effects[i]!
      asciiText('{"caster":'); int(ef.caster)
      asciiText(',"kind":'); quoted(ef.kind)
      asciiText(',"until":'); int(ef.until); ascii(0x7D)
    }
    ascii(0x5D)
  }
  asciiText(s.holding ? ',"holding":true,"id":' : ',"holding":false,"id":'); int(s.id)
  asciiText(',"inside":'); int(s.inside)
  asciiText(',"next":'); int(s.next)
  asciiText(',"owner":'); int(s.owner)
  asciiText(',"path":'); intArray(s.path)
  if (s.plot !== undefined) { asciiText(',"plot":{"building":'); quoted(s.plot.building); asciiText(',"x":'); int(s.plot.x); asciiText(',"y":'); int(s.plot.y); ascii(0x7D) }
  asciiText(',"profession":'); quoted(s.profession)
  if (s.program === null) asciiText(',"program":null,"retries":')
  else { asciiText(',"program":'); visitProgram(s.program); asciiText(',"retries":') }
  int(s.retries)
  if (s.soldier !== undefined) { asciiText(',"soldier":'); visitSoldier(s.soldier) }
  asciiText(',"step":'); int(s.step)
  asciiText(',"stepTicks":'); int(s.stepTicks)
  if (s.thief !== undefined) {
    const th = s.thief
    asciiText(',"thief":{"health":'); int(th.health)
    asciiText(',"home":'); int(th.home)
    asciiText(th.steal ? ',"steal":true,"target":' : ',"steal":false,"target":'); int(th.target)
    asciiText(',"uncovered":'); intArray(th.uncovered); ascii(0x7D)
  }
  asciiText(',"tool":'); strOrNull(s.tool)
  asciiText(',"waited":'); int(s.waited)
  asciiText(',"workplace":'); int(s.workplace)
  asciiText(',"x":'); int(s.x)
  asciiText(',"y":'); int(s.y)
  ascii(0x7D)
}

function visitBuilding(b: Building): void {
  asciiText('{"cycle":'); int(b.cycle)
  asciiText(',"cycleGoods":'); visitIntRecord(b.cycleGoods)
  if (b.doorHealth !== undefined) { asciiText(',"doorHealth":'); int(b.doorHealth) }
  if (b.doorHitTick !== undefined) { asciiText(',"doorHitTick":'); int(b.doorHitTick) }
  if (b.health !== undefined) { asciiText(',"health":'); int(b.health) }
  asciiText(',"id":'); int(b.id)
  asciiText(',"levelRemaining":'); int(b.levelRemaining)
  asciiText(',"meals":'); int(b.meals)
  asciiText(',"nextResident":'); int(b.nextResident)
  asciiText(',"order":'); int(b.order)
  asciiText(',"owner":'); int(b.owner)
  asciiText(',"phase":'); quoted(b.phase)
  if (b.rally !== undefined) { asciiText(',"rally":{"x":'); int(b.rally.x); asciiText(',"y":'); int(b.rally.y); ascii(0x7D) }
  asciiText(',"residents":'); int(b.residents)
  if (b.shipQueue !== undefined) {
    asciiText(',"shipQueue":[')
    for (let i = 0; i < b.shipQueue.length; i++) { if (i > 0) ascii(0x2C); quoted(b.shipQueue[i]!) }
    ascii(0x5D)
  }
  asciiText(',"shortage":'); strOrNull(b.shortage)
  if (b.siegeQueue !== undefined) { asciiText(',"siegeQueue":'); int(b.siegeQueue) }
  if (b.specializedGood !== undefined) { asciiText(',"specializedGood":'); strOrNull(b.specializedGood) }
  asciiText(',"suspended":'); asciiText(b.suspended ? 'true' : 'false')
  asciiText(',"target":'); int(b.target)
  if (b.tradeRoute !== undefined) { asciiText(',"tradeRoute":'); visitTradeRoute(b.tradeRoute) }
  asciiText(',"type":'); quoted(b.type)
  asciiText(',"used":'); visitIntRecord(b.used)
  asciiText(',"workArea":{"x":'); int(b.workArea.x); asciiText(',"y":'); int(b.workArea.y); ascii(0x7D)
  asciiText(',"workRemaining":'); int(b.workRemaining)
  asciiText(',"worker":'); int(b.worker)
  asciiText(',"workers":'); intArray(b.workers)
  asciiText(',"x":'); int(b.x)
  asciiText(',"y":'); int(b.y)
  ascii(0x7D)
}

function visitJob(j: Job): void {
  if (j.kind === 'deliver') {
    asciiText('{"carrier":'); int(j.carrier)
    asciiText(',"good":'); quoted(j.good)
    asciiText(',"id":'); int(j.id)
    asciiText(',"kind":"deliver","owner":'); int(j.owner)
    asciiText(',"picked":'); asciiText(j.picked ? 'true' : 'false')
    asciiText(',"source":'); int(j.source)
    asciiText(',"target":'); int(j.target)
    ascii(0x7D)
    return
  }
  asciiText('{"building":'); int(j.building)
  asciiText(',"id":'); int(j.id)
  asciiText(',"kind":"equip","owner":'); int(j.owner)
  asciiText(',"picked":'); asciiText(j.picked ? 'true' : 'false')
  asciiText(',"profession":'); quoted(j.profession)
  asciiText(',"settler":'); int(j.settler)
  asciiText(',"source":'); int(j.source)
  asciiText(',"tool":'); strOrNull(j.tool)
  ascii(0x7D)
}

function visitLedgerEntry(l: Ledger): void {
  asciiText('{"births":'); int(l.births)
  if (l.buildingsLost !== undefined) { asciiText(',"buildingsLost":'); int(l.buildingsLost) }
  if (l.captures !== undefined) { asciiText(',"captures":'); int(l.captures) }
  asciiText(',"consumed":'); visitIntRecord(l.consumed)
  asciiText(',"created":'); visitIntRecord(l.created)
  asciiText(',"deaths":'); int(l.deaths)
  asciiText(',"destroyed":'); visitIntRecord(l.destroyed)
  asciiText(',"equipped":'); visitIntRecord(l.equipped)
  if (l.gained !== undefined) { asciiText(',"gained":'); visitIntRecord(l.gained) }
  if (l.joined !== undefined) { asciiText(',"joined":'); int(l.joined) }
  if (l.left !== undefined) { asciiText(',"left":'); int(l.left) }
  if (l.lost !== undefined) { asciiText(',"lost":'); visitIntRecord(l.lost) }
  asciiText(',"produced":'); visitIntRecord(l.produced)
  asciiText(',"recovered":'); visitIntRecord(l.recovered)
  asciiText(',"transitions":'); int(l.transitions)
  ascii(0x7D)
}

const ledgerKeysScratch: string[] = []

function visitLedger(ledger: Record<number, Ledger>): void {
  ledgerKeysScratch.length = 0
  const rec = ledger as Record<string, Ledger | undefined>
  for (const k in rec) {
    if (rec[k] !== undefined) ledgerKeysScratch.push(k)
  }
  if (ledgerKeysScratch.length > 1) ledgerKeysScratch.sort()
  ascii(0x7B)
  for (let i = 0; i < ledgerKeysScratch.length; i++) {
    if (i > 0) ascii(0x2C)
    const key = ledgerKeysScratch[i]!
    quoted(key); ascii(0x3A); visitLedgerEntry(rec[key]!)
  }
  ascii(0x7D)
}

function combine(state: State, hashes: Uint32Array): string {
  h = OFFSET
  word(state.map.width); word(state.map.height); word(hashes.length)
  for (let i = 0; i < hashes.length; i++) word(hashes[i]!)

  // Stream entities(state) in exact alphabetical key order without intermediate array copies.
  ascii(0x7B)
  asciiText('"buildings":['); let first = true
  for (const b of state.buildings.values()) { if (!first) ascii(0x2C); first = false; visitBuilding(b) }
  asciiText('],"claims":['); first = true
  for (const [k, v] of state.claims) {
    if (!first) ascii(0x2C)
    first = false
    ascii(0x5B); int(k); ascii(0x2C); int(v); ascii(0x5D)
  }
  ascii(0x5D)
  if (state.combatRules) { asciiText(',"combatRules":'); visitCombatRules(state.combatRules) }
  asciiText(',"cooldowns":['); first = true
  for (const [k, v] of state.cooldowns) {
    if (!first) ascii(0x2C)
    first = false
    ascii(0x5B); quoted(k); ascii(0x2C); int(v); ascii(0x5D)
  }
  ascii(0x5D)
  if (state.depletion !== undefined) { asciiText(',"depletion":'); quoted(state.depletion) }
  if (state.diplomacy) { asciiText(',"diplomacy":'); visit(state.diplomacy) }
  if (state.diplomacyOffers) { asciiText(',"diplomacyOffers":'); visit(state.diplomacyOffers) }
  if (state.donkeys) {
    asciiText(',"donkeys":[')
    for (let i = 0; i < state.donkeys.length; i++) { if (i > 0) ascii(0x2C); visitDonkey(state.donkeys[i]!) }
    ascii(0x5D)
  }
  asciiText(',"events":['); for (let i = 0; i < state.events.length; i++) {
    if (i > 0) ascii(0x2C)
    const ev = state.events[i]!
    let cached = eventByteCache.get(ev)
    if (cached === undefined) {
      if (isSimpleAscii(ev.text) && isSimpleAscii(ev.type)) {
        let s = ev.entity !== undefined
          ? `{"entity":${ev.entity},"player":${ev.player},"text":"${ev.text}","tick":${ev.tick}`
          : `{"player":${ev.player},"text":"${ev.text}","tick":${ev.tick}`
        if (ev.tile !== undefined) s += `,"tile":${ev.tile}`
        s += `,"type":"${ev.type}"}`
        cached = encodeAsciiString(s)
      }
      else {
        cached = null
      }
      eventByteCache.set(ev, cached)
    }
    if (cached) {
      hashAsciiBytes(cached)
    }
    else {
      ascii(0x7B)
      if (ev.entity !== undefined) { asciiText('"entity":'); int(ev.entity); asciiText(',"player":') }
      else asciiText('"player":')
      int(ev.player)
      asciiText(',"text":'); quoted(ev.text)
      asciiText(',"tick":'); int(ev.tick)
      if (ev.tile !== undefined) { asciiText(',"tile":'); int(ev.tile) }
      asciiText(',"type":'); quoted(ev.type)
      ascii(0x7D)
    }
  }
  ascii(0x5D)
  if (state.eyes) {
    asciiText(',"eyes":[')
    for (let i = 0; i < state.eyes.length; i++) { if (i > 0) ascii(0x2C); visitEye(state.eyes[i]!) }
    ascii(0x5D)
  }
  asciiText(',"growth":['); for (let i = 0; i < state.growth.length; i++) {
    if (i > 0) ascii(0x2C)
    const pair = state.growth[i]!
    ascii(0x5B); int(pair[0]); ascii(0x2C); int(pair[1]); ascii(0x5D)
  }
  ascii(0x5D)
  asciiText(',"jobs":['); first = true
  for (const j of state.jobs.values()) { if (!first) ascii(0x2C); first = false; visitJob(j) }
  asciiText('],"ledger":'); visitLedger(state.ledger)
  if (state.mission === null) asciiText(',"mission":null,"navigation":')
  else { asciiText(',"mission":'); visitMission(state.mission); asciiText(',"navigation":') }
  int(state.navigation)
  asciiText(',"nextId":'); int(state.nextId)
  if (state.peacetimeUntil !== undefined) { asciiText(',"peacetimeUntil":'); int(state.peacetimeUntil) }
  if (state.pending.length === 0) asciiText(',"pending":[],"players":[')
  else { asciiText(',"pending":'); visit(state.pending); asciiText(',"players":[') }
  for (let i = 0; i < state.players.length; i++) { if (i > 0) ascii(0x2C); visitPlayer(state.players[i]!) }
  ascii(0x5D)
  if (state.projectiles) {
    asciiText(',"projectiles":[')
    for (let i = 0; i < state.projectiles.length; i++) { if (i > 0) ascii(0x2C); visitProjectile(state.projectiles[i]!) }
    ascii(0x5D)
  }
  asciiText(',"random":'); intArray(state.random)
  asciiText(',"results":['); for (let i = 0; i < state.results.length; i++) {
    if (i > 0) ascii(0x2C)
    const r = state.results[i]!
    let cached = resultByteCache.get(r)
    if (cached === undefined) {
      if ((r.reason === undefined || isSimpleAscii(r.reason)) && isSimpleAscii(r.type)) {
        let s = `{"ok":${r.ok ? 'true' : 'false'},"player":${r.player}`
        if (r.reason !== undefined) s += `,"reason":"${r.reason}"`
        s += `,"seq":${r.seq},"tick":${r.tick},"type":"${r.type}"}`
        cached = encodeAsciiString(s)
      }
      else {
        cached = null
      }
      resultByteCache.set(r, cached)
    }
    if (cached) {
      hashAsciiBytes(cached)
    }
    else {
      asciiText('{"ok":'); asciiText(r.ok ? 'true' : 'false')
      asciiText(',"player":'); int(r.player)
      if (r.reason !== undefined) { asciiText(',"reason":'); quoted(r.reason) }
      asciiText(',"seq":'); int(r.seq)
      asciiText(',"tick":'); int(r.tick)
      asciiText(',"type":'); quoted(r.type)
      ascii(0x7D)
    }
  }
  ascii(0x5D)
  asciiText(',"schema":'); int(state.schema)
  asciiText(',"settlers":['); first = true
  for (const s of state.settlers.values()) { if (!first) ascii(0x2C); first = false; visitSettler(s) }
  ascii(0x5D)
  if (state.ships) {
    asciiText(',"ships":[')
    for (let i = 0; i < state.ships.length; i++) { if (i > 0) ascii(0x2C); visitShip(state.ships[i]!) }
    ascii(0x5D)
  }
  if (state.siege) {
    asciiText(',"siege":[')
    for (let i = 0; i < state.siege.length; i++) { if (i > 0) ascii(0x2C); visitSiegeEngine(state.siege[i]!) }
    ascii(0x5D)
  }
  if (state.spellCostIncrease !== undefined) { asciiText(',"spellCostIncrease":'); int(state.spellCostIncrease) }
  asciiText(',"stacks":['); first = true
  for (const st of state.stacks.values()) { if (!first) ascii(0x2C); first = false; visitStack(st) }
  asciiText('],"tick":'); int(state.tick)
  if (state.trails) { asciiText(',"trails":'); intArray(state.trails) }
  ascii(0x7D)
  return (h >>> 0).toString(16).padStart(8, '0')
}

/** Everything in State besides the map and fog layers, in the form saves write it. */
export function entities(state: State) {
  return {
    schema: state.schema, tick: state.tick, random: [...state.random], nextId: state.nextId, navigation: state.navigation,
    players: state.players.map(playerEntities),
    settlers: [...state.settlers.values()], buildings: [...state.buildings.values()], stacks: [...state.stacks.values()], jobs: [...state.jobs.values()],
    claims: [...state.claims], growth: state.growth, cooldowns: [...state.cooldowns], ledger: Object.fromEntries(Object.entries(state.ledger)),
    events: state.events, results: state.results, pending: state.pending, mission: state.mission,
    ...(state.projectiles ? { projectiles: state.projectiles } : {}),
    ...(state.eyes ? { eyes: state.eyes } : {}),
    ...(state.siege ? { siege: state.siege } : {}),
    ...(state.ships ? { ships: state.ships } : {}),
    ...(state.donkeys ? { donkeys: state.donkeys } : {}),
    ...(state.diplomacy ? { diplomacy: state.diplomacy } : {}),
    ...(state.diplomacyOffers ? { diplomacyOffers: state.diplomacyOffers } : {}),
    ...(state.combatRules ? { combatRules: state.combatRules } : {}),
    ...(state.depletion !== undefined ? { depletion: state.depletion } : {}),
    ...(state.peacetimeUntil !== undefined ? { peacetimeUntil: state.peacetimeUntil } : {}),
    ...(state.spellCostIncrease !== undefined ? { spellCostIncrease: state.spellCostIncrease } : {}),
    ...(state.trails ? { trails: state.trails } : {}),
  }
}

/** The checksum recomputed from scratch, along with the clean chunk digest. */
export function fullChecksumWithDigest(state: State): { checksum: string, digest: ChunkDigest } {
  const digest = createDigest(state.map.width, state.map.height)
  for (let c = 0; c < digest.hashes.length; c++) {
    digest.hashes[c] = chunkHash(state, state.players, c, digest.columns)
    digest.dirty[c] = 0
  }
  return { checksum: combine(state, digest.hashes), digest }
}

/** The checksum recomputed from scratch. */
export function fullChecksum(state: State): string {
  return fullChecksumWithDigest(state).checksum
}

/** The same checksum, rehashing only chunks marked since the last call. */
export function incrementalChecksum(state: State, digest: ChunkDigest): string {
  for (let c = 0; c < digest.dirty.length; c++) {
    if (!digest.dirty[c]) continue
    digest.hashes[c] = chunkHash(state, state.players, c, digest.columns)
    digest.dirty[c] = 0
  }
  return combine(state, digest.hashes)
}
