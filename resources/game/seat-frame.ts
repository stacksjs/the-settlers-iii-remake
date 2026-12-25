import type { Building, CommandResult, Donkey, Eye, GameEvent, Job, Player, PlayerSettings, Projectile, Settler, Ship, SiegeEngine, Stack, State, WorldMemory } from './engine/state'
import type { BuildingRule, ProfessionRule, RulesProfile } from './engine/rules'
import type { Session } from './engine'
import type { Context } from './engine/context'
import { rulesFor } from './engine/catalog'
import { markFootprint, tileOf } from './engine/context'
import { createDigest, fullChecksum } from './engine/digest'
import { sha256 } from './engine/hash'
import { seedRandom } from './engine/random'
import { placementError, view } from './engine/session'

/** The server replaces changed groups in full. A missing entity in a
 * replacement disappears immediately, including when it moves into fog. */
export interface SeatLayers {
  world: {
    width: number, height: number, duel: 1 | 2 | null, rules: Session['identity']['rules']
    players: Pick<Player, 'name' | 'civilization'>[]
  }
  land: number[][]
  objects: [number, number, number, number][]
  self: Pick<Player, 'settings' | 'religion' | 'signs'> & { memory?: Pick<WorldMemory, 'buildings' | 'stacks' | 'signs'> }
  settlers: Settler[]
  buildings: Building[]
  stacks: Stack[]
  jobs: Job[]
  vehicles: { ships: Ship[], siege: SiegeEngine[], donkeys: Donkey[] }
  effects: { projectiles: Projectile[], eyes: Eye[] }
  events: GameEvent[]
  results: (CommandResult & { building?: number })[]
  politics: Pick<State, 'diplomacy' | 'diplomacyOffers' | 'mission'>
}
export type Parts = Record<keyof SeatLayers, string>
export interface SeatPacket {
  n: number
  tick: number
  player: number
  base: number | null
  checksum: string
  parts: Partial<Parts>
}
const layers = ['world', 'land', 'objects', 'self', 'settlers', 'buildings', 'stacks', 'jobs', 'vehicles', 'effects', 'events', 'results', 'politics'] as const

interface RuleCache {
  building: Map<string, BuildingRule>
  profession: Map<string, ProfessionRule>
  objectIndex: Map<string, number>
  goodIndex: Map<string, number>
  defaultSettings: PlayerSettings
}
const ruleCaches = new WeakMap<RulesProfile, RuleCache>()
function getRuleCache(rules: RulesProfile): RuleCache {
  let cached = ruleCaches.get(rules)
  if (!cached) {
    const toolWeights: Record<string, number> = {}
    for (let i = 0; i < rules.tools.length; i++) toolWeights[rules.tools[i]!] = 1
    cached = {
      building: new Map(rules.buildings.map(b => [b.id, b])),
      profession: new Map(rules.professions.map(p => [p.id, p])),
      objectIndex: new Map(rules.objects.map((o, i) => [o.id, i + 1])),
      goodIndex: new Map(rules.goods.map((g, i) => [g, i + 1])),
      defaultSettings: {
        carrierRatio: rules.population.carrierRatio,
        builderLimit: rules.population.builderLimit,
        diggerLimit: rules.population.diggerLimit,
        transportPriority: [...rules.goods],
        toolWeights,
        urgentTools: [],
        stored: [],
      },
    }
    ruleCaches.set(rules, cached)
  }
  return cached
}

interface ZeroBuffers {
  size: number
  u8: Uint8Array
  u16: Uint16Array
  u32: Uint32Array
  emptyMemory: WorldMemory
}
function createZeroBuffers(size: number): ZeroBuffers {
  const u8 = new Uint8Array(size), u16 = new Uint16Array(size), u32 = new Uint32Array(size)
  return {
    size, u8, u16, u32,
    emptyMemory: { terrain: u8, elevation: u8, object: u8, amount: u16, age: u32, buildings: [], stacks: [], signs: [] },
  }
}

export function frameChecksum(player: number, n: number, tick: number, parts: Parts): string {
  return sha256([player, n, tick, ...layers.map(key => parts[key])].join('\n'))
}

export function encodeFrame(data: SeatLayers, player: number, n: number, tick: number, previous?: SeatPacket) {
  const parts = {} as Parts
  const changed: Partial<Parts> = {}
  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i]!
    const encoded = JSON.stringify(data[layer])
    parts[layer] = encoded
    if (previous?.parts[layer] !== encoded) changed[layer] = encoded
  }
  const full: SeatPacket = { player, n, tick, base: null, parts, checksum: frameChecksum(player, n, tick, parts) }
  const delta = previous && previous.n + 1 === n ? { ...full, base: previous.n, parts: changed } : full
  return { full, delta }
}

interface DecodedLand {
  visible: Uint8Array
  explored: Uint8Array
  owner: Uint8Array
  elevation: Uint8Array
  terrain: Uint8Array
  memElevation?: Uint8Array
  memTerrain?: Uint8Array
}

function decodeLand(size: number, strips: number[][], hasMemory: boolean): DecodedLand {
  const visible = new Uint8Array(size)
  const explored = new Uint8Array(size)
  const owner = new Uint8Array(size)
  const elevation = new Uint8Array(size)
  const terrain = new Uint8Array(size)
  const memElevation = hasMemory ? new Uint8Array(size) : undefined
  const memTerrain = hasMemory ? new Uint8Array(size) : undefined
  let end = 0
  for (let s = 0; s < strips.length; s++) {
    const strip = strips[s]!
    let t = strip[0]!
    if (!Number.isInteger(t) || t < end || strip.length < 2 || t + strip.length - 1 > size) throw new Error('Invalid map strip.')
    for (let i = 1; i < strip.length; i++, t++) {
      const cell = strip[i]!
      const vis = cell >>> 24
      const elev = (cell >>> 8) & 255
      const terr = cell & 255
      visible[t] = vis
      explored[t] = 1
      owner[t] = (cell >>> 16) & 255
      elevation[t] = elev
      terrain[t] = terr
      if (!vis && memElevation && memTerrain) {
        memElevation[t] = elev
        memTerrain[t] = terr
      }
    }
    end = t
  }
  return { visible, explored, owner, elevation, terrain, memElevation, memTerrain }
}

/** Hydrate the shared inspection, placement and drawing APIs on a seat's
 * observations only. No local tick, replay log or unpublished map is needed. */
function presentation(
  rules: RulesProfile,
  data: SeatLayers,
  player: number,
  tick: number,
  zeros: ZeroBuffers,
  cachedLand?: DecodedLand,
): { session: Session, land: DecodedLand } {
  const { world, self, vehicles, effects, politics } = data
  const { width, height } = world
  const size = width * height
  const rc = getRuleCache(rules)
  const hasMemory = !!rules.worldMemory
  const land = cachedLand ?? decodeLand(size, data.land, hasMemory)
  const objKind = new Uint8Array(size)
  const objAmount = new Uint16Array(size)
  const objSince = new Uint32Array(size)
  const memObj = hasMemory ? new Uint8Array(size) : undefined
  const memAmt = hasMemory ? new Uint16Array(size) : undefined
  const memAge = hasMemory ? new Uint32Array(size) : undefined
  const exp = land.explored, vis = land.visible
  for (let i = 0; i < data.objects.length; i++) {
    const entry = data.objects[i]!
    const t = entry[0]
    if (!exp[t]) throw new Error('Unknown map object.')
    const kind = entry[1], amount = entry[2], age = entry[3]
    objKind[t] = kind
    objAmount[t] = amount
    objSince[t] = tick - age
    if (!vis[t] && memObj && memAmt && memAge) {
      memObj[t] = kind
      memAmt[t] = amount
      memAge[t] = age
    }
  }
  const players: Player[] = new Array(world.players.length)
  for (let i = 0; i < world.players.length; i++) {
    const p = world.players[i]!
    if (i === player - 1) {
      players[i] = {
        id: i + 1, name: p.name, civilization: p.civilization, controller: 'human',
        settings: self.settings, religion: self.religion, signs: self.signs, craftCursor: 0,
        explored: land.explored, visible: land.visible,
        ...(hasMemory ? {
          memory: {
            terrain: land.memTerrain!, elevation: land.memElevation!,
            object: memObj!, amount: memAmt!, age: memAge!,
            buildings: self.memory?.buildings ?? [], stacks: self.memory?.stacks ?? [], signs: self.memory?.signs ?? [],
          },
        } : {}),
      }
    }
    else {
      players[i] = {
        id: i + 1, name: p.name, civilization: p.civilization, controller: 'human',
        settings: rc.defaultSettings, signs: [], craftCursor: 0,
        explored: zeros.u8, visible: zeros.u8,
        ...(hasMemory ? { memory: zeros.emptyMemory } : {}),
      }
    }
  }
  const settlers = new Map<number, Settler>()
  for (let i = 0; i < data.settlers.length; i++) { const item = data.settlers[i]!; settlers.set(item.id, item) }
  const buildings = new Map<number, Building>()
  for (let i = 0; i < data.buildings.length; i++) { const item = data.buildings[i]!; buildings.set(item.id, item) }
  const stacks = new Map<number, Stack>()
  for (let i = 0; i < data.stacks.length; i++) { const item = data.stacks[i]!; stacks.set(item.id, item) }
  const jobs = new Map<number, Job>()
  for (let i = 0; i < data.jobs.length; i++) { const item = data.jobs[i]!; jobs.set(item.id, item) }

  const state: State = {
    schema: 1, tick, random: seedRandom(0), nextId: 1, navigation: tick,
    map: {
      width, height,
      owner: land.owner, terrain: land.terrain, elevation: land.elevation,
      resource: zeros.u8, resourceAmount: zeros.u16,
      object: objKind, objectAmount: objAmount, objectSince: objSince,
    },
    players, settlers, buildings, stacks, jobs,
    claims: new Map(), growth: [], cooldowns: new Map(), ledger: {},
    events: data.events, results: data.results, pending: [],
    mission: politics.mission,
    ...(politics.diplomacy ? { diplomacy: politics.diplomacy } : {}),
    ...(politics.diplomacyOffers ? { diplomacyOffers: politics.diplomacyOffers } : {}),
    ships: vehicles.ships, siege: vehicles.siege, donkeys: vehicles.donkeys,
    projectiles: effects.projectiles, eyes: effects.eyes,
  }
  const context: Context = {
    rules, state, digest: createDigest(width, height),
    index: {
      buildingAt: new Int32Array(size), protectedAt: new Int32Array(size), settlerAt: new Int32Array(size),
      groundStackAt: new Int32Array(size), doorAt: new Uint8Array(size), buildingStacks: new Map(),
    },
    building: rc.building, profession: rc.profession,
    terrain: rules.terrain, objects: rules.objects, objectIndex: rc.objectIndex, goodIndex: rc.goodIndex,
  }
  for (let i = 0; i < data.buildings.length; i++) markFootprint(context, data.buildings[i]!, data.buildings[i]!.id)
  for (let i = 0; i < data.settlers.length; i++) {
    const s = data.settlers[i]!
    if (s.holding) context.index.settlerAt[tileOf(context, s)] = s.id
  }
  for (let i = 0; i < data.stacks.length; i++) {
    const s = data.stacks[i]!
    if (s.role === 'ground') context.index.groundStackAt[s.tile] = s.id
    if (s.building) {
      let list = context.index.buildingStacks.get(s.building)
      if (!list) { list = []; context.index.buildingStacks.set(s.building, list) }
      list.push(s)
    }
  }
  const readOnly = (): never => { throw new Error('Only the match server can advance an online game.') }
  let disposed = false
  function check(seat: number) {
    if (disposed || seat !== player) throw new Error('This seat view is unavailable.')
  }
  return {
    land,
    session: {
      rules, state, context, skipped: {},
      identity: { rules: world.rules, content: { id: world.duel ? `duel-${width}-v${world.duel}` : 'generated', digest: 'seat-view' } },
      advance: readOnly, enqueue: readOnly,
      placement(seat, type, x, y) { check(seat); return placementError(context, seat, type, x, y) },
      view(seat) { check(seat); return view(context, seat) },
      checksum() { check(player); return fullChecksum(state) },
      dispose() { disposed = true },
    },
  }
}

export class SeatReader {
  private zeros?: ZeroBuffers
  private previous?: {
    n: number, tick: number, parts: Parts, rules: RulesProfile
    data: Omit<SeatLayers, 'land' | 'settlers'>
    land: DecodedLand
  }
  constructor(private readonly player: number) {}

  open(raw: unknown): Session {
    const packet = raw as SeatPacket
    const prev = this.previous
    if (packet?.player !== this.player || !Number.isSafeInteger(packet.n) || packet.n < 0 || !Number.isSafeInteger(packet.tick) || packet.tick < 0)
      throw new Error('Invalid player frame.')
    if (packet.base !== null && (!prev || packet.base !== prev.n || packet.n !== prev.n + 1 || packet.tick <= prev.tick))
      throw new Error('Missed a player frame.')
    const parts = { ...(packet.base === null ? {} : prev!.parts), ...packet.parts } as Parts
    if (!layers.every(key => typeof parts[key] === 'string') || frameChecksum(this.player, packet.n, packet.tick, parts) !== packet.checksum)
      throw new Error('Player frame checksum mismatch.')
    const sameWorld = !!prev && prev.parts.world === parts.world
    const sameLand = sameWorld && prev.parts.land === parts.land
    const world = sameWorld ? prev.data.world : JSON.parse(parts.world) as SeatLayers['world']
    if (!Number.isSafeInteger(world.width) || !Number.isSafeInteger(world.height) || world.width < 1 || world.height < 1 || world.width * world.height > 1024 * 1024)
      throw new Error('Invalid match map size.')
    const rules = sameWorld ? prev.rules : rulesFor(world.rules)
    if (!rules) throw new Error('This browser needs the same game rules as the match server.')
    const size = world.width * world.height
    if (!this.zeros || this.zeros.size !== size) this.zeros = createZeroBuffers(size)
    const parse = <K extends keyof Omit<SeatLayers, 'world' | 'land' | 'settlers'>>(key: K): SeatLayers[K] =>
      (prev && prev.parts[key] === parts[key] ? prev.data[key] : JSON.parse(parts[key])) as SeatLayers[K]
    const cachedData: Omit<SeatLayers, 'land' | 'settlers'> = {
      world,
      objects: parse('objects'),
      self: parse('self'),
      buildings: parse('buildings'),
      stacks: parse('stacks'),
      jobs: parse('jobs'),
      vehicles: parse('vehicles'),
      effects: parse('effects'),
      events: parse('events'),
      results: parse('results'),
      politics: parse('politics'),
    }
    const data: SeatLayers = {
      ...cachedData,
      land: sameLand ? [] : JSON.parse(parts.land) as SeatLayers['land'],
      settlers: JSON.parse(parts.settlers) as SeatLayers['settlers'],
    }
    const { session, land } = presentation(rules, data, this.player, packet.tick, this.zeros, sameLand ? prev.land : undefined)
    this.previous = { n: packet.n, tick: packet.tick, parts, rules, data: cachedData, land }
    return session
  }
}
