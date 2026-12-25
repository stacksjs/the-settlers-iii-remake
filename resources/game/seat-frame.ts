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

/** Hydrate the shared inspection, placement and drawing APIs on a seat's
 * observations only. No local tick, replay log or unpublished map is needed. */
function presentation(rules: RulesProfile, data: SeatLayers, player: number, tick: number): Session {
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
  let end = 0
  for (const strip of data.land) {
    let t = strip[0]!
    if (!Number.isInteger(t) || t < end || strip.length < 2 || t + strip.length - 1 > size) throw new Error('Invalid map strip.')
    for (let i = 1; i < strip.length; i++, t++) {
      const cell = strip[i]!
      viewer.visible[t] = cell >>> 24
      viewer.explored[t] = 1
      map.owner[t] = (cell >>> 16) & 255
      map.elevation[t] = (cell >>> 8) & 255
      map.terrain[t] = cell & 255
      if (!viewer.visible[t] && viewer.memory) {
        viewer.memory.elevation[t] = map.elevation[t]!
        viewer.memory.terrain[t] = map.terrain[t]!
      }
    }
    end = t
  }
  for (const [t, kind, amount, age] of data.objects) {
    if (!viewer.explored[t]) throw new Error('Unknown map object.')
    map.object[t] = kind
    map.objectAmount[t] = amount
    map.objectSince[t] = tick - age
    if (!viewer.visible[t] && viewer.memory) {
      viewer.memory.object[t] = kind
      viewer.memory.amount[t] = amount
      viewer.memory.age[t] = age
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
    rules, state, context, skipped: {},
    identity: { rules: world.rules, content: { id: world.duel ? `duel-${width}-v${world.duel}` : 'generated', digest: 'seat-view' } },
    advance: readOnly, enqueue: readOnly,
    placement(seat, type, x, y) { check(seat); return placementError(context, seat, type, x, y) },
    view(seat) { check(seat); return view(context, seat) },
    checksum() { check(player); return fullChecksum(state) },
    dispose() { disposed = true },
  }
}

export class SeatReader {
  private previous?: { n: number, tick: number, parts: Parts, rules: RulesProfile }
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
    const data = Object.fromEntries(layers.map(key => [key, JSON.parse(parts[key])])) as unknown as SeatLayers
    const rules = prev?.parts.world === parts.world ? prev.rules : rulesFor(data.world.rules)
    if (!rules) throw new Error('This browser needs the same game rules as the match server.')
    const result = presentation(rules, data, this.player, packet.tick)
    this.previous = { n: packet.n, tick: packet.tick, parts, rules }
    return result
  }
}
