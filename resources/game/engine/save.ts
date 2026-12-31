import type { BuildingRule, ProfessionRule, RulesProfile } from './rules'
import type { Session } from './session'
import type { Building, Command, DiplomaticStatus, Donkey, Eye, Job, Ledger, MapState, Op, Player, Projectile, Settler, Ship, SiegeEngine, Stack, State, WorldMemory } from './state'
import { distance } from './geometry'
import { canonical } from './hash'
import { fullChecksumWithDigest } from './digest'
import { MAX_MAP_SIZE } from './map'
import type { MissionDefinition, MissionState } from './mission'
import { MissionError, validateMission } from './mission'
import { validRandomState } from './random'
import { selectProfile } from './profile-selection'
import { CRAFT_QUEUE_LIMIT, crafted } from './rules'
import { openSession } from './session'
import { storageProblems } from './storage'
import { plotTiles } from './site-claim'
import { playerEntities, wordsOf } from './perception'

export const SAVE_FORMAT = 'settlers-iii-remake/session'
export const SAVE_VERSION = 3
export const MAX_SAVE_BYTES = 64 * 1024 * 1024

type LayerName = 'terrain' | 'elevation' | 'resource' | 'resourceAmount' | 'object' | 'objectAmount' | 'objectSince' | 'owner'
const LAYERS: Record<LayerName, 1 | 2 | 4> = { terrain: 1, elevation: 1, resource: 1, resourceAmount: 2, object: 1, objectAmount: 2, objectSince: 4, owner: 1 }
const MEMORY_LAYERS = { terrain: 1, elevation: 1, object: 1, amount: 2, age: 4 } as const
type EncodedMemory = Pick<WorldMemory, 'buildings' | 'stacks' | 'signs'> & Record<keyof typeof MEMORY_LAYERS, string>

export interface EncodedState {
  schema: 1, tick: number, random: number[], nextId: number, navigation: number
  map: { width: number, height: number, layers: Record<LayerName, string> & { scenery?: string } }
  players: (Omit<Player, 'explored' | 'visible' | 'memory'> & { explored: string, visible: string, memory?: EncodedMemory })[]
  settlers: Settler[], buildings: Building[], stacks: Stack[], jobs: Job[]
  claims: [number, number][], growth: [number, number][], cooldowns: [string, number][]
  ledger: Record<string, Ledger>, events: State['events'], results: State['results'], pending: Command[]
  mission: MissionState | null
  /** Present once a soldier has shot. */
  projectiles?: Projectile[]
  /** Present once a Magic Eye was cast. */
  eyes?: Eye[]
  /** Present once a siege engine exists. */
  siege?: SiegeEngine[]
  /** Present once a ship exists. */
  ships?: Ship[]
  /** Present once a donkey exists. */
  donkeys?: Donkey[]
  /** Present once diplomatic relations are set. */
  diplomacy?: Record<string, DiplomaticStatus>
  diplomacyOffers?: Record<string, 'peace' | 'ally'>
  /** Optional Daily Edict & skirmish rule modifiers preserved across checkpoint reloads. */
  depletion?: State['depletion']
  trails?: string
  combatRules?: State['combatRules']
  spellCostIncrease?: State['spellCostIncrease']
  peacetimeUntil?: State['peacetimeUntil']
}
export interface SaveEnvelope {
  format: typeof SAVE_FORMAT, version: number
  rules: { id: string, version: string, digest: string }
  content: { id: string, digest: string }
  tick: number, checksum: string, state: EncodedState
}

export class SaveError extends Error {
  constructor(readonly code: 'not-a-save' | 'prototype-save' | 'newer-version' | 'incompatible-rules' | 'damaged' | 'too-large', message: string) { super(message) }
}

const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const ENCODE = new Uint8Array(64)
const DECODE = new Int8Array(128).fill(-1)
for (let i = 0; i < 64; i++) { const c = ALPHABET.charCodeAt(i); ENCODE[i] = c; DECODE[c] = i }

// Little-endian layer encoding keeps saves identical across hosts.
function encodeLayer(array: Uint8Array | Uint16Array | Uint32Array, width: 1 | 2 | 4): string {
  if (width === 1) return toBase64(array as Uint8Array)
  if (LITTLE_ENDIAN) return toBase64(new Uint8Array(array.buffer, array.byteOffset, array.byteLength))
  const bytes = new Uint8Array(array.length * width), view = new DataView(bytes.buffer)
  for (let i = 0; i < array.length; i++) { if (width === 2) view.setUint16(i * 2, array[i]!, true); else view.setUint32(i * 4, array[i]!, true) }
  return toBase64(bytes)
}
const BASE64_STRICT_RE = /^[A-Za-z0-9+/]*={0,2}$/
const HAS_BUFFER = typeof Buffer !== 'undefined'

function decodeLayer(text: unknown, length: number, width: 1 | 2 | 4, label: string): Uint8Array | Uint16Array | Uint32Array {
  if (typeof text !== 'string' || text.length > Math.ceil(length * width / 3) * 4 + 4) throw damaged(`${label} layer is malformed`)
  const bytes = fromBase64(text, label)
  if (bytes.length !== length * width) throw damaged(`${label} layer has the wrong size`)
  if (width === 1) return bytes
  if (LITTLE_ENDIAN && (bytes.byteOffset & (width - 1)) === 0) {
    return width === 2
      ? new Uint16Array(bytes.buffer, bytes.byteOffset, length)
      : new Uint32Array(bytes.buffer, bytes.byteOffset, length)
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const out = width === 2 ? new Uint16Array(length) : new Uint32Array(length)
  for (let i = 0; i < length; i++) out[i] = width === 2 ? view.getUint16(i * 2, true) : view.getUint32(i * 4, true)
  return out
}
type Base64Bytes = Uint8Array & { toBase64?: () => string }
type Uint8ArrayCtorWithBase64 = Uint8ArrayConstructor & { fromBase64?: (text: string) => Uint8Array }

function toBase64(bytes: Uint8Array): string {
  const len = bytes.length
  if (len === 0) return ''
  if (HAS_BUFFER) return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
  if (typeof (bytes as Base64Bytes).toBase64 === 'function') return (bytes as Base64Bytes).toBase64!()
  // Process in 8192-char chunks to stay well under call-stack limits while avoiding quadratic string concatenation.
  const chunks: string[] = []
  const buf = new Array<number>(8192)
  let b = 0
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i]!, has1 = i + 1 < len, has2 = i + 2 < len
    const n = (b0 << 16) | ((has1 ? bytes[i + 1]! : 0) << 8) | (has2 ? bytes[i + 2]! : 0)
    buf[b++] = ENCODE[(n >> 18) & 63]!
    buf[b++] = ENCODE[(n >> 12) & 63]!
    buf[b++] = has1 ? ENCODE[(n >> 6) & 63]! : 61
    buf[b++] = has2 ? ENCODE[n & 63]! : 61
    if (b === 8192) { chunks.push(String.fromCharCode(...buf)); b = 0 }
  }
  if (b > 0) chunks.push(String.fromCharCode(...buf.slice(0, b)))
  return chunks.length === 1 ? chunks[0]! : chunks.join('')
}
function fromBase64(text: string, label: string): Uint8Array {
  const len = text.length
  if (len % 4 !== 0) throw damaged(`${label} is not base64`)
  if (len === 0) return new Uint8Array(0)
  const nativeFromBase64 = (Uint8Array as Uint8ArrayCtorWithBase64).fromBase64
  if (typeof nativeFromBase64 === 'function') {
    let padding = 0
    if (text.charCodeAt(len - 1) === 61) {
      padding = 1
      if (text.charCodeAt(len - 2) === 61) padding = 2
    }
    const expectedLen = (len >>> 2) * 3 - padding
    try {
      const out = nativeFromBase64(text, { lastChunkHandling: 'strict' } as never)
      if (out.length !== expectedLen) throw damaged(`${label} is not base64`)
      return out
    }
    catch {
      throw damaged(`${label} is not base64`)
    }
  }
  if (HAS_BUFFER) {
    if (!BASE64_STRICT_RE.test(text)) throw damaged(`${label} is not base64`)
    let padding = 0
    if (text.charCodeAt(len - 1) === 61) {
      padding = 1
      if (text.charCodeAt(len - 2) === 61) padding = 2
    }
    const expectedLen = (len >>> 2) * 3 - padding
    const buf = Buffer.from(text, 'base64')
    if (buf.length !== expectedLen) throw damaged(`${label} is not base64`)
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
  }
  let padding = 0
  if (text.charCodeAt(len - 1) === 61) {
    padding = 1
    if (text.charCodeAt(len - 2) === 61) padding = 2
  }
  const outLen = (len >>> 2) * 3 - padding
  const out = new Uint8Array(outLen)
  const limit = padding ? len - 4 : len
  let o = 0
  for (let i = 0; i < limit; i += 4) {
    const c0 = text.charCodeAt(i), c1 = text.charCodeAt(i + 1), c2 = text.charCodeAt(i + 2), c3 = text.charCodeAt(i + 3)
    const v0 = c0 < 128 ? DECODE[c0]! : -1, v1 = c1 < 128 ? DECODE[c1]! : -1
    const v2 = c2 < 128 ? DECODE[c2]! : -1, v3 = c3 < 128 ? DECODE[c3]! : -1
    if ((v0 | v1 | v2 | v3) < 0) throw damaged(`${label} is not base64`)
    const n = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3
    out[o++] = (n >> 16) & 255
    out[o++] = (n >> 8) & 255
    out[o++] = n & 255
  }
  if (padding) {
    const i = limit
    const c0 = text.charCodeAt(i), c1 = text.charCodeAt(i + 1), c2 = text.charCodeAt(i + 2)
    const v0 = c0 < 128 ? DECODE[c0]! : -1, v1 = c1 < 128 ? DECODE[c1]! : -1
    const v2 = padding === 2 ? 0 : (c2 < 128 ? DECODE[c2]! : -1)
    if ((v0 | v1 | v2) < 0) throw damaged(`${label} is not base64`)
    const n = (v0 << 18) | (v1 << 12) | (v2 << 6)
    out[o++] = (n >> 16) & 255
    if (padding === 1) out[o++] = (n >> 8) & 255
  }
  return out
}

/**
 * FNV-1a over the complete simulation state, from map and fog chunk hashes and
 * the canonical entity text. Equal checksums mean equal saves for replay and
 * network comparison; a session computes the same value incrementally.
 */
export function checksum(state: State): string {
  return fullChecksumWithDigest(state).checksum
}

/** The format 2 checksum: one pass over every layer, then the canonical entity text. Used only to verify format 2 saves. */
function checksumV2(state: State): string {
  return fnv(state, canonical(encodeEntities(state)))
}

/**
 * The format 1 checksum: entity text in the order format 1 wrote it, without mission
 * progress. Used only to verify a format 1 save before it is migrated.
 */
function checksumV1(state: State): string {
  const { mission: _mission, ...entities } = encodeEntities(state)
  return fnv(state, JSON.stringify({ ...entities, map: undefined }))
}

function fnv(state: State, entities: string): string {
  let h = 0x811C9DC5
  const byte = (b: number): void => { h ^= b & 255; h = Math.imul(h, 0x01000193) >>> 0 }
  const text = (s: string): void => { for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); byte(c); byte(c >> 8) } }
  const map = state.map
  for (const name of Object.keys(LAYERS) as LayerName[]) { const layer = map[name]; for (let i = 0; i < layer.length; i++) { const v = layer[i]!; byte(v); if (v > 255) { byte(v >> 8); byte(v >> 16); byte(v >> 24) } } }
  text(entities)
  for (const p of state.players) { for (let i = 0; i < p.explored.length; i++) byte(p.explored[i]! | (p.visible[i]! << 1)) }
  return h.toString(16).padStart(8, '0')
}

function encodeEntities(state: State) {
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
    ...(state.depletion !== undefined ? { depletion: state.depletion } : {}),
    ...(state.trails ? { trails: encodeLayer(state.trails, 1) } : {}),
    ...(state.combatRules ? { combatRules: state.combatRules } : {}),
    ...(state.spellCostIncrease !== undefined ? { spellCostIncrease: state.spellCostIncrease } : {}),
    ...(state.peacetimeUntil !== undefined ? { peacetimeUntil: state.peacetimeUntil } : {}),
  }
}

export function encodeState(state: State): EncodedState {
  const map = state.map
  const cloned = fastClone(encodeEntities(state))
  const layers = {
    terrain: encodeLayer(map.terrain, 1),
    elevation: encodeLayer(map.elevation, 1),
    resource: encodeLayer(map.resource, 1),
    resourceAmount: encodeLayer(map.resourceAmount, 2),
    object: encodeLayer(map.object, 1),
    objectAmount: encodeLayer(map.objectAmount, 2),
    objectSince: encodeLayer(map.objectSince, 4),
    owner: encodeLayer(map.owner, 1),
    ...(map.scenery ? { scenery: encodeLayer(map.scenery, 1) } : {}),
  }
  const players = cloned.players.map((p, i) => {
    const live = state.players[i]!
    return {
      ...p,
      explored: encodeLayer(live.explored, 1),
      visible: encodeLayer(live.visible, 1),
      ...(live.memory && p.memory ? {
        memory: {
          ...p.memory,
          terrain: encodeLayer(live.memory.terrain, 1),
          elevation: encodeLayer(live.memory.elevation, 1),
          object: encodeLayer(live.memory.object, 1),
          amount: encodeLayer(live.memory.amount, 2),
          age: encodeLayer(live.memory.age, 4),
        },
      } : {}),
    }
  }) as EncodedState['players']
  return { ...cloned, map: { width: map.width, height: map.height, layers }, players }
}

export function save(session: Session): SaveEnvelope {
  return { format: SAVE_FORMAT, version: SAVE_VERSION, rules: { ...session.identity.rules }, content: { ...session.identity.content }, tick: session.state.tick, checksum: session.checksum(), state: encodeState(session.state) }
}

const damaged = (detail: string): SaveError => new SaveError('damaged', `Saved game is damaged: ${detail}.`)
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const int = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max
const str = (v: unknown, max = 200): v is string => typeof v === 'string' && v.length <= max
const MAP_LAYER_KEYS = new Set<string>([...Object.keys(LAYERS), 'scenery'])
const MEMORY_KEYS = new Set<string>([...Object.keys(MEMORY_LAYERS), 'buildings', 'stacks', 'signs'])
const REMEMBERED_BUILDING_KEYS = new Set<string>(['id', 'owner', 'type', 'x', 'y', 'phase', 'workRemaining', 'elevation'])
const REMEMBERED_STACK_KEYS = new Set<string>(['id', 'owner', 'tile', 'good', 'amount', 'elevation'])
const REMEMBERED_SIGN_KEYS = new Set<string>(['tile', 'good', 'amount', 'elevation'])
const onlyKeys = (value: object, keys: ReadonlySet<string>): boolean => {
  for (const key in value) if (!keys.has(key)) return false
  return true
}
function list<T>(v: unknown, max: number, label: string): T[] { if (!Array.isArray(v) || v.length > max) throw damaged(`${label} list is malformed`); return v as T[] }
function check(condition: unknown, detail: string): asserts condition { if (!condition) throw damaged(detail) }
const goodsMap = (v: unknown, goodSet: Set<string>, label: string, min = 0): void => {
  if (!isObject(v)) throw damaged(`${label} goods are malformed`)
  for (const k in v) {
    if (!goodSet.has(k) || !int(v[k], min, 1e9)) throw damaged(`${label} goods are malformed`)
  }
}

interface DecodeRuleLookup {
  goodSet: Set<string>
  toolSet: Set<string>
  craftedSet: Set<string>
  buildingById: Map<string, BuildingRule>
  professionById: Map<string, ProfessionRule>
}
const decodeRuleCache = new WeakMap<RulesProfile, DecodeRuleLookup>()
function decodeRulesOf(rules: RulesProfile): DecodeRuleLookup {
  let cached = decodeRuleCache.get(rules)
  if (!cached) {
    const buildingById = new Map<string, BuildingRule>()
    for (let i = 0; i < rules.buildings.length; i++) {
      const b = rules.buildings[i]!
      buildingById.set(b.id, b)
    }
    const professionById = new Map<string, ProfessionRule>()
    for (let i = 0; i < rules.professions.length; i++) {
      const p = rules.professions[i]!
      professionById.set(p.id, p)
    }
    cached = {
      goodSet: new Set(rules.goods),
      toolSet: new Set(rules.tools),
      craftedSet: new Set(crafted(rules)),
      buildingById,
      professionById,
    }
    decodeRuleCache.set(rules, cached)
  }
  return cached
}

/**
 * Migration policy: envelopes carry their format version. Older versions are
 * migrated forward step by step through this table; newer versions and the
 * browser prototype's World saves are refused without being reinterpreted.
 */
export const MIGRATIONS: Record<number, (envelope: Record<string, unknown>) => Record<string, unknown>> = {
  // Format 2 saves mission progress. Format 1 sessions had no mission.
  1: envelope => isObject(envelope.state) ? { ...envelope, version: 2, state: { ...envelope.state, mission: null } } : envelope,
  // Format 3 changes only how the checksum is computed; the state is written the same way.
  2: envelope => ({ ...envelope, version: 3 }),
}

export function migrate(raw: unknown): SaveEnvelope {
  if (isObject(raw) && raw.version === 1 && Array.isArray(raw.buildings) && isObject(raw.stock) && 'enemyHealth' in raw) throw new SaveError('prototype-save', 'This is a Riverlands prototype campaign save. It is kept unchanged and cannot be opened as a Gold Edition session.')
  if (!isObject(raw) || raw.format !== SAVE_FORMAT || !Number.isInteger(raw.version)) throw new SaveError('not-a-save', 'This is not a Settlers III remake saved game.')
  let envelope = raw, version = raw.version as number
  if (version > SAVE_VERSION) throw new SaveError('newer-version', `This save was made by a newer version (format ${version}). Update the game to open it.`)
  while (version < SAVE_VERSION) {
    const step = MIGRATIONS[version]
    if (!step) throw new SaveError('damaged', `Saved game format ${version} has no migration.`)
    envelope = step(envelope); version++
    if (envelope.version !== version) throw new SaveError('damaged', `Migration to format ${version} failed.`)
  }
  return envelope as unknown as SaveEnvelope
}

function fastClone<T>(v: T): T {
  if (v === null || typeof v !== 'object') return v
  if (Array.isArray(v)) {
    const len = v.length
    const out = new Array(len)
    for (let i = 0; i < len; i++) {
      const item = v[i]
      out[i] = item !== null && typeof item === 'object' ? fastClone(item) : item
    }
    return out as unknown as T
  }
  const out: Record<string, unknown> = {}
  for (const k in v as Record<string, unknown>) {
    const val = (v as Record<string, unknown>)[k]
    out[k] = val !== null && typeof val === 'object' ? fastClone(val) : val
  }
  return out as T
}

/** Saves are untrusted input: every field is bounded and every reference resolved before a session is created. */
export function decodeState(envelope: SaveEnvelope, rules: RulesProfile, owned = false): State {
  const e = envelope.state
  check(isObject(e) && e.schema === 1, 'unknown state schema')
  check(int(e.tick, 0, 0xFFFFFFFF) && e.tick === envelope.tick, 'tick does not match')
  check(validRandomState(e.random), 'random state is invalid')
  check(int(e.nextId, 1, Number.MAX_SAFE_INTEGER) && int(e.navigation, 0, Number.MAX_SAFE_INTEGER), 'counters are invalid')
  check(isObject(e.map) && int(e.map.width, 8, MAX_MAP_SIZE) && int(e.map.height, 8, MAX_MAP_SIZE) && isObject(e.map.layers), 'map header is invalid')
  const width = e.map.width, height = e.map.height, size = width * height
  const rawLayers = e.map.layers
  check(onlyKeys(rawLayers, MAP_LAYER_KEYS), 'map has unknown layers')
  const map: MapState = {
    width,
    height,
    terrain: decodeLayer(rawLayers.terrain, size, 1, 'terrain') as Uint8Array,
    elevation: decodeLayer(rawLayers.elevation, size, 1, 'elevation') as Uint8Array,
    resource: decodeLayer(rawLayers.resource, size, 1, 'resource') as Uint8Array,
    resourceAmount: decodeLayer(rawLayers.resourceAmount, size, 2, 'resourceAmount') as Uint16Array,
    object: decodeLayer(rawLayers.object, size, 1, 'object') as Uint8Array,
    objectAmount: decodeLayer(rawLayers.objectAmount, size, 2, 'objectAmount') as Uint16Array,
    objectSince: decodeLayer(rawLayers.objectSince, size, 4, 'objectSince') as Uint32Array,
    owner: decodeLayer(rawLayers.owner, size, 1, 'owner') as Uint8Array,
    ...(rawLayers.scenery === undefined ? {} : { scenery: decodeLayer(rawLayers.scenery, size, 1, 'scenery') as Uint8Array }),
  }
  const players = list<EncodedState['players'][number]>(e.players, 20, 'player')
  check(players.length >= 1, 'no players')
  const terrainCount = rules.terrain.length, objectCount = rules.objects.length, goodCount = rules.goods.length, playerCount = players.length
  const mapTerrain = map.terrain, mapObject = map.object, mapResource = map.resource, mapOwner = map.owner
  for (let t = 0; t < size; t++) {
    if (mapTerrain[t]! >= terrainCount || mapObject[t]! > objectCount || mapResource[t]! > goodCount || mapOwner[t]! > playerCount) {
      throw damaged(`tile ${t} has unknown values`)
    }
  }
  const { goodSet, toolSet, craftedSet, buildingById, professionById } = decodeRulesOf(rules)
  const clone = <T>(v: T): T => owned ? v : fastClone(v)
  const ids = new Set<number>()
  const id = (v: unknown, label: string): number => {
    if (!int(v, 1, e.nextId - 1) || ids.has(v)) throw damaged(`${label} id is invalid or duplicated`)
    ids.add(v); return v
  }
  const tile = (v: unknown): v is number => int(v, 0, size - 1)
  const owner = (v: unknown): v is number => int(v, 1, playerCount)
  const unclaimed = rules.groundPileMerging === 'same-owner' && isObject(e.ledger) && isObject(e.ledger[0])
  const pileOwner = (v: unknown): boolean => owner(v) || (v === 0 && unclaimed)
  const good = (v: unknown): v is string => typeof v === 'string' && goodSet.has(v)
  // Soldiers carry their weapon as equipment the way workers carry tools.
  const weapon = (profession: string): string | undefined => rules.military ? professionById.get(profession)?.soldier?.weapon : undefined
  const equipment = (profession: string, item: unknown): boolean => item === null || (typeof item === 'string' && (toolSet.has(item) || item === weapon(profession)))
  const grants = (civilization: string, spell: string) => rules.religion?.interventions?.some(i => i.id === spell && (!i.civilizations || i.civilizations.includes(civilization)))
  const decodedPlayers: Player[] = players.map((p, i) => {
    check(isObject(p) && p.id === i + 1 && str(p.name, 64) && str(p.civilization, 32) && ['human', 'computer', 'observer'].includes(p.controller), `player ${i + 1} is invalid`)
    const s = p.settings
    check(isObject(s) && int(s.carrierRatio, 0, 100) && int(s.builderLimit, 0, 1000) && int(s.diggerLimit, 0, 1000), `player ${p.id} settings are invalid`)
    check(Array.isArray(s.transportPriority) && s.transportPriority.length === goodCount && new Set(s.transportPriority).size === goodCount && s.transportPriority.every(good), `player ${p.id} transport priority is invalid`)
    check(Array.isArray(s.stored) && s.stored.every(good) && new Set(s.stored).size === s.stored.length, `player ${p.id} storage settings are invalid`)
    check(isObject(s.toolWeights) && Object.entries(s.toolWeights).every(([t, w]) => craftedSet.has(t) && int(w, 0, 10)), `player ${p.id} tool weights are invalid`)
    check(Array.isArray(s.urgentTools) && s.urgentTools.length <= CRAFT_QUEUE_LIMIT && s.urgentTools.every(t => craftedSet.has(t)), `player ${p.id} urgent tools are invalid`)
    check(s.recruit === undefined || (isObject(s.recruit) && typeof s.recruit.automatic === 'boolean' && isObject(s.recruit.queue) && Object.entries(s.recruit.queue).every(([k, n]) => !!weapon(k) && int(n, 1, 1000))
      && (s.recruit.waitForRank3 === undefined || typeof s.recruit.waitForRank3 === 'boolean')
      && (s.recruit.ratios === undefined || (isObject(s.recruit.ratios) && int(s.recruit.ratios.swordsman, 0, 100) && int(s.recruit.ratios.pikeman, 0, 100) && int(s.recruit.ratios.bowman, 0, 100)))), `player ${p.id} recruitment is invalid`)
    check(s.garrisonPolicy === undefined || s.garrisonPolicy === 'balanced' || s.garrisonPolicy === 'border-first' || s.garrisonPolicy === 'manual', `player ${p.id} garrison policy is invalid`)
    check(s.autoRetreatPercent === undefined || int(s.autoRetreatPercent, 0, 90), `player ${p.id} auto-retreat is invalid`)
    check(s.rank === undefined || int(s.rank, 1, rules.military?.ranks ?? 0), `player ${p.id} rank is invalid`)
    // A dock requests cargo dynamically. Its dispatched deliveries are real
    // counts, but it is not a regular consumer with configurable shares.
    const shares = (v: unknown, max: number, counts = false): boolean => v === undefined || (isObject(v) && Object.entries(v).every(([g, types]) =>
      goodSet.has(g) && isObject(types) && Object.entries(types).every(([type, n]) => {
        const rule = buildingById.get(type)
        return int(n, 0, max) && (!!rule?.inputs[g] || (counts && rules.dockSupply === 'route-orders' && !!rule?.harbor))
      })))
    check(shares(s.distribution, 10), `player ${p.id} distribution is invalid`)
    check(shares(p.delivered, 1e9, true), `player ${p.id} delivery counts are invalid`)
    if (p.craftCursors !== undefined) {
      check(rules.craftRotation && isObject(p.craftCursors) && Object.entries(p.craftCursors).every(([type, n]) => {
        const job = buildingById.get(type)?.workflow
        return job?.kind === 'craft' && int(n, 0, job.choices.length * 10 - 1)
      }), `player ${p.id} workshop rotations are invalid`)
    }
    check(int(p.craftCursor, 0, 1000), `player ${p.id} craft cursor is invalid`)
    const r = p.religion
    check(r === undefined || (!!rules.religion && isObject(r) && int(r.manna, 0, 1e9) && int(r.produced, r.manna, 1e9) && int(r.promotions, 0, rules.religion.promotions.length) && typeof r.templeLost === 'boolean'
      && isObject(r.levels) && Object.entries(r.levels).every(([k, n]) => !!weapon(k) && int(n, 0, (rules.military?.ranks ?? 1) - 1)) && Object.values(r.levels).reduce((a, n) => a + (n as number), 0) === r.promotions
      && (r.casts === undefined || (isObject(r.casts) && Object.entries(r.casts).every(([k, n]) => grants(p.civilization, k) && int(n, 1, 1e6))))), `player ${p.id} religion is invalid`)
    const signs = list<Player['signs'][number]>(p.signs, 512, 'sign')
    check(signs.every(sign => isObject(sign) && tile(sign.tile) && (sign.good === null || good(sign.good)) && int(sign.amount, 0, 65535) && int(sign.until, 0, 0xFFFFFFFF)), `player ${p.id} signs are invalid`)
    const explored = decodeLayer(p.explored, size, 1, 'explored') as Uint8Array, visible = decodeLayer(p.visible, size, 1, 'visible') as Uint8Array
    let memory: WorldMemory | undefined
    if (rules.worldMemory) {
      check(isObject(p.memory), `player ${p.id} has no observed world`)
      const rawMem = p.memory!
      check(onlyKeys(rawMem, MEMORY_KEYS), `player ${p.id} remembered world has unknown fields`)
      const mTerrain = decodeLayer(rawMem.terrain, size, 1, 'remembered terrain') as Uint8Array
      const mElev = decodeLayer(rawMem.elevation, size, 1, 'remembered elevation') as Uint8Array
      const mObj = decodeLayer(rawMem.object, size, 1, 'remembered object') as Uint8Array
      const mAmt = decodeLayer(rawMem.amount, size, 2, 'remembered amount') as Uint16Array
      const mAge = decodeLayer(rawMem.age, size, 4, 'remembered age') as Uint32Array
      const tick = e.tick
      const expWords = wordsOf(explored), visWords = wordsOf(visible)
      const mtWords = wordsOf(mTerrain), meWords = wordsOf(mElev), moWords = wordsOf(mObj)
      const maWords = (mAmt.byteOffset & 3) === 0 && (size & 3) === 0 ? new Uint32Array(mAmt.buffer, mAmt.byteOffset, size >> 1) : null
      const hasWordFast = !!(expWords && visWords && mtWords && meWords && moWords && maWords)
      let t = 0
      if (hasWordFast) {
        const words = size >> 2
        for (let w = 0; w < words; w++) {
          if (expWords![w] === 0
            && (visWords![w]! | mtWords![w]! | meWords![w]! | moWords![w]! | maWords![w << 1]! | maWords![(w << 1) + 1]! | mAge[w << 2]! | mAge[(w << 2) + 1]! | mAge[(w << 2) + 2]! | mAge[(w << 2) + 3]!) === 0) {
            continue
          }
          const base = w << 2
          for (let k = 0; k < 4; k++) {
            const idx = base + k
            const exp = explored[idx]!, vis = visible[idx]!
            if (exp > 1 || vis > exp) throw damaged(`player ${p.id} sight is invalid`)
            if (mTerrain[idx]! >= terrainCount || mObj[idx]! > objectCount || mAge[idx]! > tick) throw damaged(`player ${p.id} remembered tile ${idx} is invalid`)
            if (!exp || vis) {
              if ((mTerrain[idx]! | mElev[idx]! | mObj[idx]! | mAmt[idx]! | mAge[idx]!) !== 0) throw damaged(`player ${p.id} remembers a tile that is not hidden`)
            }
          }
        }
        t = words << 2
      }
      for (; t < size; t++) {
        const exp = explored[t]!, vis = visible[t]!
        if (exp > 1 || vis > exp) throw damaged(`player ${p.id} sight is invalid`)
        if (mTerrain[t]! >= terrainCount || mObj[t]! > objectCount || mAge[t]! > tick) throw damaged(`player ${p.id} remembered tile ${t} is invalid`)
        if (!exp || vis) {
          if ((mTerrain[t]! | mElev[t]! | mObj[t]! | mAmt[t]! | mAge[t]!) !== 0) throw damaged(`player ${p.id} remembers a tile that is not hidden`)
        }
      }
      const rememberedBuildings = list<WorldMemory['buildings'][number]>(rawMem.buildings, 100_000, 'remembered building'), rememberedStacks = list<WorldMemory['stacks'][number]>(rawMem.stacks, 200_000, 'remembered stack')
      const knownIds = new Set<number>()
      const rememberedId = (value: unknown): boolean => { if (!int(value, 1, e.nextId - 1) || knownIds.has(value)) return false; knownIds.add(value); return true }
      for (const b of rememberedBuildings) {
        check(isObject(b) && onlyKeys(b, REMEMBERED_BUILDING_KEYS) && rememberedId(b.id) && owner(b.owner) && int(b.x, 0, width - 1) && int(b.y, 0, height - 1) && int(b.elevation, 0, 255) && int(b.workRemaining, 0, 1e6) && ['active', 'leveling', 'building'].includes(b.phase), 'remembered building is invalid')
        const rule = buildingById.get(b.type)
        check(rule && rule.footprint.every(([dx, dy]) => int(b.x + dx, 0, width - 1) && int(b.y + dy, 0, height - 1) && !visible[(b.y + dy) * width + b.x + dx]) && rule.footprint.some(([dx, dy]) => explored[(b.y + dy) * width + b.x + dx]), 'remembered building sight is invalid')
      }
      for (const st of rememberedStacks) check(isObject(st) && onlyKeys(st, REMEMBERED_STACK_KEYS) && rememberedId(st.id) && pileOwner(st.owner) && tile(st.tile) && explored[st.tile] && !visible[st.tile] && good(st.good) && int(st.amount, 1, 1e9) && int(st.elevation, 0, 255), 'remembered stack is invalid')
      const rememberedSigns = list<WorldMemory['signs'][number]>(rawMem.signs, size, 'remembered sign'), signTiles = new Set<number>()
      for (const sign of rememberedSigns) {
        check(isObject(sign) && onlyKeys(sign, REMEMBERED_SIGN_KEYS) && tile(sign.tile) && !signTiles.has(sign.tile) && explored[sign.tile] && !visible[sign.tile] && (sign.good === null || good(sign.good)) && int(sign.amount, 0, 65535) && int(sign.elevation, 0, 255), 'remembered sign is invalid')
        signTiles.add(sign.tile)
      }
      memory = { terrain: mTerrain, elevation: mElev, object: mObj, amount: mAmt, age: mAge, buildings: clone(rememberedBuildings), stacks: clone(rememberedStacks), signs: clone(rememberedSigns) }
    }
    else check(p.memory === undefined, `player ${p.id} memory does not belong to these rules`)
    return { ...(p.hardcore ? { hardcore: true } : {}), ...(p.delivered ? { delivered: clone(p.delivered) } : {}), ...(r ? { religion: clone(r) } : {}), ...(memory ? { memory } : {}), id: p.id, name: p.name, civilization: p.civilization, controller: p.controller, settings: clone(s), signs: clone(signs), craftCursor: p.craftCursor, ...(p.craftCursors ? { craftCursors: clone(p.craftCursors) } : {}), explored, visible }
  })
  const buildings = list<Building>(e.buildings, 100_000, 'building')
  const buildingIds = new Set<number>()
  const clinics = new Map<number, { owner: number, x: number, y: number, worker: number }>()
  const treating = new Set<number>()
  const forts = new Map<number, { owner: number, door: number, infantry: number, bowmen: number }>()
  const covered = new Uint8Array(size)
  for (const b of buildings) {
    check(isObject(b), 'building is malformed')
    id(b.id, 'building'); buildingIds.add(b.id)
    const rule = buildingById.get(b.type)
    check(rule && owner(b.owner) && int(b.x, 0, width - 1) && int(b.y, 0, height - 1) && ['leveling', 'building', 'active'].includes(b.phase) && typeof b.suspended === 'boolean' && int(b.order, 0, 1e9), `building ${b.id} header is invalid`)
    check(b.doorHealth === undefined || int(b.doorHealth, 0, 1000), `building ${b.id} doorHealth is invalid`)
    check(b.doorHitTick === undefined || int(b.doorHitTick, 0, 0xFFFFFFFF), `building ${b.id} doorHitTick is invalid`)
    check(b.specializedGood === undefined || b.specializedGood === null || good(b.specializedGood), `building ${b.id} specializedGood is invalid`)
    if (rules.healerOrders && rule.heal && b.phase === 'active' && !b.suspended && b.worker) {
      const x = b.x + rule.heal.spot[0], y = b.y + rule.heal.spot[1]
      const spot = x >= 0 && y >= 0 && x < width && y < height ? { x, y } : { x: b.x + rule.door[0], y: b.y + rule.door[1] }
      clinics.set(b.id, { owner: b.owner, worker: b.worker, ...spot })
    }
    if (rules.garrisonOrders && b.phase === 'active' && rule.garrison) {
      const door = (b.y + rule.door[1]) * width + b.x + rule.door[0]
      forts.set(b.id, { owner: b.owner, door, ...rule.garrison })
    }
    check(int(b.target, 0, 255) && int(b.levelRemaining, 0, 1e6) && int(b.workRemaining, 0, 1e6) && int(b.cycle, 0, 1e6) && int(b.meals, 0, 1000) && int(b.residents, 0, 1e6) && int(b.nextResident, 0, 0xFFFFFFFF), `building ${b.id} counters are invalid`)
    goodsMap(b.used, goodSet, `building ${b.id} used`); goodsMap(b.cycleGoods, goodSet, `building ${b.id} cycle`)
    check(isObject(b.workArea) && int(b.workArea.x, 0, width - 1) && int(b.workArea.y, 0, height - 1) && (b.shortage === null || str(b.shortage)), `building ${b.id} state is invalid`)
    if (rules.mineOperations && rule.workflow.kind === 'extract' && rule.workflow.food)
      check(distance(b, b.workArea) <= rule.workflow.radius * 3, `building ${b.id} mining area is too far away`)
    check(int(b.worker, 0, e.nextId) && Array.isArray(b.workers) && b.workers.length <= 16 && b.workers.every(w => int(w, 1, e.nextId)), `building ${b.id} workers are invalid`)
    check((b.health === undefined || int(b.health, 1, 10_000)) && (b.siegeQueue === undefined || (!!rule.siege && int(b.siegeQueue, 1, 20))), `building ${b.id} siege or health state is invalid`)
    check(b.rally === undefined || (b.type === 'barracks' && isObject(b.rally) && int(b.rally.x, 0, width - 1) && int(b.rally.y, 0, height - 1)), `building ${b.id} rally point is invalid`)
    check(b.shipQueue === undefined || (!!rule.shipyard && Array.isArray(b.shipQueue) && b.shipQueue.length <= 20 && b.shipQueue.every(k => k === 'ferry' || k === 'cargo')), `building ${b.id} ship queue is invalid`)
    if (b.tradeRoute !== undefined) {
      const tr = b.tradeRoute
      check(!!rule.marketplace && isObject(tr) && tile(tr.target) && (tr.targetBuilding === undefined || int(tr.targetBuilding, 1, e.nextId)) && (tr.paused === undefined || typeof tr.paused === 'boolean'), `building ${b.id} trade route header is invalid`)
      check(rules.tradePartners ? owner(tr.recipient) : tr.recipient === undefined, `building ${b.id} trade recipient is invalid`)
      check(tr.waypoints === undefined || (Array.isArray(tr.waypoints) && tr.waypoints.length <= 8 && tr.waypoints.every(tile)), `building ${b.id} trade waypoints are invalid`)
      check(Array.isArray(tr.orders) && tr.orders.length <= 32 && tr.orders.every(o => isObject(o) && good(o.good) && int(o.remaining, -1, 10_000)), `building ${b.id} trade orders are invalid`)
    }
    for (const [dx, dy] of [...rule.footprint, rule.door]) check(int(b.x + dx, 0, width - 1) && int(b.y + dy, 0, height - 1), `building ${b.id} lies outside the map`)
    for (const [dx, dy] of rule.footprint) { const t = (b.y + dy) * width + b.x + dx; check(!covered[t], `buildings overlap at tile ${t}`); covered[t] = 1 }
  }
  const settlers = list<Settler>(e.settlers, 200_000, 'settler')
  const settlerIds = new Set<number>(), standing = new Uint8Array(size)
  for (const s of settlers) {
    check(isObject(s), 'settler is malformed')
    id(s.id, 'settler'); settlerIds.add(s.id)
    const profRule = professionById.get(s.profession)
    check(owner(s.owner) && !!profRule && equipment(s.profession, s.tool) && int(s.x, 0, width - 1) && int(s.y, 0, height - 1) && int(s.dir, 0, 5), `settler ${s.id} header is invalid`)
    check(['idle', 'walking', 'waiting', 'working', 'inside'].includes(s.action) && (s.next === -1 || tile(s.next)) && int(s.step, 0, 1e6) && int(s.stepTicks, 0, 1e6) && int(s.waited, 0, 1e6) && int(s.retries, 0, 1000), `settler ${s.id} motion is invalid`)
    check(Array.isArray(s.path) && s.path.length <= size && s.path.every(tile) && (s.cargo === null || good(s.cargo)) && (s.diagnostic === null || str(s.diagnostic)), `settler ${s.id} path or cargo is invalid`)
    check((s.workplace === 0 || buildingIds.has(s.workplace)) && (s.inside === 0 || buildingIds.has(s.inside)), `settler ${s.id} workplace is invalid`)
    check((s.action === 'walking') === (s.next !== -1) && typeof s.holding === 'boolean' && !(s.holding && (s.inside || s.aboard || s.action === 'walking')), `settler ${s.id} walking state is inconsistent`)
    check(s.aboard === undefined || int(s.aboard, 1, e.nextId), `settler ${s.id} embarked ship id is invalid`)
    if (s.program !== null) validateProgram(s.program, size, e.nextId, `settler ${s.id}`)
    if (s.program?.kind === 'survey-home') {
      const { ref, steps, pc } = s.program
      check(rules.geologistOrders && s.profession === 'geologist' && !s.inside && !s.aboard && !s.workplace && !s.cargo
        && pc === 0 && steps.length === 1 && steps[0]?.op === 'go' && steps[0].tile === ref && !steps[0].adjacent, `settler ${s.id} survey recall is invalid`)
    }
    if (s.plot !== undefined || s.program?.kind === 'claim-site') {
      const plot = s.plot, p = s.program
      check(rules.pioneerSites && isObject(plot) && s.profession === 'pioneer' && !s.inside && !s.aboard && !s.workplace && !s.cargo, `settler ${s.id} site plan is invalid`)
      const rule = buildingById.get(plot.building)
      const tiles = rule && plotTiles(map, rule, plot)
      check(rule && rule.id !== 'castle' && (!rule.civilizations || rule.civilizations.includes(decodedPlayers[s.owner - 1]!.civilization)) && tiles, `settler ${s.id} site is invalid`)
      if (p && p.kind !== 'settle') {
        const [go, work, effect] = p.steps
        check(p.kind === 'claim-site' && p.ref === plot.y * width + plot.x && p.pc >= 0 && p.pc <= 2 && p.steps.length === 3
          && go?.op === 'go' && tiles.includes(go.tile) && !go.adjacent && work?.op === 'work' && work.ticks === rules.territory.pioneerWork
          && effect?.op === 'do' && effect.effect === 'pioneer', `settler ${s.id} site claim is invalid`)
      }
    }
    if (s.soldier !== undefined) {
      const rule = profRule!.soldier, x = s.soldier
      const baseMaxHp = rule?.health[x.rank - 1] ?? 0
      const maxHp = decodedPlayers[s.owner - 1]?.hardcore ? Math.round(baseMaxHp * 1.2) : baseMaxHp
      check(rule && rules.military && isObject(x) && int(x.rank, 1, rules.military.ranks) && int(x.health, 1, maxHp) && int(x.cooldown, 0, rule.attackTicks) && int(x.order, -2, size - 1) && int(x.attack, 0, e.nextId) && int(x.garrison, 0, e.nextId) && (x.stance === undefined || x.stance === 'aggressive' || x.stance === 'hold') && s.tool === rule.weapon, `settler ${s.id} soldier state is invalid`)
      if (rules.healerOrders && x.treatment !== undefined) {
        const hut = clinics.get(x.treatment)
        check(hut?.owner === s.owner && !treating.has(x.treatment) && x.health < maxHp
          && !s.inside && !s.aboard && !x.garrison && !x.attack && !x.route && !x.patrol && x.forced && x.order >= 0
          && distance(hut, { x: x.order % width, y: Math.floor(x.order / width) }) <= 1, `settler ${s.id} treatment is invalid`)
        treating.add(x.treatment)
      }
      if (rules.garrisonOrders && (x.garrison || s.inside)) {
        const fort = forts.get(x.garrison), role = rule.ranged ? 'bowmen' : 'infantry'
        check(fort?.owner === s.owner && !s.aboard && (!s.inside || s.inside === x.garrison) && fort[role] > 0, `settler ${s.id} garrison assignment is invalid`)
        fort[role]--
      }
      check((x.route === undefined || (Array.isArray(x.route) && x.route.length >= 1 && x.route.length < 4 && x.route.every(tile))) && (x.patrol === undefined || (Array.isArray(x.patrol) && x.patrol.length === 2 && x.patrol.every(tile))) && (x.forced === undefined || x.forced === true), `settler ${s.id} soldier orders are invalid`)
    }
    else check(!profRule!.soldier, `settler ${s.id} is a soldier without soldier state`)
    if (rules.garrisonOrders && s.program?.kind === 'garrison') {
      const { ref, steps, pc } = s.program, [go, enter] = steps
      check(s.soldier?.garrison === ref && !s.inside && pc === 0 && steps.length === 2
        && go?.op === 'go' && !go.adjacent && go.tile === forts.get(ref)?.door
        && enter?.op === 'enter' && enter.building === ref, `settler ${s.id} garrison march is invalid`)
    }
    const thief = s.thief
    check(thief === undefined ? s.profession !== rules.thieves?.profession : (s.profession === rules.thieves?.profession && isObject(thief) && int(thief.health, 1, rules.thieves.health) && Array.isArray(thief.uncovered) && thief.uncovered.length <= playerCount && thief.uncovered.every(owner) && new Set(thief.uncovered).size === thief.uncovered.length && tile(thief.target) && tile(thief.home) && typeof thief.steal === 'boolean'), `settler ${s.id} thief state is invalid`)
    if (!rules.healerOrders) check(s.soldier?.treatment === undefined || (int(s.soldier.treatment, 1, e.nextId) && buildingIds.has(s.soldier!.treatment)), `settler ${s.id} treatment is invalid`)
    check(s.effects === undefined || (Array.isArray(s.effects) && s.effects.length <= 8 && s.effects.every(ef => isObject(ef) && ['growth', 'fear', 'morale', 'shield', 'motivate', 'frozen', 'no-arrows'].includes(ef.kind) && int(ef.until, 0, 0xFFFFFFFF) && owner(ef.caster))), `settler ${s.id} effects are invalid`)
    check(s.cast === undefined || (isObject(s.cast) && s.profession === rules.religion?.priest && grants(decodedPlayers[s.owner - 1]!.civilization, s.cast.spell) && tile(s.cast.tile)), `settler ${s.id} intervention order is invalid`)
    if (s.holding) { const t = s.y * width + s.x; check(!standing[t], `two settlers rest on tile ${t}`); standing[t] = 1 }
  }
  if (treating.size) {
    const byId = new Map(settlers.map(s => [s.id, s]))
    for (const id of treating) {
      const hut = clinics.get(id)!, healer = byId.get(hut.worker)
      check(healer?.inside === id && healer.owner === hut.owner, `hut ${id} treatment requires a healer`)
    }
  }
  for (const b of buildings) check((b.worker === 0 || settlerIds.has(b.worker)) && b.workers.every(w => settlerIds.has(w)), `building ${b.id} refers to a missing worker`)
  const stacks = list<Stack>(e.stacks, 200_000, 'stack'), stackIds = new Set<number>()
  const neutralIds = new Set<number>(), neutralGoods: Record<string, number> = {}
  for (const s of stacks) {
    check(isObject(s), 'stack is malformed')
    id(s.id, 'stack'); stackIds.add(s.id)
    check(pileOwner(s.owner) && tile(s.tile) && (s.building === 0 || buildingIds.has(s.building)) && ['ground', 'input', 'output', 'construction', 'storage'].includes(s.role) && good(s.good), `stack ${s.id} header is invalid`)
    check(int(s.amount, 0, 65535) && int(s.capacity, 0, 65535) && int(s.reservedIn, 0, 65535) && int(s.reservedOut, 0, s.amount) && s.amount + s.reservedIn <= Math.max(s.capacity, s.amount), `stack ${s.id} quantities are invalid`)
    if (!s.owner) {
      check(!s.building && s.role === 'ground' && map.owner[s.tile] === 0 && !s.reservedIn && !s.reservedOut
        && s.capacity === rules.logistics.groundPileCapacity && s.amount > 0 && s.amount <= s.capacity, 'unclaimed stack is invalid')
      neutralIds.add(s.id)
      neutralGoods[s.good] = (neutralGoods[s.good] ?? 0) + s.amount
    }
  }
  const [storageError] = storageProblems(rules, buildings, stacks)
  if (storageError) throw damaged(storageError)
  const jobs = list<Job>(e.jobs, 200_000, 'job')
  for (const j of jobs) {
    check(isObject(j), 'job is malformed')
    id(j.id, 'job')
    check(!neutralIds.has(j.source) && (j.kind !== 'deliver' || !neutralIds.has(j.target)), 'unclaimed stack assigned to a job')
    check(owner(j.owner) && (stackIds.has(j.source) || (j.picked === true && int(j.source, 1, e.nextId))), `job ${j.id} source is invalid`)
    if (j.kind === 'deliver') check(good(j.good) && stackIds.has(j.target) && settlerIds.has(j.carrier) && typeof j.picked === 'boolean', `job ${j.id} is invalid`)
    else check(j.kind === 'equip' && equipment(j.profession, j.tool) && settlerIds.has(j.settler) && professionById.has(j.profession) && int(j.building, 0, e.nextId) && typeof j.picked === 'boolean', `job ${j.id} is invalid`)
  }
  const claims = list<[number, number]>(e.claims, size, 'claim')
  check(claims.every(c => Array.isArray(c) && tile(c[0]) && settlerIds.has(c[1])), 'claims are invalid')
  const growth = list<[number, number]>(e.growth, size, 'growth')
  check(growth.every((g, i) => Array.isArray(g) && int(g[0], 0, 0xFFFFFFFF) && tile(g[1]) && (i === 0 || g[0] > growth[i - 1]![0] || (g[0] === growth[i - 1]![0] && g[1] > growth[i - 1]![1]))), 'growth schedule is invalid')
  const cooldowns = list<[string, number]>(e.cooldowns, 100_000, 'cooldown')
  check(cooldowns.every(c => Array.isArray(c) && str(c[0], 100) && int(c[1], 0, 0xFFFFFFFF)), 'cooldowns are invalid')
  check(isObject(e.ledger) && Object.entries(e.ledger).every(([k, l]) => (owner(Number(k)) || (k === '0' && unclaimed)) && isObject(l)), 'ledger is invalid')
  for (const l of Object.values(e.ledger)) {
    for (const kind of ['created', 'produced', 'recovered', 'consumed', 'destroyed', 'equipped'] as const) goodsMap(l[kind], goodSet, 'ledger')
    for (const kind of ['gained', 'lost'] as const) if (l[kind] !== undefined) goodsMap(l[kind], goodSet, 'ledger')
    check(int(l.births, 0, 1e9) && int(l.deaths, 0, 1e9) && int(l.transitions, 0, 1e9) && (l.joined === undefined || int(l.joined, 0, 1e9)) && (l.left === undefined || int(l.left, 0, 1e9)) && (l.captures === undefined || int(l.captures, 0, 1e9)) && (l.buildingsLost === undefined || int(l.buildingsLost, 0, 1e9)), 'ledger counters are invalid')
  }
  if (unclaimed) {
    const account = e.ledger[0]!
    check(!account.births && !account.deaths && !account.transitions && !account.left && !account.joined
      && [account.produced, account.recovered, account.consumed, account.destroyed, account.equipped, account.gained ?? {}].every(goods => !Object.keys(goods).length)
      && rules.goods.every(g => (account.created[g] ?? 0) === (account.lost?.[g] ?? 0) + (neutralGoods[g] ?? 0)), 'unclaimed goods ledger is invalid')
  }
  const events = list<State['events'][number]>(e.events, 256, 'event')
  check(events.every(ev => isObject(ev) && int(ev.tick, 0, 0xFFFFFFFF) && int(ev.player, 0, players.length) && str(ev.type, 40) && str(ev.text, 300)), 'events are invalid')
  const results = list<State['results'][number]>(e.results, 128, 'result')
  check(results.every(r => isObject(r) && int(r.tick, 0, 0xFFFFFFFF) && int(r.player, 0, players.length) && int(r.seq, 0, Number.MAX_SAFE_INTEGER) && str(r.type, 40) && typeof r.ok === 'boolean'), 'results are invalid')
  const pending = list<Command>(e.pending, 10_000, 'command')
  check(pending.every((c, i) => isObject(c) && int(c.tick, e.tick, 0xFFFFFFFF) && owner(c.player) && int(c.seq, 0, Number.MAX_SAFE_INTEGER) && str(c.type, 40) && JSON.stringify(c).length <= 4096 && (i === 0 || c.tick >= pending[i - 1]!.tick)), 'pending commands are invalid')
  let projectiles: Projectile[] | undefined
  if (e.projectiles !== undefined) {
    projectiles = list<Projectile>(e.projectiles, 100_000, 'projectile')
    for (const p of projectiles) {
      check(isObject(p), 'projectile is malformed')
      id(p.id, 'projectile')
      check(owner(p.owner) && tile(p.from) && tile(p.to) && int(p.target, 1, e.nextId) && int(p.damage, 0, 1e6) && int(p.fired, 0, e.tick) && int(p.arrives, e.tick, 0xFFFFFFFF) && (p.kind === undefined || ['arrow', 'boulder', 'bolt', 'cannonball', 'wave'].includes(p.kind)), `projectile ${p.id} is invalid`)
    }
  }
  let eyes: Eye[] | undefined
  if (e.eyes !== undefined) {
    eyes = list<Eye>(e.eyes, 1000, 'eye')
    check(eyes.every(eye => isObject(eye) && owner(eye.player) && tile(eye.tile) && int(eye.radius, 1, 1024) && int(eye.until, 0, 0xFFFFFFFF)), 'eyes are invalid')
  }
  let siege: SiegeEngine[] | undefined
  if (e.siege !== undefined) {
    siege = list<SiegeEngine>(e.siege, 10_000, 'siege')
    for (const eng of siege) {
      check(isObject(eng), 'siege engine is malformed')
      id(eng.id, 'siege')
      const rule = rules.buildings.find(b => b.siege?.kind === eng.kind)?.siege
      check(rule && owner(eng.owner) && int(eng.x, 0, width - 1) && int(eng.y, 0, height - 1) && int(eng.dir, 0, 5), `siege ${eng.id} header is invalid`)
      check(int(eng.health, 1, rule.health) && int(eng.ammo, 0, rule.maxAmmo) && int(eng.cooldown, 0, rule.reloadTicks), `siege ${eng.id} combat state is invalid`)
      check((eng.next === -1 || tile(eng.next)) && Array.isArray(eng.path) && eng.path.length <= size && eng.path.every(tile) && int(eng.step, 0, 1e6) && int(eng.stepTicks, 0, 1e6), `siege ${eng.id} motion is invalid`)
      check(int(eng.order, -1, size - 1) && (eng.attack === 0 || buildingIds.has(eng.attack)) && (eng.resupply === undefined || typeof eng.resupply === 'boolean') && (eng.outOfAmmoReported === undefined || typeof eng.outOfAmmoReported === 'boolean'), `siege ${eng.id} orders are invalid`)
    }
  }
  // A moving convoy checks for a lost origin on reaching a tile. A save
  // between those ticks must preserve the original id and current cargo.
  const lostOrigins = new Set<number>()
  const tradeOrigin = (origin: number, unit: Ship | Donkey): boolean => {
    if (buildingIds.has(origin)) return true
    if (unit.next < 0 || unit.stepTicks <= unit.step || !int(origin, 1, e.nextId - 1)) return false
    lostOrigins.add(origin)
    return true
  }
  let ships: Ship[] | undefined
  if (e.ships !== undefined) {
    ships = list<Ship>(e.ships, 10_000, 'ship')
    for (const sh of ships) {
      check(isObject(sh), 'ship is malformed')
      id(sh.id, 'ship')
      check(owner(sh.owner) && (sh.kind === 'ferry' || sh.kind === 'cargo') && int(sh.x, 0, width - 1) && int(sh.y, 0, height - 1) && int(sh.dir, 0, 5) && int(sh.health, 1, 10_000), `ship ${sh.id} header is invalid`)
      check((sh.next === -1 || tile(sh.next)) && Array.isArray(sh.path) && sh.path.length <= size && sh.path.every(tile) && int(sh.step, 0, 1e6) && int(sh.stepTicks, 0, 1e6) && int(sh.order, -1, size - 1), `ship ${sh.id} motion is invalid`)
      check(Array.isArray(sh.passengers) && sh.passengers.length <= 64 && sh.passengers.every(sid => settlerIds.has(sid)), `ship ${sh.id} passengers are invalid`)
      check(Array.isArray(sh.cargo) && sh.cargo.length <= 64 && sh.cargo.every(c => isObject(c) && good(c.good) && owner(c.owner) && (c.counted === undefined || (c.counted === true && rules.tradeOrders === 'restore-undelivered'))), `ship ${sh.id} cargo is invalid`)
      if (sh.route !== undefined) {
        const sr = sh.route
        check(isObject(sr) && (rules.tradePartners ? owner(sr.recipient) : sr.recipient === undefined), `ship ${sh.id} trade recipient is invalid`)
        check(isObject(sr) && tradeOrigin(sr.fromHarbor, sh) && (sr.toTile === undefined ? int(sr.toHarbor, 1, e.nextId) : sr.toHarbor === 0 && tile(sr.toTile) && rules.seaLanding === 'own-shore') && ['load', 'to-dest', 'unload', 'to-origin'].includes(sr.leg) && Array.isArray(sr.orders) && sr.orders.length <= 32 && sr.orders.every(o => isObject(o) && good(o.good) && int(o.remaining, -1, 10_000)), `ship ${sh.id} route is invalid`)
      }
    }
  }
  const ferries = new Map(ships?.filter(sh => sh.kind === 'ferry').map(sh => [sh.id, sh]))
  const capacity = rules.buildings.find(b => b.shipyard)?.shipyard?.ferryCapacity ?? 15
  const reserved = new Map<number, number>()
  for (const s of settlers) {
    const p = s.program
    if (p?.kind !== 'boarding' && p?.kind !== 'muster') continue
    check(rules.ferryCrews && !s.cargo && !s.aboard && !s.inside && !s.workplace && p.steps.length === 1 && p.steps[0]?.op === 'go', `settler ${s.id} shore order is invalid`)
    if (p.kind === 'muster') {
      check(s.profession === 'pioneer' && p.steps[0].tile === p.ref, `settler ${s.id} muster is invalid`)
      continue
    }
    const ferry = ferries.get(p.ref)
    check(s.profession === 'carrier' && ferry && ferry.owner === s.owner && ferry.next < 0 && !ferry.path.length, `settler ${s.id} boarding order is invalid`)
    const taken = (reserved.get(p.ref) ?? ferry.passengers.length) + 1
    check(taken <= capacity, `ferry ${p.ref} has too many reservations`)
    reserved.set(p.ref, taken)
  }
  let donkeys: Donkey[] | undefined
  if (e.donkeys !== undefined) {
    donkeys = list<Donkey>(e.donkeys, 10_000, 'donkey')
    for (const d of donkeys) {
      check(isObject(d), 'donkey is malformed')
      id(d.id, 'donkey')
      check(owner(d.owner) && int(d.x, 0, width - 1) && int(d.y, 0, height - 1) && int(d.dir, 0, 5) && int(d.health, 1, 10_000), `donkey ${d.id} header is invalid`)
      check((d.next === -1 || tile(d.next)) && Array.isArray(d.path) && d.path.length <= size && d.path.every(tile) && int(d.step, 0, 1e6) && int(d.stepTicks, 0, 1e6), `donkey ${d.id} motion is invalid`)
      check((d.cargo === null || good(d.cargo)) && (d.cargoOwner === undefined || owner(d.cargoOwner)) && (d.counted === undefined || (d.counted === true && d.cargo !== null && rules.tradeOrders === 'restore-undelivered')) && (d.marketplace === 0 || tradeOrigin(d.marketplace, d)) && ['idle', 'to-load', 'to-dest', 'to-home'].includes(d.leg) && (d.waypointIndex === undefined || int(d.waypointIndex, 0, 16)), `donkey ${d.id} trade state is invalid`)
    }
  }
  for (const origin of lostOrigins) check(!ids.has(origin), 'lost trade origin is still in use')
  let diplomacy: Record<string, DiplomaticStatus> | undefined
  if (e.diplomacy !== undefined) {
    check(isObject(e.diplomacy), 'diplomacy is malformed')
    const entries = Object.entries(e.diplomacy)
    check(entries.length <= 400, 'diplomacy has too many entries')
    for (const [k, v] of entries) {
      const m = /^(\d+):(\d+)$/.exec(k)
      check(!!m && owner(Number(m[1])) && owner(Number(m[2])) && Number(m[1]) < Number(m[2]) && (v === 'war' || v === 'peace' || v === 'ally'), `diplomacy entry ${k} is invalid`)
    }
    diplomacy = structuredClone(e.diplomacy) as Record<string, DiplomaticStatus>
  }
  let diplomacyOffers: Record<string, 'peace' | 'ally'> | undefined
  if (e.diplomacyOffers !== undefined) {
    check(isObject(e.diplomacyOffers) && rules.diplomacyConsent === 'mutual', 'diplomacy offers are malformed')
    const entries = Object.entries(e.diplomacyOffers)
    check(entries.length > 0 && entries.length <= 400, 'diplomacy offers have the wrong number of entries')
    const rank = { war: 0, peace: 1, ally: 2 }
    for (const [k, v] of entries) {
      const m = /^(\d+)>(\d+)$/.exec(k), from = Number(m?.[1]), to = Number(m?.[2])
      check(!!m && owner(from) && owner(to) && from !== to && (v === 'peace' || v === 'ally'), `diplomacy offer ${k} is invalid`)
      // An offer always asks for more than the two players have.
      check(rank[v as 'peace' | 'ally'] > rank[diplomacy?.[from < to ? `${from}:${to}` : `${to}:${from}`] ?? 'war'], `diplomacy offer ${k} asks for nothing new`)
    }
    diplomacyOffers = structuredClone(e.diplomacyOffers) as Record<string, 'peace' | 'ally'>
  }
  let mission: MissionState | null = null
  if (e.mission !== null) {
    check(isObject(e.mission), 'mission is malformed')
    let definition: MissionDefinition
    try { definition = validateMission(e.mission.definition, { players: players.length, width, height, goods: rules.goods, buildings: rules.buildings.map(b => b.id) }) }
    catch (error) { throw damaged(error instanceof MissionError ? error.message : 'mission is invalid') }
    const objectives = e.mission.objectives, fired = e.mission.fired, outcome = e.mission.outcome
    check(isObject(objectives) && Object.keys(objectives).length === definition.objectives.length && definition.objectives.every(o => ['open', 'complete', 'failed'].includes((objectives as Record<string, string>)[o.id]!)), 'mission objectives are invalid')
    check(Array.isArray(fired) && fired.length <= definition.triggers.length && new Set(fired).size === fired.length && fired.every(t => definition.triggers.some(d => d.id === t)), 'mission triggers are invalid')
    check(isObject(outcome) && Object.keys(outcome).length === players.length && Object.entries(outcome).every(([k, v]) => owner(Number(k)) && ['playing', 'won', 'lost'].includes(v as string)), 'mission outcome is invalid')
    mission = { definition, objectives: structuredClone(objectives) as MissionState['objectives'], fired: [...fired], outcome: structuredClone(outcome) as MissionState['outcome'] }
  }
  const clonedSettlers = clone(settlers), clonedBuildings = clone(buildings), clonedStacks = clone(stacks), clonedJobs = clone(jobs)
  const settlerMap = new Map<number, Settler>()
  for (let i = 0; i < clonedSettlers.length; i++) { const s = clonedSettlers[i]!; settlerMap.set(s.id, s) }
  const buildingMap = new Map<number, Building>()
  for (let i = 0; i < clonedBuildings.length; i++) { const b = clonedBuildings[i]!; buildingMap.set(b.id, b) }
  const stackMap = new Map<number, Stack>()
  for (let i = 0; i < clonedStacks.length; i++) { const st = clonedStacks[i]!; stackMap.set(st.id, st) }
  const jobMap = new Map<number, Job>()
  for (let i = 0; i < clonedJobs.length; i++) { const j = clonedJobs[i]!; jobMap.set(j.id, j) }
  const trails = typeof e.trails === 'string' ? decodeLayer(e.trails, size, 1, 'trails') as Uint8Array : undefined
  const VALID_COMBAT_RULE_KEYS = new Set(['gatehouseDoors', 'pikemanArmor', 'elevationBonus', 'gemWealth', 'factionSiegeEffects'])
  let combatRules: State['combatRules']
  if (e.combatRules !== undefined) {
    check(isObject(e.combatRules) && Object.entries(e.combatRules).every(([k, v]) => VALID_COMBAT_RULE_KEYS.has(k) && (v === undefined || typeof v === 'boolean')), 'combatRules are invalid')
    combatRules = clone(e.combatRules)
  }
  const depletion: State['depletion'] = e.depletion === 'scarce' || e.depletion === 'normal' || e.depletion === 'rich' || e.depletion === 'infinite' ? e.depletion : undefined
  let spellCostIncrease: number | undefined
  if (e.spellCostIncrease !== undefined) {
    check(int(e.spellCostIncrease, 0, 500), 'spellCostIncrease is invalid')
    spellCostIncrease = e.spellCostIncrease as number
  }
  const peacetimeUntil = e.peacetimeUntil !== undefined ? (check(int(e.peacetimeUntil, 0, 0xFFFFFFFF), 'peacetime is invalid'), e.peacetimeUntil as number) : undefined
  return {
    mission,
    ...(projectiles ? { projectiles: clone(projectiles) } : {}),
    ...(eyes ? { eyes: clone(eyes) } : {}),
    ...(siege ? { siege: clone(siege) } : {}),
    ...(ships ? { ships: clone(ships) } : {}),
    ...(donkeys ? { donkeys: clone(donkeys) } : {}),
    ...(diplomacy ? { diplomacy } : {}),
    ...(diplomacyOffers ? { diplomacyOffers } : {}),
    ...(depletion !== undefined ? { depletion } : {}),
    ...(trails ? { trails } : {}),
    ...(combatRules ? { combatRules } : {}),
    ...(spellCostIncrease !== undefined ? { spellCostIncrease } : {}),
    ...(peacetimeUntil !== undefined ? { peacetimeUntil } : {}),
    schema: 1, tick: e.tick, random: [...e.random] as State['random'], nextId: e.nextId, navigation: e.navigation, map, players: decodedPlayers,
    settlers: settlerMap, buildings: buildingMap, stacks: stackMap, jobs: jobMap,
    claims: new Map(claims), growth: clone(growth), cooldowns: new Map(cooldowns), ledger: clone(e.ledger) as Record<number, Ledger>, events: clone(events), results: clone(results), pending: clone(pending),
  }
}

function validateProgram(p: unknown, size: number, nextId: number, label: string): void {
  // A program refers to an entity id, or to a target tile for specialists on duty.
  check(isObject(p) && str(p.kind, 40) && int(p.ref, 0, Math.max(nextId, size)) && Array.isArray(p.steps) && p.steps.length <= 32 && int(p.pc, -1, p.steps.length), `${label} program is invalid`)
  for (const op of p.steps as Op[]) {
    check(isObject(op), `${label} program step is invalid`)
    if (op.op === 'go') check(int(op.tile, 0, size - 1) && (op.adjacent === undefined || typeof op.adjacent === 'boolean'), `${label} walk step is invalid`)
    else if (op.op === 'work') check(int(op.ticks, 0, 1e6), `${label} work step is invalid`)
    else if (op.op === 'do') check(str(op.effect, 40) && (op.args === undefined || (isObject(op.args) && Object.values(op.args).every(v => str(v, 100) || Number.isFinite(v)))), `${label} effect step is invalid`)
    else if (op.op === 'enter') check(int(op.building, 1, nextId), `${label} enter step is invalid`)
    else check(op.op === 'leave', `${label} program step is unknown`)
  }
}

/**
 * Restores a saved game with the rules it was made with, chosen from the given
 * profiles. A save whose rules are not among them is refused, never reinterpreted.
 */
export function restore(raw: unknown, available: RulesProfile | readonly RulesProfile[], options?: { copyRules: boolean }): Session {
  let owned = false
  if (typeof raw === 'string') { if (raw.length > MAX_SAVE_BYTES) throw new SaveError('too-large', 'Saved game is too large.'); try { raw = JSON.parse(raw); owned = true } catch { throw new SaveError('not-a-save', 'Saved game is not readable.') } }
  // Integrity is checked under the format the save was written in, after migrating its shape.
  const written = isObject(raw) && Number.isInteger(raw.version) ? raw.version as number : SAVE_VERSION
  const envelope = migrate(raw)
  const match = selectProfile(available, envelope.rules)
  const rules = match && options?.copyRules ? structuredClone(match) : match
  if (!rules) throw new SaveError('incompatible-rules', `This save uses rules ${String(envelope.rules?.id)} ${String(envelope.rules?.version)}, which this build does not provide.`)
  check(isObject(envelope.content) && str(envelope.content.id) && str(envelope.content.digest, 128), 'content identity is missing')
  const state = decodeState(envelope, rules, owned)
  check(int(envelope.tick, 0, 1e9) && envelope.tick === state.tick, 'envelope tick does not match state tick')
  if (written === 1) {
    if (checksumV1(state) !== envelope.checksum) throw damaged('checksum does not match')
    return openSession(rules, state, { id: envelope.content.id, digest: envelope.content.digest }, { rulesIdentity: envelope.rules })
  }
  if (written === 2) {
    if (checksumV2(state) !== envelope.checksum) throw damaged('checksum does not match')
    return openSession(rules, state, { id: envelope.content.id, digest: envelope.content.digest }, { rulesIdentity: envelope.rules })
  }
  const verified = fullChecksumWithDigest(state)
  if (verified.checksum !== envelope.checksum) throw damaged('checksum does not match')
  return openSession(rules, state, { id: envelope.content.id, digest: envelope.content.digest }, { rulesIdentity: envelope.rules, digest: verified.digest })
}
