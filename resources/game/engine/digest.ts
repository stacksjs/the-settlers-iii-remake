import type { Player, State } from './state'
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

const PRIME = 0x01000193, OFFSET = 0x811C9DC5
const PRIME_SQUARED = Math.imul(PRIME, PRIME) >>> 0

function chunkHash(state: State, players: Player[], chunk: number, columns: number): number {
  const map = state.map, width = map.width, height = map.height
  const cx = (chunk % columns) * CHUNK, cy = Math.floor(chunk / columns) * CHUNK
  const xEnd = cx + CHUNK < width ? cx + CHUNK : width
  const yEnd = cy + CHUNK < height ? cy + CHUNK : height
  const { terrain, elevation, resource, resourceAmount, object, objectAmount, objectSince, owner } = map
  const pCount = players.length
  let h = OFFSET
  for (let y = cy; y < yEnd; y++) {
    const row = y * width
    for (let x = cx; x < xEnd; x++) {
      const t = row + x
      h = Math.imul(h ^ (terrain[t]! & 255), PRIME) >>> 0
      h = Math.imul(h ^ (elevation[t]! & 255), PRIME) >>> 0
      h = Math.imul(h ^ (resource[t]! & 255), PRIME) >>> 0
      const ra = resourceAmount[t]!
      h = Math.imul(h ^ (ra & 255), PRIME) >>> 0
      if (ra > 255) {
        h = Math.imul(h ^ ((ra >> 8) & 255), PRIME) >>> 0
        h = Math.imul(h ^ ((ra >> 16) & 255), PRIME) >>> 0
        h = Math.imul(h ^ ((ra >> 24) & 255), PRIME) >>> 0
      }
      h = Math.imul(h ^ (object[t]! & 255), PRIME) >>> 0
      const oa = objectAmount[t]!
      h = Math.imul(h ^ (oa & 255), PRIME) >>> 0
      if (oa > 255) {
        h = Math.imul(h ^ ((oa >> 8) & 255), PRIME) >>> 0
        h = Math.imul(h ^ ((oa >> 16) & 255), PRIME) >>> 0
        h = Math.imul(h ^ ((oa >> 24) & 255), PRIME) >>> 0
      }
      const os = objectSince[t]!
      h = Math.imul(h ^ (os & 255), PRIME) >>> 0
      if (os > 255) {
        h = Math.imul(h ^ ((os >> 8) & 255), PRIME) >>> 0
        h = Math.imul(h ^ ((os >> 16) & 255), PRIME) >>> 0
        h = Math.imul(h ^ ((os >> 24) & 255), PRIME) >>> 0
      }
      h = Math.imul(h ^ (owner[t]! & 255), PRIME) >>> 0
      for (let pi = 0; pi < pCount; pi++) {
        const p = players[pi]!
        h = Math.imul(h ^ ((p.explored[t]! | (p.visible[t]! << 1)) & 255), PRIME) >>> 0
        const mem = p.memory
        if (mem) {
          h = Math.imul(h ^ (mem.terrain[t]! & 255), PRIME) >>> 0
          h = Math.imul(h ^ (mem.elevation[t]! & 255), PRIME) >>> 0
          h = Math.imul(h ^ (mem.object[t]! & 255), PRIME) >>> 0
          const amount = mem.amount[t]!, age = mem.age[t]!
          h = Math.imul(h ^ (amount & 255), PRIME) >>> 0
          h = Math.imul(h ^ ((amount >>> 8) & 255), PRIME) >>> 0
          h = Math.imul(h ^ (age & 255), PRIME) >>> 0
          h = Math.imul(h ^ ((age >>> 8) & 255), PRIME) >>> 0
          h = Math.imul(h ^ ((age >>> 16) & 255), PRIME) >>> 0
          h = Math.imul(h ^ ((age >>> 24) & 255), PRIME) >>> 0
        }
      }
    }
  }
  return h
}

// Stream FNV-1a over UTF-16 code units of canonical(value) without building a
// large intermediate JSON string. Matches canonical() + UTF-16 FNV-1a bit-for-bit.
function combine(state: State, hashes: Uint32Array): string {
  let h = OFFSET
  const word = (n: number): void => {
    h = Math.imul(h ^ (n & 255), PRIME) >>> 0
    h = Math.imul(h ^ ((n >>> 8) & 255), PRIME) >>> 0
    h = Math.imul(h ^ ((n >>> 16) & 255), PRIME) >>> 0
    h = Math.imul(h ^ ((n >>> 24) & 255), PRIME) >>> 0
  }
  // ASCII code unit (high UTF-16 byte is 0, so two PRIME multiplications combine).
  const ascii = (code: number): void => { h = Math.imul(h ^ code, PRIME_SQUARED) >>> 0 }
  const text = (s: string): void => {
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i)
      if (c <= 255) h = Math.imul(h ^ c, PRIME_SQUARED) >>> 0
      else {
        h = Math.imul(h ^ (c & 255), PRIME) >>> 0
        h = Math.imul(h ^ (c >>> 8), PRIME) >>> 0
      }
    }
  }
  const quoted = (s: string): void => {
    let plain = true
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i)
      if (c < 0x20 || c === 0x22 || c === 0x5C || c >= 0xD800) { plain = false; break }
    }
    if (plain) {
      ascii(0x22)
      text(s)
      ascii(0x22)
    }
    else text(JSON.stringify(s))
  }
  const visit = (value: unknown): void => {
    if (value === null) { text('null'); return }
    const kind = typeof value
    if (kind === 'number') {
      if (!Number.isFinite(value as number)) throw new TypeError('Canonical values must be finite')
      text(String(value))
      return
    }
    if (kind === 'string') { quoted(value as string); return }
    if (kind === 'boolean') { text(value ? 'true' : 'false'); return }
    if (kind !== 'object') { text('null'); return }
    if (ArrayBuffer.isView(value)) {
      const view = value as unknown as ArrayLike<number>
      ascii(0x5B)
      for (let i = 0; i < view.length; i++) {
        if (i > 0) ascii(0x2C)
        text(String(view[i]!))
      }
      ascii(0x5D)
      return
    }
    if (Array.isArray(value)) {
      ascii(0x5B)
      for (let i = 0; i < value.length; i++) {
        if (i > 0) ascii(0x2C)
        visit(value[i])
      }
      ascii(0x5D)
      return
    }
    const obj = value as Record<string, unknown>
    const keys = Object.keys(obj)
    if (keys.length > 1) keys.sort()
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

  word(state.map.width); word(state.map.height); word(hashes.length)
  for (let i = 0; i < hashes.length; i++) word(hashes[i]!)
  visit(entities(state))
  return h.toString(16).padStart(8, '0')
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
