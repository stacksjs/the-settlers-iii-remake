import type { Building, CommandResult, Donkey, Eye, GameEvent, Job, Player, Projectile, Settler, Ship, SiegeEngine, Stack, State, WorldMemory } from './engine/state'
import type { Session, RulesProfile } from './engine'
import { rulesFor } from './engine/catalog'
import { createState, placementError, view } from './engine/session'
import { createContext } from './engine/context'
import { fullChecksum } from './engine/digest'
import { sha256 } from './engine/hash'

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

export function frameChecksum(player: number, n: number, tick: number, parts: Parts): string {
  return sha256([player, n, tick, ...layers.map(key => parts[key])].join('\n'))
}

export function encodeFrame(data: SeatLayers, player: number, n: number, tick: number, previous?: SeatPacket) {
  const parts = {} as Parts
  const changed: Partial<Parts> = {}
  for (const layer of layers) {
    parts[layer] = JSON.stringify(data[layer])
    if (previous?.parts[layer] !== parts[layer]) changed[layer] = parts[layer]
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
function presentation(rules: RulesProfile, data: SeatLayers, player: number, tick: number, cachedLand?: DecodedLand): { session: Session, land: DecodedLand } {
  const { world, self, vehicles, effects, politics } = data
  const { width, height } = world
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || width * height > 1024 * 1024)
    throw new Error('Invalid match map size.')
  const size = width * height
  const blank = new Uint8Array(size)
  const state = createState({
    rules, seed: 0, players: world.players.map(p => ({ ...p, start: { x: 0, y: 0 } })),
    map: {
      width, height, owner: blank, terrain: blank, elevation: blank, resource: blank, resourceAmount: new Uint16Array(size),
      object: blank, objectAmount: new Uint16Array(size), objectSince: new Uint32Array(size),
    },
  })
  const viewer = state.players[player - 1]!
  const { map } = state
  viewer.settings = self.settings
  viewer.religion = self.religion
  viewer.signs = self.signs
  if (viewer.memory && self.memory) Object.assign(viewer.memory, self.memory)
  const land = cachedLand ?? decodeLand(size, data.land, !!viewer.memory)
  viewer.visible.set(land.visible)
  viewer.explored.set(land.explored)
  map.owner.set(land.owner)
  map.elevation.set(land.elevation)
  map.terrain.set(land.terrain)
  if (viewer.memory && land.memElevation && land.memTerrain) {
    viewer.memory.elevation.set(land.memElevation)
    viewer.memory.terrain.set(land.memTerrain)
  }
  const exp = viewer.explored, vis = viewer.visible, mem = viewer.memory
  for (let i = 0; i < data.objects.length; i++) {
    const [t, kind, amount, age] = data.objects[i]!
    if (!exp[t]) throw new Error('Unknown map object.')
    map.object[t] = kind
    map.objectAmount[t] = amount
    map.objectSince[t] = tick - age
    if (!vis[t] && mem) {
      mem.object[t] = kind
      mem.amount[t] = amount
      mem.age[t] = age
    }
  }
  for (const item of data.settlers) state.settlers.set(item.id, item)
  for (const item of data.buildings) state.buildings.set(item.id, item)
  for (const item of data.stacks) state.stacks.set(item.id, item)
  for (const item of data.jobs) state.jobs.set(item.id, item)
  Object.assign(state, { tick, navigation: tick, events: data.events, results: data.results }, vehicles, effects, politics)
  // Keep the query surface without opening a second simulation or hashing the
  // entire rules profile again. SeatReader verified its identity on entry.
  const context = createContext(rules, state)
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
  private previous?: {
    n: number, tick: number, parts: Parts, rules: RulesProfile
    world: SeatLayers['world'], objects: SeatLayers['objects'], land: DecodedLand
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
    const sameObjects = !!prev && prev.parts.objects === parts.objects
    const world = sameWorld ? prev.world : JSON.parse(parts.world) as SeatLayers['world']
    const rules = sameWorld ? prev.rules : rulesFor(world.rules)
    if (!rules) throw new Error('This browser needs the same game rules as the match server.')
    const objects = sameObjects ? prev.objects : JSON.parse(parts.objects) as SeatLayers['objects']
    const data: SeatLayers = {
      world,
      land: sameLand ? [] : JSON.parse(parts.land) as SeatLayers['land'],
      objects,
      self: JSON.parse(parts.self) as SeatLayers['self'],
      settlers: JSON.parse(parts.settlers) as SeatLayers['settlers'],
      buildings: JSON.parse(parts.buildings) as SeatLayers['buildings'],
      stacks: JSON.parse(parts.stacks) as SeatLayers['stacks'],
      jobs: JSON.parse(parts.jobs) as SeatLayers['jobs'],
      vehicles: JSON.parse(parts.vehicles) as SeatLayers['vehicles'],
      effects: JSON.parse(parts.effects) as SeatLayers['effects'],
      events: JSON.parse(parts.events) as SeatLayers['events'],
      results: JSON.parse(parts.results) as SeatLayers['results'],
      politics: JSON.parse(parts.politics) as SeatLayers['politics'],
    }
    const { session, land } = presentation(rules, data, this.player, packet.tick, sameLand ? prev.land : undefined)
    this.previous = { n: packet.n, tick: packet.tick, parts, rules, world, objects, land }
    return session
  }
}
