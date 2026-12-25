import type { Building, Job, Op, Player, Program, Settler, Soldier, Stack, State } from './state'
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
const DIGIT_BUF = new Uint8Array(24)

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
// Module-level functions avoid per-call closure allocations and keep the hash
// accumulator out of a heap-captured lexical environment.
let h = OFFSET

function word(n: number): void {
  h = Math.imul(h ^ (n & 255), PRIME) >>> 0
  h = Math.imul(h ^ ((n >>> 8) & 255), PRIME) >>> 0
  h = Math.imul(h ^ ((n >>> 16) & 255), PRIME) >>> 0
  h = Math.imul(h ^ ((n >>> 24) & 255), PRIME) >>> 0
}

// ASCII code unit (high UTF-16 byte is 0, so two PRIME multiplications combine).
function ascii(code: number): void {
  h = Math.imul(h ^ code, PRIME_SQUARED) >>> 0
}

function text(s: string): void {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c <= 255) h = Math.imul(h ^ c, PRIME_SQUARED) >>> 0
    else {
      h = Math.imul(h ^ (c & 255), PRIME) >>> 0
      h = Math.imul(h ^ (c >>> 8), PRIME) >>> 0
    }
  }
}

function quoted(s: string): void {
  const saved = h
  h = Math.imul(h ^ 0x22, PRIME_SQUARED) >>> 0
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 0x20 || c === 0x22 || c === 0x5C || c >= 0xD800) {
      h = saved
      text(JSON.stringify(s))
      return
    }
    if (c <= 255) h = Math.imul(h ^ c, PRIME_SQUARED) >>> 0
    else {
      h = Math.imul(h ^ (c & 255), PRIME) >>> 0
      h = Math.imul(h ^ (c >>> 8), PRIME) >>> 0
    }
  }
  h = Math.imul(h ^ 0x22, PRIME_SQUARED) >>> 0
}

function int(n: number): void {
  if (n === 0) { h = Math.imul(h ^ 0x30, PRIME_SQUARED) >>> 0; return }
  let v = n
  if (v < 0) { h = Math.imul(h ^ 0x2D, PRIME_SQUARED) >>> 0; v = -v }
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
  for (let i = len - 1; i >= 0; i--) h = Math.imul(h ^ DIGIT_BUF[i]!, PRIME_SQUARED) >>> 0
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

function strOrNull(s: string | null): void {
  if (s === null) text('null')
  else quoted(s)
}

function intArray(arr: readonly number[]): void {
  ascii(0x5B)
  for (let i = 0; i < arr.length; i++) {
    if (i > 0) ascii(0x2C)
    int(arr[i]!)
  }
  ascii(0x5D)
}

function visitStack(st: Stack): void {
  text('{"amount":'); int(st.amount)
  text(',"building":'); int(st.building)
  text(',"capacity":'); int(st.capacity)
  text(',"good":'); quoted(st.good)
  text(',"id":'); int(st.id)
  text(',"owner":'); int(st.owner)
  text(',"reservedIn":'); int(st.reservedIn)
  text(',"reservedOut":'); int(st.reservedOut)
  text(',"role":'); quoted(st.role)
  text(',"tile":'); int(st.tile)
  ascii(0x7D)
}

function visitOp(op: Op): void {
  if (op.op === 'go') {
    ascii(0x7B)
    if (op.adjacent !== undefined) { text('"adjacent":'); text(op.adjacent ? 'true' : 'false'); text(',"op":"go","tile":') }
    else text('"op":"go","tile":')
    int(op.tile)
    ascii(0x7D)
    return
  }
  if (op.op === 'work') {
    text('{"op":"work","ticks":'); int(op.ticks); ascii(0x7D)
    return
  }
  if (op.op === 'do') {
    ascii(0x7B)
    if (op.args !== undefined) { text('"args":'); visit(op.args); text(',"effect":') }
    else text('"effect":')
    quoted(op.effect)
    text(',"op":"do"}')
    return
  }
  if (op.op === 'enter') {
    text('{"building":'); int(op.building); text(',"op":"enter"}')
    return
  }
  text('{"op":"leave"}')
}

function visitProgram(p: Program): void {
  text('{"kind":'); quoted(p.kind)
  text(',"pc":'); int(p.pc)
  text(',"ref":'); int(p.ref)
  text(',"steps":[')
  for (let i = 0; i < p.steps.length; i++) {
    if (i > 0) ascii(0x2C)
    visitOp(p.steps[i]!)
  }
  text(']}')
}

function visitSoldier(s: Soldier): void {
  text('{"attack":'); int(s.attack)
  text(',"cooldown":'); int(s.cooldown)
  if (s.forced !== undefined) { text(',"forced":'); text(s.forced ? 'true' : 'false') }
  text(',"garrison":'); int(s.garrison)
  text(',"health":'); int(s.health)
  text(',"order":'); int(s.order)
  if (s.patrol !== undefined) { text(',"patrol":['); int(s.patrol[0]); ascii(0x2C); int(s.patrol[1]); ascii(0x5D) }
  text(',"rank":'); int(s.rank)
  if (s.route !== undefined) { text(',"route":'); intArray(s.route) }
  if (s.treatment !== undefined) { text(',"treatment":'); int(s.treatment) }
  ascii(0x7D)
}

function visitSettler(s: Settler): void {
  ascii(0x7B)
  if (s.aboard !== undefined) { text('"aboard":'); int(s.aboard); text(',"action":') }
  else text('"action":')
  quoted(s.action)
  text(',"cargo":'); strOrNull(s.cargo)
  if (s.cast !== undefined) { text(',"cast":'); visit(s.cast) }
  text(',"diagnostic":'); strOrNull(s.diagnostic)
  text(',"dir":'); int(s.dir)
  if (s.effects !== undefined) { text(',"effects":'); visit(s.effects) }
  text(',"holding":'); text(s.holding ? 'true' : 'false')
  text(',"id":'); int(s.id)
  text(',"inside":'); int(s.inside)
  text(',"next":'); int(s.next)
  text(',"owner":'); int(s.owner)
  text(',"path":'); intArray(s.path)
  if (s.plot !== undefined) { text(',"plot":'); visit(s.plot) }
  text(',"profession":'); quoted(s.profession)
  text(',"program":'); if (s.program === null) text('null'); else visitProgram(s.program)
  text(',"retries":'); int(s.retries)
  if (s.soldier !== undefined) { text(',"soldier":'); visitSoldier(s.soldier) }
  text(',"step":'); int(s.step)
  text(',"stepTicks":'); int(s.stepTicks)
  if (s.thief !== undefined) { text(',"thief":'); visit(s.thief) }
  text(',"tool":'); strOrNull(s.tool)
  text(',"waited":'); int(s.waited)
  text(',"workplace":'); int(s.workplace)
  text(',"x":'); int(s.x)
  text(',"y":'); int(s.y)
  ascii(0x7D)
}

function visitBuilding(b: Building): void {
  text('{"cycle":'); int(b.cycle)
  text(',"cycleGoods":'); visit(b.cycleGoods)
  if (b.health !== undefined) { text(',"health":'); int(b.health) }
  text(',"id":'); int(b.id)
  text(',"levelRemaining":'); int(b.levelRemaining)
  text(',"meals":'); int(b.meals)
  text(',"nextResident":'); int(b.nextResident)
  text(',"order":'); int(b.order)
  text(',"owner":'); int(b.owner)
  text(',"phase":'); quoted(b.phase)
  text(',"residents":'); int(b.residents)
  if (b.shipQueue !== undefined) { text(',"shipQueue":'); visit(b.shipQueue) }
  text(',"shortage":'); strOrNull(b.shortage)
  if (b.siegeQueue !== undefined) { text(',"siegeQueue":'); int(b.siegeQueue) }
  text(',"suspended":'); text(b.suspended ? 'true' : 'false')
  text(',"target":'); int(b.target)
  if (b.tradeRoute !== undefined) { text(',"tradeRoute":'); visit(b.tradeRoute) }
  text(',"type":'); quoted(b.type)
  text(',"used":'); visit(b.used)
  text(',"workArea":{"x":'); int(b.workArea.x); text(',"y":'); int(b.workArea.y); ascii(0x7D)
  text(',"workRemaining":'); int(b.workRemaining)
  text(',"worker":'); int(b.worker)
  text(',"workers":'); intArray(b.workers)
  text(',"x":'); int(b.x)
  text(',"y":'); int(b.y)
  ascii(0x7D)
}

function visitJob(j: Job): void {
  if (j.kind === 'deliver') {
    text('{"carrier":'); int(j.carrier)
    text(',"good":'); quoted(j.good)
    text(',"id":'); int(j.id)
    text(',"kind":"deliver","owner":'); int(j.owner)
    text(',"picked":'); text(j.picked ? 'true' : 'false')
    text(',"source":'); int(j.source)
    text(',"target":'); int(j.target)
    ascii(0x7D)
    return
  }
  text('{"building":'); int(j.building)
  text(',"id":'); int(j.id)
  text(',"kind":"equip","owner":'); int(j.owner)
  text(',"picked":'); text(j.picked ? 'true' : 'false')
  text(',"profession":'); quoted(j.profession)
  text(',"settler":'); int(j.settler)
  text(',"source":'); int(j.source)
  text(',"tool":'); strOrNull(j.tool)
  ascii(0x7D)
}

function combine(state: State, hashes: Uint32Array): string {
  h = OFFSET
  word(state.map.width); word(state.map.height); word(hashes.length)
  for (let i = 0; i < hashes.length; i++) word(hashes[i]!)

  // Stream entities(state) in exact alphabetical key order without intermediate array copies.
  ascii(0x7B)
  text('"buildings":['); let first = true
  for (const b of state.buildings.values()) { if (!first) ascii(0x2C); first = false; visitBuilding(b) }
  text('],"claims":['); first = true
  for (const [k, v] of state.claims) {
    if (!first) ascii(0x2C)
    first = false
    ascii(0x5B); int(k); ascii(0x2C); int(v); ascii(0x5D)
  }
  text('],"cooldowns":['); first = true
  for (const [k, v] of state.cooldowns) {
    if (!first) ascii(0x2C)
    first = false
    ascii(0x5B); quoted(k); ascii(0x2C); int(v); ascii(0x5D)
  }
  ascii(0x5D)
  if (state.diplomacy) { text(',"diplomacy":'); visit(state.diplomacy) }
  if (state.diplomacyOffers) { text(',"diplomacyOffers":'); visit(state.diplomacyOffers) }
  if (state.donkeys) { text(',"donkeys":'); visit(state.donkeys) }
  text(',"events":'); visit(state.events)
  if (state.eyes) { text(',"eyes":'); visit(state.eyes) }
  text(',"growth":'); visit(state.growth)
  text(',"jobs":['); first = true
  for (const j of state.jobs.values()) { if (!first) ascii(0x2C); first = false; visitJob(j) }
  text('],"ledger":'); visit(state.ledger)
  text(',"mission":'); visit(state.mission)
  text(',"navigation":'); int(state.navigation)
  text(',"nextId":'); int(state.nextId)
  text(',"pending":'); visit(state.pending)
  text(',"players":['); for (let i = 0; i < state.players.length; i++) { if (i > 0) ascii(0x2C); visit(playerEntities(state.players[i]!)) }
  ascii(0x5D)
  if (state.projectiles) { text(',"projectiles":'); visit(state.projectiles) }
  text(',"random":'); intArray(state.random)
  text(',"results":'); visit(state.results)
  text(',"schema":'); int(state.schema)
  text(',"settlers":['); first = true
  for (const s of state.settlers.values()) { if (!first) ascii(0x2C); first = false; visitSettler(s) }
  ascii(0x5D)
  if (state.ships) { text(',"ships":'); visit(state.ships) }
  if (state.siege) { text(',"siege":'); visit(state.siege) }
  text(',"stacks":['); first = true
  for (const st of state.stacks.values()) { if (!first) ascii(0x2C); first = false; visitStack(st) }
  text('],"tick":'); int(state.tick)
  ascii(0x7D)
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
