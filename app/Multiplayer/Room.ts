import type { Command, Session } from '../../resources/game/engine'
import type { Race } from '../../resources/game/engine/faction-names'
import type { SkirmishResources, SkirmishSize, SkirmishTemplate, SkirmishVictory } from '../../resources/game/skirmish-generator'
import { PUBLISHED_RULES, restore, ROMAN_ENGINEERING, rulesIdentity, save } from '../../resources/game/engine'
import { duelSession, playableDuelSeed } from '../../resources/game/duel'
import { createSkirmishSession, profileForCivilization } from '../../resources/game/skirmish-generator'

/** Simulation ticks per broadcast turn: a quarter of a second at the rules' 20 ticks a second. */
export const TURN_TICKS = 5
/** Orders one player may queue in a single turn. The rest are refused, so one tab cannot flood the room. */
export const MAX_ORDERS_PER_TURN = 24
const MAX_FIELD_BYTES = 2048
const RESERVED = new Set(['tick', 'player', 'seq', 'type', '__proto__', 'constructor', 'prototype'])
const TYPE = /^[a-z][a-z0-9-]{0,31}$/

export interface Seat { userId: number, name: string, player: number, civilization?: Race, team?: number }
export interface RoomOptions {
  maxPlayers?: 2 | 3 | 4
  template?: SkirmishTemplate
  size?: SkirmishSize
  resources?: SkirmishResources
  victory?: SkirmishVictory
  civilization?: Race
  team?: number
  rulesDigest?: string
}
export interface JoinOptions {
  civilization?: Race
  team?: number
  rulesDigest?: string
}
export interface Turn {
  /** Consecutive from 1. A client that misses one asks for a snapshot. */
  n: number
  /** Tick the turn starts at: its commands execute here, then the turn runs `ticks` ticks. */
  from: number
  ticks: number
  commands: Command[]
  /** State checksum once the turn has run. Every client compares its own against it. */
  checksum: string
}
export type RoomStatus = 'lobby' | 'running' | 'paused' | 'over'
export type Outcome = 'playing' | 'won' | 'lost'

export interface NetworkSaveEnvelope {
  version: 1
  code: string
  seed: number
  turn: number
  seats: Seat[]
  next: Record<string, number>
  envelope: unknown
}

export type ReconnectPayload =
  | { mode: 'turns', turns: Turn[], currentTurn: number, status: RoomStatus }
  | { mode: 'snapshot', snapshot: { turn: number, tick: number, seed: number, envelope: unknown }, status: RoomStatus }

interface Order { player: number, type: string, fields: Record<string, unknown> }

/**
 * One online match. The room owns the authoritative simulation: players send
 * orders, the room stamps their tick, player and sequence, validates them with
 * the engine, advances the world and publishes each turn. Clients replay the
 * same turns on their own copy of the simulation and compare checksums, so a
 * client that falls out of step is detected and handed a fresh snapshot.
 *
 * The room knows nothing about transport; `Rooms` and the actions publish its
 * turns through Stacks realtime.
 */
export class Room {
  readonly seats: Seat[] = []
  readonly maxPlayers: number
  readonly options: RoomOptions
  readonly negotiatedRules: ReturnType<typeof rulesIdentity>
  status: RoomStatus = 'lobby'
  seed = 0
  private session: Session | null = null
  private pending: Order[] = []
  private counts = new Map<number, number>()
  private next = new Map<number, number>()
  private history: Turn[] = []
  private disconnected = new Set<number>()
  private n = 0
  touched = Date.now()

  constructor(readonly code: string, host: { id: number, name: string }, seed: number, options: RoomOptions = {}) {
    this.seed = playableDuelSeed(seed)
    this.options = { ...options }
    this.maxPlayers = options.maxPlayers && [2, 3, 4].includes(options.maxPlayers) ? options.maxPlayers : 2
    const hostCiv: Race = options.civilization ?? 'roman'
    this.negotiatedRules = rulesIdentity(options.civilization ? profileForCivilization(hostCiv) : ROMAN_ENGINEERING)
    if (options.rulesDigest && options.rulesDigest !== this.negotiatedRules.digest) {
      throw new RoomError('Client rules version does not match the server rules.', 409)
    }
    this.seats.push({ userId: host.id, name: host.name, player: 1, civilization: hostCiv, team: options.team ?? 1 })
  }

  get host(): Seat { return this.seats[0]! }
  get turn(): number { return this.n }
  get tick(): number { return this.session?.state.tick ?? 0 }
  seatOf(userId: number): Seat | undefined { return this.seats.find(seat => seat.userId === userId) }

  /** Takes the next free seat. Joining twice is the same seat, so a reload does not fail. */
  join(user: { id: number, name: string }, options: JoinOptions = {}): Seat {
    if (options.rulesDigest && options.rulesDigest !== this.negotiatedRules.digest) {
      throw new RoomError('Client rules version does not match this match.', 409)
    }
    const existing = this.seatOf(user.id)
    if (existing) return existing
    if (this.status !== 'lobby') throw new RoomError('The match has already started.', 409)
    if (this.seats.length >= this.maxPlayers) throw new RoomError('This room is full.', 409)
    const player = this.seats.length + 1
    const seat: Seat = { userId: user.id, name: user.name, player, civilization: options.civilization ?? 'roman', team: options.team ?? player }
    this.seats.push(seat)
    this.touched = Date.now()
    return seat
  }

  leave(userId: number): void {
    if (this.status !== 'lobby') return
    const at = this.seats.findIndex(seat => seat.userId === userId)
    if (at < 0 || at === 0) return
    this.seats.splice(at, 1)
    this.seats.forEach((seat, index) => { seat.player = index + 1 })
  }

  start(userId: number): void {
    if (userId !== this.host.userId) throw new RoomError('Only the host can start the match.', 403)
    if (this.status !== 'lobby') throw new RoomError('The match has already started.', 409)
    if (this.seats.length < 2) throw new RoomError('Wait for the second player to join.', 409)
    const customSkirmish = this.seats.length > 2
      || !!this.options.template
      || !!this.options.size
      || !!this.options.resources
      || !!this.options.victory
      || this.seats.some(s => (s.civilization ?? 'roman') !== 'roman')
    if (customSkirmish) {
      const teams = new Set(this.seats.map((s, idx) => s.team ?? idx + 1))
      if (teams.size < 2) throw new RoomError('Match requires at least two opposing teams.', 409)
      this.session = createSkirmishSession({
        seed: this.seed,
        template: this.options.template ?? 'continent',
        size: this.options.size ?? 'small',
        resources: this.options.resources ?? 'medium',
        victory: this.options.victory ?? 'elimination',
        players: this.seats.map((s, idx) => ({
          name: s.name,
          civilization: s.civilization ?? 'roman',
          controller: 'human' as const,
          team: s.team ?? idx + 1,
        })),
      })
    }
    else {
      this.session = duelSession(this.seed)
    }
    this.status = 'running'
    this.touched = Date.now()
  }

  /** Queues an order from a seated player. The seat, not the request, decides whose order it is. */
  submit(userId: number, type: unknown, fields: unknown): void {
    const seat = this.seatOf(userId)
    if (!seat) throw new RoomError('You are not in this match.', 403)
    if (this.status !== 'running') throw new RoomError('The match is not running.', 409)
    if (typeof type !== 'string' || !TYPE.test(type)) throw new RoomError('That order is not valid.', 422)
    const extra = fields && typeof fields === 'object' && !Array.isArray(fields) ? fields as Record<string, unknown> : {}
    let encoded: string
    try { encoded = JSON.stringify(extra) }
    catch { throw new RoomError('That order is not valid.', 422) }
    if (!encoded || encoded.length > MAX_FIELD_BYTES) throw new RoomError('That order is too large.', 413)
    const clean: Record<string, unknown> = Object.create(null)
    for (const [key, value] of Object.entries(JSON.parse(encoded) as Record<string, unknown>)) if (!RESERVED.has(key)) clean[key] = value
    const used = this.counts.get(seat.player) ?? 0
    if (used >= MAX_ORDERS_PER_TURN) throw new RoomError('Too many orders at once. Wait a moment.', 429)
    this.counts.set(seat.player, used + 1)
    this.pending.push({ player: seat.player, type, fields: clean })
    this.touched = Date.now()
  }

  /** Runs one turn: stamp and validate the queued orders, advance the world, report the result. */
  step(): Turn {
    const session = this.session
    if (!session || this.status !== 'running') throw new RoomError('The match is not running.', 409)
    const from = session.state.tick, commands: Command[] = []
    for (const order of this.pending) {
      const seq = this.next.get(order.player) ?? 0
      const command = { ...order.fields, tick: from, player: order.player, seq, type: order.type } as Command
      this.next.set(order.player, seq + 1)
      // A refused order is dropped here, and consumes its sequence number so every client counts alike.
      if (!session.enqueue(command)) commands.push(command)
    }
    this.pending = []
    this.counts.clear()
    session.advance(TURN_TICKS)
    const turn: Turn = { n: ++this.n, from, ticks: TURN_TICKS, commands, checksum: session.checksum() }
    this.history.push(turn)
    if (this.history.length > 240) this.history.shift()
    this.touched = Date.now()
    if (this.decided()) this.status = 'over'
    return turn
  }

  /**
   * Whether the match is settled: somebody has won, or fewer than two teams
   * still have a player in it. One player's defeat does not end a match that
   * other teams are still contesting.
   */
  decided(): boolean {
    if (this.seats.some(seat => this.outcomeOf(seat.player) === 'won')) return true
    return new Set(this.seats.filter(seat => this.outcomeOf(seat.player) === 'playing').map(seat => seat.team ?? seat.player)).size < 2
  }

  /** Ends a pause without the players who are still away. They keep their seats and can reconnect later. */
  endPause(): boolean {
    if (this.status !== 'paused') return false
    this.disconnected.clear()
    this.status = 'running'
    this.touched = Date.now()
    return true
  }

  /** How the match stands for a player, from the mission the engine itself evaluates. */
  outcomeOf(player: number): Outcome {
    return this.session?.state.mission?.outcome[String(player)] ?? 'playing'
  }

  /** The whole world and the turn it is at, to start a client from or to put one back in step. */
  snapshot(): { turn: number, tick: number, seed: number, envelope: unknown } {
    if (!this.session) throw new RoomError('The match has not started.', 409)
    return { turn: this.n, tick: this.session.state.tick, seed: this.seed, envelope: save(this.session) }
  }

  turnsSince(after: number): Turn[] | null {
    if (after >= this.n) return []
    const first = this.history[0]
    if (!first || after + 1 < first.n) return null
    return this.history.filter(turn => turn.n > after)
  }

  /** Marks a seated player disconnected/backgrounded, pausing an active match safely until reconnect. */
  markDisconnected(userId: number): void {
    const seat = this.seatOf(userId)
    if (!seat) throw new RoomError('You are not in this match.', 403)
    this.disconnected.add(userId)
    if (this.status === 'running') this.status = 'paused'
    this.touched = Date.now()
  }

  /** Reconnects a seated player, resuming if everyone is back and returning incremental turns or a fresh snapshot. */
  reconnect(userId: number, lastSeenTurn = -1): ReconnectPayload {
    const seat = this.seatOf(userId)
    if (!seat) throw new RoomError('You are not in this match.', 403)
    if (!this.session) throw new RoomError('The match has not started.', 409)
    this.disconnected.delete(userId)
    if (this.status === 'paused' && this.disconnected.size === 0) this.status = 'running'
    this.touched = Date.now()
    if (Number.isInteger(lastSeenTurn) && lastSeenTurn >= 0) {
      const turns = this.turnsSince(lastSeenTurn)
      if (turns !== null) return { mode: 'turns', turns, currentTurn: this.n, status: this.status }
    }
    return { mode: 'snapshot', snapshot: this.snapshot(), status: this.status }
  }

  /** Visibility-filtered PlayerView for an authenticated seated player (never exposes fogged enemy state). */
  viewFor(userId: number) {
    const seat = this.seatOf(userId)
    if (!seat) throw new RoomError('You are not in this match.', 403)
    if (!this.session) throw new RoomError('The match has not started.', 409)
    return this.session.view(seat.player)
  }

  /** Serializes an active match, seat roster, turn counter, and sequence map for authoritative network save/resume. */
  networkSave(): NetworkSaveEnvelope {
    if (!this.session) throw new RoomError('The match has not started.', 409)
    return {
      version: 1,
      code: this.code,
      seed: this.seed,
      turn: this.n,
      seats: this.seats.map(s => ({ ...s })),
      next: Object.fromEntries([...this.next.entries()].map(([p, seq]) => [String(p), seq])),
      envelope: save(this.session),
    }
  }

  /** Restores an authoritative Room from a validated NetworkSaveEnvelope. */
  static fromNetworkSave(raw: unknown): Room {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new RoomError('Network save is malformed.', 422)
    const data = raw as Record<string, unknown>
    if (data.version !== 1 || typeof data.code !== 'string' || !data.code || !Number.isInteger(data.seed) || !Number.isInteger(data.turn) || (data.turn as number) < 0) {
      throw new RoomError('Network save metadata is invalid.', 422)
    }
    if (!Array.isArray(data.seats) || data.seats.length < 2 || data.seats.length > 8) throw new RoomError('Network save seats are invalid.', 422)
    const seats: Seat[] = []
    for (let i = 0; i < data.seats.length; i++) {
      const s = data.seats[i] as Record<string, unknown>
      if (!s || typeof s !== 'object' || !Number.isInteger(s.userId) || typeof s.name !== 'string' || s.player !== i + 1) {
        throw new RoomError('Network save seat entry is invalid.', 422)
      }
      const civ = s.civilization === 'roman' || s.civilization === 'egyptian' || s.civilization === 'asian' || s.civilization === 'amazon' ? s.civilization : 'roman'
      const team = typeof s.team === 'number' && Number.isInteger(s.team) ? s.team : s.player
      seats.push({ userId: s.userId as number, name: s.name, player: s.player, civilization: civ, team })
    }
    let session: Session
    try { session = sessionFromSnapshot(data.envelope) }
    catch { throw new RoomError('Network save simulation state is damaged.', 422) }
    const room = new Room(data.code, { id: seats[0]!.userId, name: seats[0]!.name }, data.seed as number, { maxPlayers: Math.min(4, Math.max(2, seats.length)) as 2 | 3 | 4 })
    room.seats[0] = { ...seats[0]! }
    for (const s of seats.slice(1)) room.seats.push({ ...s })
    room.session = session
    room.n = data.turn as number
    room.status = room.decided() ? 'over' : 'running'
    if (data.next && typeof data.next === 'object' && !Array.isArray(data.next)) {
      for (const [k, v] of Object.entries(data.next as Record<string, unknown>)) {
        const player = Number(k)
        if (Number.isInteger(player) && player >= 1 && player <= seats.length && Number.isInteger(v) && (v as number) >= 0) {
          room.next.set(player, v as number)
        }
      }
    }
    return room
  }

  close(): void {
    this.session?.dispose()
    this.session = null
    this.status = 'over'
  }

  /** The room's public face: what the lobby shows, never the simulation. */
  describe() {
    const outcome: Record<number, Outcome> = { 1: this.outcomeOf(1), 2: this.outcomeOf(2) }
    for (const seat of this.seats) outcome[seat.player] = this.outcomeOf(seat.player)
    return {
      code: this.code, status: this.status, seed: this.seed, turn: this.n, tick: this.tick, maxPlayers: this.maxPlayers,
      rules: this.negotiatedRules,
      seats: this.seats.map(seat => ({ name: seat.name, player: seat.player, host: seat.userId === this.host.userId, civilization: seat.civilization ?? 'roman', team: seat.team ?? seat.player, connected: !this.disconnected.has(seat.userId) })),
      outcome,
    }
  }
}

/** The HTTP statuses a refusal can carry. */
export type RefusalStatus = 401 | 403 | 404 | 409 | 413 | 422 | 429 | 503

export class RoomError extends Error {
  constructor(message: string, readonly status: RefusalStatus) { super(message) }
}

/** Rebuilds a session from a snapshot, as a client or a test does. */
export function sessionFromSnapshot(envelope: unknown): Session {
  return restore(envelope, PUBLISHED_RULES)
}
