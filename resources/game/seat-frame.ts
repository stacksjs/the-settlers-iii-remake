import type { Building, CommandResult, Donkey, Eye, GameEvent, Job, Player, PlayerSettings, Projectile, Settler, Ship, SiegeEngine, Stack, State, WorldMemory } from './engine/state'
import type { BuildingRule, ProfessionRule, RulesProfile } from './engine/rules'
import type { Session } from './engine'
import type { Context } from './engine/context'
import { rulesFor } from './engine/catalog'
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
  buildingRecord: Record<string, BuildingRule>
  profession: Map<string, ProfessionRule>
  professionRecord: Record<string, ProfessionRule>
  objectIndex: Map<string, number>
  goodIndex: Map<string, number>
  terrainStepCost: Float64Array
  objectBlocks: Uint8Array
  defaultSettings: PlayerSettings
}
const ruleCaches = new WeakMap<RulesProfile, RuleCache>()
function getRuleCache(rules: RulesProfile): RuleCache {
  let cached = ruleCaches.get(rules)
  if (!cached) {
    const toolWeights: Record<string, number> = {}
    for (let i = 0; i < rules.tools.length; i++) toolWeights[rules.tools[i]!] = 1
    const buildingRecord: Record<string, BuildingRule> = Object.create(null)
    for (let i = 0; i < rules.buildings.length; i++) { const b = rules.buildings[i]!; buildingRecord[b.id] = b }
    const professionRecord: Record<string, ProfessionRule> = Object.create(null)
    for (let i = 0; i < rules.professions.length; i++) { const p = rules.professions[i]!; professionRecord[p.id] = p }
    const ticksPerStep = rules.movement.ticksPerStep
    const terrainStepCost = new Float64Array(rules.terrain.length)
    for (let i = 0; i < rules.terrain.length; i++) {
      const t = rules.terrain[i]!
      terrainStepCost[i] = t.walkable ? ticksPerStep * t.moveCost : 0
    }
    const objectBlocks = new Uint8Array(rules.objects.length + 1)
    for (let i = 0; i < rules.objects.length; i++) objectBlocks[i + 1] = rules.objects[i]!.blocks ? 1 : 0
    cached = {
      building: new Map(rules.buildings.map(b => [b.id, b])),
      buildingRecord,
      profession: new Map(rules.professions.map(p => [p.id, p])),
      professionRecord,
      objectIndex: new Map(rules.objects.map((o, i) => [o.id, i + 1])),
      goodIndex: new Map(rules.goods.map((g, i) => [g, i + 1])),
      terrainStepCost,
      objectBlocks,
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
  settlerAt: Int32Array
  objSincePair: [Uint32Array, Uint32Array]
  objSinceSlot: 0 | 1
  emptyMemory: WorldMemory
}
function createZeroBuffers(size: number): ZeroBuffers {
  const u8 = new Uint8Array(size), u16 = new Uint16Array(size), u32 = new Uint32Array(size)
  return {
    size, u8, u16, u32,
    settlerAt: new Int32Array(size),
    objSincePair: [new Uint32Array(size), new Uint32Array(size)],
    objSinceSlot: 0,
    emptyMemory: { terrain: u8, elevation: u8, object: u8, amount: u16, age: u32, buildings: [], stacks: [], signs: [] },
  }
}

export function frameChecksum(player: number, n: number, tick: number, parts: Parts): string {
  return sha256(
    `${player}\n${n}\n${tick}\n${parts.world}\n${parts.land}\n${parts.objects}\n${parts.self}\n${parts.settlers}\n${parts.buildings}\n${parts.stacks}\n${parts.jobs}\n${parts.vehicles}\n${parts.effects}\n${parts.events}\n${parts.results}\n${parts.politics}`,
  )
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

interface DecodedObjects {
  objKind: Uint8Array
  objAmount: Uint16Array
  memObj?: Uint8Array
  memAmt?: Uint16Array
  memAge?: Uint32Array
}
interface DecodedBuildings {
  map: Map<number, Building>
  buildingAt: Int32Array
  protectedAt: Int32Array
  doorAt: Uint8Array
}
interface DecodedStacks {
  map: Map<number, Stack>
  groundStackAt: Int32Array
  buildingStacks: Map<number, Stack[]>
}

function decodeObjects(size: number, objects: SeatLayers['objects'], land: DecodedLand, hasMemory: boolean): DecodedObjects {
  const objKind = new Uint8Array(size)
  const objAmount = new Uint16Array(size)
  const memObj = hasMemory ? new Uint8Array(size) : undefined
  const memAmt = hasMemory ? new Uint16Array(size) : undefined
  const memAge = hasMemory ? new Uint32Array(size) : undefined
  const exp = land.explored, vis = land.visible
  for (let i = 0; i < objects.length; i++) {
    const entry = objects[i]!
    const t = entry[0]
    if (!exp[t]) throw new Error('Unknown map object.')
    const kind = entry[1], amount = entry[2], age = entry[3]
    objKind[t] = kind
    objAmount[t] = amount
    if (!vis[t] && memObj && memAmt && memAge) {
      memObj[t] = kind
      memAmt[t] = amount
      memAge[t] = age
    }
  }
  return { objKind, objAmount, memObj, memAmt, memAge }
}

function decodeBuildings(
  width: number, height: number, size: number,
  buildings: Building[], rc: RuleCache,
): DecodedBuildings {
  const map = new Map<number, Building>()
  const buildingAt = new Int32Array(size)
  const protectedAt = new Int32Array(size)
  const doorAt = new Uint8Array(size)
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!
    map.set(b.id, b)
    const rule = rc.building.get(b.type)!
    for (let j = 0; j < rule.footprint.length; j++) {
      const off = rule.footprint[j]!
      buildingAt[(b.y + off[1]) * width + b.x + off[0]] = b.id
    }
    for (let j = 0; j < rule.protected.length; j++) {
      const off = rule.protected[j]!
      const x = b.x + off[0], y = b.y + off[1]
      if (x >= 0 && y >= 0 && x < width && y < height) {
        const tile = y * width + x
        protectedAt[tile] = protectedAt[tile]! + 1
      }
    }
    const dx = b.x + rule.door[0], dy = b.y + rule.door[1]
    if (dx >= 0 && dy >= 0 && dx < width && dy < height) {
      const tile = dy * width + dx
      protectedAt[tile] = protectedAt[tile]! + 1
      doorAt[tile] = doorAt[tile]! + 1
    }
  }
  return { map, buildingAt, protectedAt, doorAt }
}

function decodeStacks(size: number, stacks: Stack[]): DecodedStacks {
  const map = new Map<number, Stack>()
  const groundStackAt = new Int32Array(size)
  const buildingStacks = new Map<number, Stack[]>()
  for (let i = 0; i < stacks.length; i++) {
    const s = stacks[i]!
    map.set(s.id, s)
    if (s.role === 'ground') groundStackAt[s.tile] = s.id
    if (s.building) {
      let list = buildingStacks.get(s.building)
      if (!list) { list = []; buildingStacks.set(s.building, list) }
      list.push(s)
    }
  }
  return { map, groundStackAt, buildingStacks }
}

/** Hydrate the shared inspection, placement and drawing APIs on a seat's
 * observations only. No local tick, replay log or unpublished map is needed. */
function presentation(
  rules: RulesProfile,
  data: SeatLayers,
  player: number,
  tick: number,
  navigation: number,
  zeros: ZeroBuffers,
  cached?: {
    land?: DecodedLand
    objects?: DecodedObjects
    buildings?: DecodedBuildings
    stacks?: DecodedStacks
    jobs?: Map<number, Job>
  },
): {
  session: Session
  land: DecodedLand
  objects: DecodedObjects
  buildings: DecodedBuildings
  stacks: DecodedStacks
  jobs: Map<number, Job>
} {
  const { world, self, vehicles, effects, politics } = data
  const { width, height } = world
  const size = width * height
  const rc = getRuleCache(rules)
  const hasMemory = !!rules.worldMemory
  const land = cached?.land ?? decodeLand(size, data.land, hasMemory)
  const objects = cached?.objects ?? decodeObjects(size, data.objects, land, hasMemory)
  const slot = zeros.objSinceSlot
  zeros.objSinceSlot = slot === 0 ? 1 : 0
  const objSince = zeros.objSincePair[slot]
  objSince.fill(0)
  for (let i = 0; i < data.objects.length; i++) {
    const entry = data.objects[i]!
    objSince[entry[0]] = tick - entry[3]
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
            object: objects.memObj!, amount: objects.memAmt!, age: objects.memAge!,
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
  const settlerAt = zeros.settlerAt
  settlerAt.fill(0)
  for (let i = 0; i < data.settlers.length; i++) {
    const s = data.settlers[i]!
    settlers.set(s.id, s)
    if (s.holding) settlerAt[s.y * width + s.x] = s.id
  }
  const buildings = cached?.buildings ?? decodeBuildings(width, height, size, data.buildings, rc)
  const stacks = cached?.stacks ?? decodeStacks(size, data.stacks)
  let jobs = cached?.jobs
  if (!jobs) {
    jobs = new Map<number, Job>()
    for (let i = 0; i < data.jobs.length; i++) { const item = data.jobs[i]!; jobs.set(item.id, item) }
  }

  const state: State = {
    schema: 1, tick, random: seedRandom(0), nextId: 1, navigation,
    map: {
      width, height,
      owner: land.owner, terrain: land.terrain, elevation: land.elevation,
      resource: zeros.u8, resourceAmount: zeros.u16,
      object: objects.objKind, objectAmount: objects.objAmount, objectSince: objSince,
    },
    players, settlers, buildings: buildings.map, stacks: stacks.map, jobs,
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
      buildingAt: buildings.buildingAt, protectedAt: buildings.protectedAt, settlerAt,
      groundStackAt: stacks.groundStackAt, doorAt: buildings.doorAt, buildingStacks: stacks.buildingStacks,
      unheldSettlers: new Set(),
    },
    building: rc.building, buildingRecord: rc.buildingRecord, profession: rc.profession, professionRecord: rc.professionRecord,
    terrain: rules.terrain, objects: rules.objects, objectIndex: rc.objectIndex, goodIndex: rc.goodIndex,
    terrainStepCost: rc.terrainStepCost, objectBlocks: rc.objectBlocks,
  }
  const readOnly = (): never => { throw new Error('Only the match server can advance an online game.') }
  let disposed = false
  function check(seat: number) {
    if (disposed || seat !== player) throw new Error('This seat view is unavailable.')
  }
  return {
    land, objects, buildings, stacks, jobs,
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
    n: number, tick: number, navigation: number, parts: Parts, rules: RulesProfile
    data: Omit<SeatLayers, 'land' | 'settlers'>
    land: DecodedLand
    objects: DecodedObjects
    buildings: DecodedBuildings
    stacks: DecodedStacks
    jobs: Map<number, Job>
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
    for (let i = 0; i < layers.length; i++) {
      if (typeof parts[layers[i]!] !== 'string') throw new Error('Player frame checksum mismatch.')
    }
    if (frameChecksum(this.player, packet.n, packet.tick, parts) !== packet.checksum)
      throw new Error('Player frame checksum mismatch.')
    const sameWorld = !!prev && prev.parts.world === parts.world
    const sameLand = sameWorld && prev.parts.land === parts.land
    const sameObjects = sameLand && prev.parts.objects === parts.objects
    const sameBuildings = sameWorld && prev.parts.buildings === parts.buildings
    const sameStacks = sameWorld && prev.parts.stacks === parts.stacks
    const sameJobs = sameWorld && prev.parts.jobs === parts.jobs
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
    const navigation = !prev ? 1 : (sameLand && sameBuildings && sameObjects ? prev.navigation : prev.navigation + 1)
    const hydrated = presentation(rules, data, this.player, packet.tick, navigation, this.zeros, {
      land: sameLand ? prev.land : undefined,
      objects: sameObjects ? prev.objects : undefined,
      buildings: sameBuildings ? prev.buildings : undefined,
      stacks: sameStacks ? prev.stacks : undefined,
      jobs: sameJobs ? prev.jobs : undefined,
    })
    this.previous = {
      n: packet.n, tick: packet.tick, navigation, parts, rules, data: cachedData,
      land: hydrated.land, objects: hydrated.objects, buildings: hydrated.buildings,
      stacks: hydrated.stacks, jobs: hydrated.jobs,
    }
    return hydrated.session
  }
}
