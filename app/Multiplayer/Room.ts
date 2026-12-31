import type { Command, Session } from '@stacksjs/ts-game-engine/simulation'
import type { AIDifficulty } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { createFullAI } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { encodeFrame, SeatReader, type SeatPacket } from '@stacksjs/ts-game-engine/netcode/seat-frame'
import { projectSeat } from './SeatView'
import { watchMap } from './Watch'
import type { Sharing, WatchEvent, WatchFrame, WatchMap, WatchSeatStats } from '@stacksjs/ts-game-engine/netcode/watch-frame'
import type { ChatPolicy } from '../../resources/game/match-chat'
import type { MatchSetup } from '../../resources/game/match-setup'
import { RACES, type Race } from '@stacksjs/ts-game-engine/simulation/faction-names'
import type { SkirmishArmy, SkirmishFog, SkirmishResources, SkirmishSize, SkirmishTemplate, SkirmishVictory } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { GOLD_ENGINEERING, PUBLISHED_RULES, restore, rulesIdentity, save, stepAI } from '@stacksjs/ts-game-engine/simulation'
import { createScenarioEditor, importScenario } from '@stacksjs/ts-game-engine/editor/editor'
import { duelSession } from '@stacksjs/ts-game-engine/command/duel'
import { createSkirmishSession, SKIRMISH_FOG_MODES, SKIRMISH_TEMPLATES, SKIRMISH_VICTORIES, skirmishRules } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { getWorkshopMap, recordWorkshopPlay } from '../Workshop/Store'
import { recordSpotlightPlay, syncContractProgress } from '../Engagement/Store'
import { handleForUser } from '../Social/Store'

/** Simulation ticks per broadcast turn: a quarter of a second at the rules' 20 ticks a second. */
export const TURN_TICKS = 5
/** Orders one player may queue in a single turn. The rest are refused, so one tab cannot flood the room. */
export const MAX_ORDERS_PER_TURN = 24
const MAX_FIELD_BYTES = 2048
const RESERVED = new Set(['tick', 'player', 'seq', 'type', '__proto__', 'constructor', 'prototype'])
const TYPE = /^[a-z][a-z0-9-]{0,31}$/

export interface Seat { sharing?: Sharing, userId: number, name: string, player: number, civilization?: Race, team?: number, ready?: boolean, bot?: { difficulty: AIDifficulty } }
export interface BotOptions {
  civilization?: Race
  team?: number
  difficulty?: AIDifficulty
}
const BOT_NAMES: Record<Race, string> = { roman: 'Roman AI', egyptian: 'Egyptian AI', asian: 'Asian AI', amazon: 'Amazon AI' }
const DIFFICULTIES = ['easy', 'normal', 'hard'] as const
export interface SeriesScore {
  game: number
  bestOf: number
  scores: Record<string, number>
}
export interface RoomOptions {
  sharing?: Sharing
  chat?: ChatPolicy
  maxPlayers?: 2 | 3 | 4
  template?: SkirmishTemplate
  size?: SkirmishSize
  resources?: SkirmishResources
  army?: SkirmishArmy
  victory?: SkirmishVictory
  fog?: SkirmishFog
  civilization?: Race
  team?: number
  rulesDigest?: string
  isPublic?: boolean
  ranked?: boolean
  blindDraft?: boolean
  series?: SeriesScore
  workshopMapId?: number
  workshopMapTitle?: string
}
export interface JoinOptions {
  sharing?: Sharing
  civilization?: Race
  team?: number
  ready?: boolean
  vetoTemplate?: SkirmishTemplate
  rulesDigest?: string
}
function choice<T extends string | number>(value: unknown, choices: readonly T[], name: string): T | undefined {
  if (value === undefined) return
  if (!choices.includes(value as T)) throw new RoomError(`Invalid ${name}.`, 422)
  return value as T
}

/** Use the same closed set for requests, live seat changes and restored settings. */
export function seatOptions(raw: Partial<Record<keyof JoinOptions, unknown>>): JoinOptions {
  const rulesDigest = raw.rulesDigest
  if (rulesDigest !== undefined && (typeof rulesDigest !== 'string' || !rulesDigest)) throw new RoomError('Invalid rules digest.', 422)
  const ready = raw.ready
  if (ready !== undefined && typeof ready !== 'boolean') throw new RoomError('Invalid ready status.', 422)
  return {
    sharing: choice(raw.sharing, ['map', 'off'] as const, 'map sharing'),
    civilization: choice(raw.civilization, RACES, 'civilization'),
    team: choice(raw.team, [1, 2, 3, 4], 'team'),
    ready,
    vetoTemplate: choice(raw.vetoTemplate, SKIRMISH_TEMPLATES, 'veto landscape'),
    rulesDigest,
  }
}
export function botOptions(raw: Partial<Record<keyof BotOptions, unknown>>): BotOptions {
  return {
    civilization: choice(raw.civilization, RACES, 'civilization'),
    team: choice(raw.team, [1, 2, 3, 4], 'team'),
    difficulty: choice(raw.difficulty, DIFFICULTIES, 'AI difficulty'),
  }
}
export function roomOptions(raw: Partial<Record<keyof RoomOptions, unknown>>): RoomOptions {
  return {
    ...seatOptions(raw),
    chat: choice(raw.chat, ['all', 'team', 'off'] as const, 'chat policy'),
    maxPlayers: choice(raw.maxPlayers, [2, 3, 4] as const, 'room capacity'),
    template: choice(raw.template, SKIRMISH_TEMPLATES, 'landscape'),
    size: choice(raw.size, ['small', 'medium', 'large'] as const, 'map size'),
    resources: choice(raw.resources, ['low', 'medium', 'high'] as const, 'starting resources'),
    victory: choice(raw.victory, SKIRMISH_VICTORIES, 'victory condition'),
    fog: choice(raw.fog, SKIRMISH_FOG_MODES, 'fog of war'),
    army: choice(raw.army, ['none', 'patrol'] as const, 'starting army'),
    isPublic: raw.isPublic === undefined ? undefined : Boolean(raw.isPublic),
    blindDraft: raw.blindDraft === undefined ? undefined : Boolean(raw.blindDraft),
    series: (() => {
      const s = raw.series as Partial<SeriesScore> | undefined
      if (!s || typeof s !== 'object' || !Number.isInteger(s.game) || !Number.isInteger(s.bestOf) || !s.scores || typeof s.scores !== 'object') return undefined
      const scores: Record<string, number> = {}
      for (const [k, v] of Object.entries(s.scores)) {
        if (typeof v === 'number' && Number.isInteger(v) && v >= 0) scores[String(k).slice(0, 64)] = v
      }
      return { game: Math.max(1, s.game!), bestOf: Math.max(1, Math.min(9, s.bestOf!)), scores }
    })(),
    workshopMapId: raw.workshopMapId === undefined || raw.workshopMapId === null || raw.workshopMapId === '' ? undefined : (() => {
      const id = Number(raw.workshopMapId)
      if (!Number.isInteger(id) || id < 1) throw new RoomError('Invalid workshop map ID.', 422)
      return id
    })(),
    workshopMapTitle: typeof raw.workshopMapTitle === 'string' ? raw.workshopMapTitle.trim().slice(0, 120) : undefined,
  }
}

export interface Turn {
  /** Consecutive server turn number, starting at one. */
  n: number
  /** Tick the turn starts at: its commands execute here, then the turn runs `ticks` ticks. */
  from: number
  ticks: number
  commands: Command[]
  /** Full simulation checksum for server replay verification. */
  checksum: string
}
export type RoomStatus = 'lobby' | 'running' | 'paused' | 'over'
export type Outcome = 'playing' | 'won' | 'lost'

export interface NetworkSaveEnvelope {
  publicSeed?: boolean
  version: 1
  matchId?: string
  code: string
  seed: number
  turn: number
  seats: Seat[]
  setup?: MatchSetup
  chat?: ChatPolicy
  maxPlayers?: number
  next: Record<string, number>
  envelope: unknown
}

export type ReconnectPayload =
  | { mode: 'turns', turns: SeatPacket[], currentTurn: number, status: RoomStatus }
  | { mode: 'snapshot', snapshot: { turn: number, tick: number, envelope: SeatPacket }, status: RoomStatus }

interface Order { player: number, type: string, fields: Record<string, unknown> }

/**
 * One online match. The room owns the authoritative simulation: players send
 * orders, the room stamps their tick, player and sequence, validates them with
 * the engine and advances the world. Each client gets only its own filtered
 * presentation. The complete turn log stays on the server.
 *
 * The room knows nothing about transport; `Rooms` and the actions publish its
 * turns through Stacks realtime.
 */
export class Room {
  readonly seats: Seat[] = []
  readonly maxPlayers: number
  readonly options: RoomOptions
  readonly matchId: string
  private readonly pinned = new Map<number, string>()
  private readonly vetoed: SkirmishTemplate[] = []
  private readonly vetoedByUser = new Set<number>()
  private readonly pauseCounts = new Map<number, number>()
  private readonly lastPauseAt = new Map<number, number>()
  private restoredSetup?: MatchSetup
  status: RoomStatus = 'lobby'
  private session: Session | null = null
  private pending: Order[] = []
  private counts = new Map<number, number>()
  private next = new Map<number, number>()
  private bots: { player: number, ai: ReturnType<typeof createFullAI>, sequence: { next: number } }[] = []
  private history: Turn[] = []
  private disconnected = new Set<number>()
  private feeds = new Map<number, { full: SeatPacket, recent: SeatPacket[] }>()
  private sharedMaps = new Map<number, { turn: number, map: WatchMap }>()
  private cachedWatchStandings: { turn: number, key: string, seatStats: WatchSeatStats[], events: WatchEvent[] } | null = null
  private n = 0
  touched = Date.now()

  constructor(readonly code: string, host: { id: number, name: string }, readonly seed: number, options: RoomOptions = {}, private readonly publicSeed = true, matchId?: string) {
    if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xFFFFFFFF) throw new RoomError('Invalid map seed.', 422)
    this.matchId = matchId && matchId.trim() ? matchId.trim().slice(0, 64) : crypto.randomUUID()
    this.options = roomOptions(options)
    this.maxPlayers = this.options.maxPlayers ?? 2
    this.seats.push({ sharing: this.options.sharing ?? 'off', userId: host.id, name: host.name, player: 1, civilization: options.civilization ?? 'roman', team: options.team ?? 1 })
    if (options.rulesDigest) {
      this.checkRules(this.seats, options.rulesDigest)
      this.pinned.set(host.id, options.rulesDigest)
    }
  }

  get negotiatedRules() {
    return this.session?.identity.rules ?? rulesIdentity(skirmishRules(this.seats))
  }

  private checkRules(seats: Seat[], requested?: string): void {
    if (!requested && !this.pinned.size) return
    const digest = rulesIdentity(skirmishRules(seats)).digest
    if ((requested && requested !== digest) || [...this.pinned.values()].some(value => value !== digest))
      throw new RoomError('A player requires different rules for this combination of civilizations.', 409)
  }

  private get setup(): MatchSetup {
    if (this.restoredSetup) return this.restoredSetup
    if (this.options.workshopMapId) {
      return { kind: 'workshop', mapId: this.options.workshopMapId, title: this.options.workshopMapTitle || `Workshop Map #${this.options.workshopMapId}` }
    }
    const { template, size, resources, army, victory, fog } = this.options
    if (this.maxPlayers === 2 && !template && !size && !resources && !army && !victory && (!fog || fog === 'shroud') && this.seats.every(s => s.civilization === 'roman' && !s.bot))
      return { kind: 'duel' }
    return {
      kind: 'skirmish', template: template ?? 'continent', size: size ?? 'small',
      resources: resources ?? 'medium', army: army ?? 'none', victory: victory ?? 'elimination',
      ...(fog ? { fog } : {}),
    }
  }

  private get startProblem(): string | null {
    if (this.seats.length < 2) return 'Waiting for the second player...'
    if (new Set(this.seats.map(s => s.team)).size < 2) return 'Choose at least two opposing teams.'
    if ([...this.pinned.values()].some(digest => digest !== this.negotiatedRules.digest)) return 'A player requires different rules. Check your civilizations.'
    return null
  }

  get chat(): ChatPolicy { return this.options.chat ?? 'all' }
  get isPublic(): boolean { return this.options.isPublic !== false }
  get isRanked(): boolean { return this.options.ranked === true }
  get host(): Seat { return this.seats[0]! }
  get turn(): number { return this.n }
  get tick(): number { return this.session?.state.tick ?? 0 }
  seatOf(userId: number): Seat | undefined { return this.seats.find(seat => seat.userId === userId) }

  /** Takes the next free seat. Joining twice is the same seat, so a reload does not fail. */
  join(user: { id: number, name: string }, options: JoinOptions = {}): Seat {
    const choice = seatOptions(options)
    const existing = this.seatOf(user.id)
    if (existing) {
      if (choice.rulesDigest && choice.rulesDigest !== this.negotiatedRules.digest) throw new RoomError('Client rules version does not match this match.', 409)
      return existing
    }
    if (this.status !== 'lobby') throw new RoomError('The match has already started.', 409)
    if (this.seats.length >= this.maxPlayers) throw new RoomError('This room is full.', 409)
    const player = this.seats.length + 1
    // Seats compact on departure, but a remaining player's chosen team stays fixed.
    const team = choice.team ?? [1, 2, 3, 4].find(n => !this.seats.some(s => s.team === n))!
    const seat: Seat = { sharing: choice.sharing ?? 'off', userId: user.id, name: user.name, player, civilization: choice.civilization ?? 'roman', team }
    this.checkRules([...this.seats, seat], choice.rulesDigest)
    if (choice.rulesDigest) this.pinned.set(user.id, choice.rulesDigest)
    this.seats.push(seat)
    this.touched = Date.now()
    return seat
  }

  updateSeat(userId: number, options: JoinOptions): void {
    if (this.status !== 'lobby') throw new RoomError('The match has already started.', 409)
    const seat = this.seatOf(userId)
    if (!seat) throw new RoomError('You are not in this match.', 403)
    const choice = seatOptions(options)
    const changedSetup = (choice.civilization !== undefined && choice.civilization !== seat.civilization)
      || (choice.team !== undefined && choice.team !== seat.team)
    const nextReady = choice.ready !== undefined ? choice.ready : (changedSetup ? false : seat.ready)
    const next = { ...seat, sharing: choice.sharing ?? seat.sharing, team: choice.team ?? seat.team, civilization: choice.civilization ?? seat.civilization, ready: nextReady }
    this.checkRules(this.seats.map(s => s === seat ? next : s), choice.rulesDigest)
    if (choice.rulesDigest) this.pinned.set(userId, choice.rulesDigest)
    Object.assign(seat, next)
    if (choice.vetoTemplate && !this.vetoedByUser.has(userId) && !this.vetoed.includes(choice.vetoTemplate) && this.vetoed.length < 4) {
      this.vetoedByUser.add(userId)
      this.vetoed.push(choice.vetoTemplate)
      if ((this.options.template ?? 'continent') === choice.vetoTemplate) {
        const remaining = SKIRMISH_TEMPLATES.find(t => !this.vetoed.includes(t))
        if (remaining) this.options.template = remaining
      }
    }
    this.touched = Date.now()
  }

  leave(userId: number): void {
    if (this.status !== 'lobby') return
    const at = this.seats.findIndex(seat => seat.userId === userId)
    if (at < 0 || at === 0) return
    this.pinned.delete(userId)
    this.seats.splice(at, 1)
    this.seats.forEach((seat, index) => { seat.player = index + 1 })
    this.touched = Date.now()
  }

  /** Adds a server-driven deterministic AI player to a free seat in the lobby (host only). */
  addBot(hostUserId: number, raw: BotOptions = {}): Seat {
    if (hostUserId !== this.host.userId) throw new RoomError('Only the host can add AI players.', 403)
    if (this.status !== 'lobby') throw new RoomError('The match has already started.', 409)
    if (this.seats.length >= this.maxPlayers) throw new RoomError('This room is full.', 409)
    const choice = botOptions(raw)
    const civilization: Race = choice.civilization ?? 'roman'
    const difficulty: AIDifficulty = choice.difficulty ?? 'normal'
    const team = choice.team ?? [1, 2, 3, 4].find(n => !this.seats.some(s => s.team === n)) ?? 2
    const player = this.seats.length + 1
    let botId = -1
    while (this.seats.some(s => s.userId === botId)) botId--
    const existingSame = this.seats.filter(s => s.bot && s.civilization === civilization).length
    const name = `${BOT_NAMES[civilization]}${existingSame ? ` ${existingSame + 1}` : ''}`
    const seat: Seat = { sharing: 'off', userId: botId, name, player, civilization, team, ready: true, bot: { difficulty } }
    this.checkRules([...this.seats, seat])
    this.seats.push(seat)
    this.touched = Date.now()
    return seat
  }

  /** Removes a server-driven AI seat from the lobby (host only). */
  removeBot(hostUserId: number, playerNumber: number): void {
    if (hostUserId !== this.host.userId) throw new RoomError('Only the host can remove AI players.', 403)
    if (this.status !== 'lobby') throw new RoomError('The match has already started.', 409)
    const at = this.seats.findIndex(seat => seat.player === playerNumber && !!seat.bot)
    if (at < 0) throw new RoomError('That seat is not an AI player.', 404)
    this.seats.splice(at, 1)
    this.seats.forEach((seat, index) => { seat.player = index + 1 })
    this.touched = Date.now()
  }

  private initBots(): void {
    this.bots = this.seats.flatMap(seat => {
      if (!seat.bot) return []
      const next = this.next.get(seat.player) ?? 0
      return [{ player: seat.player, ai: createFullAI(seat.player, { difficulty: seat.bot.difficulty }), sequence: { next } }]
    })
  }

  start(userId: number): void {
    if (userId !== this.host.userId) throw new RoomError('Only the host can start the match.', 403)
    if (this.status !== 'lobby') throw new RoomError('The match has already started.', 409)
    const problem = this.startProblem
    if (problem) throw new RoomError(problem, 409)
    const setup = this.setup
    if (setup.kind === 'workshop') {
      const detail = getWorkshopMap(setup.mapId)
      const doc = importScenario(detail.scenarioJson, GOLD_ENGINEERING)
      const count = Math.min(this.seats.length, doc.players.length)
      if (count < 2) throw new RoomError('This workshop map does not have enough player starts for multiplayer.', 422)
      doc.players = doc.players.slice(0, count).map((p, idx) => {
        const seat = this.seats[idx]!
        return {
          ...p,
          id: idx + 1,
          name: seat.name,
          civilization: seat.civilization ?? p.civilization,
          controller: seat.bot ? 'computer' as const : 'human' as const,
          team: seat.team ?? idx + 1,
        }
      })
      this.session = createScenarioEditor(GOLD_ENGINEERING, doc).compileToSession(this.seed)
      this.session.identity.content = { id: `workshop:${setup.mapId}`, digest: `seed:${this.seed}` }
      try {
        void Promise.resolve(recordWorkshopPlay(setup.mapId)).catch(() => {})
        if (recordSpotlightPlay(setup.mapId)) {
          for (const seat of this.seats) {
            if (!seat.bot && seat.userId > 0) {
              void syncContractProgress({ id: seat.userId, name: seat.name }, { isSpotlight: true }, undefined, { trustedServer: true }).catch(() => {})
            }
          }
        }
      }
      catch { /* non-blocking play counter */ }
    }
    else if (setup.kind === 'skirmish') {
      this.session = createSkirmishSession({
        ...setup,
        seed: this.seed,
        players: this.seats.map((s, idx) => ({
          name: s.name,
          civilization: s.civilization ?? 'roman',
          controller: s.bot ? 'computer' as const : 'human' as const,
          team: s.team ?? idx + 1,
          ...(s.bot ? { difficulty: s.bot.difficulty } : {}),
        })),
      })
    }
    else {
      this.session = duelSession(this.seed)
    }
    this.initBots()
    this.disconnected.clear()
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
      // A refused order still consumes its sequence number.
      if (!session.enqueue(command)) commands.push(command)
    }
    this.pending.length = 0
    this.counts.clear()
    if (this.bots.length) {
      for (let t = 0; t < TURN_TICKS; t++) {
        for (const computer of this.bots) stepAI(session, computer.ai, computer.sequence)
        session.advance(1)
      }
      for (const seat of this.seats) {
        if (!seat.bot) continue
        const bot = this.bots.find(entry => entry.player === seat.player)
        if (bot) this.next.set(seat.player, bot.sequence.next)
      }
    }
    else {
      session.advance(TURN_TICKS)
    }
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
    let firstTeam = -1, teams = 0
    for (let i = 0; i < this.seats.length; i++) {
      const seat = this.seats[i]!
      const outcome = this.outcomeOf(seat.player)
      if (outcome === 'won') return true
      if (outcome !== 'playing') continue
      const team = seat.team ?? seat.player
      if (firstTeam < 0) { firstTeam = team; teams = 1 }
      else if (team !== firstTeam) teams = 2
    }
    return teams < 2
  }

  /** Ends a pause without the players who are still away. They keep their seats and can reconnect later. */
  endPause(): boolean {
    if (this.status !== 'paused') return false
    const now = Date.now()
    for (const uid of this.disconnected) this.lastPauseAt.set(uid, now)
    this.disconnected.clear()
    this.status = 'running'
    this.touched = now
    return true
  }

  /** How the match stands for a player, from the mission the engine itself evaluates. */
  outcomeOf(player: number): Outcome {
    return this.session?.state.mission?.outcome[String(player)] ?? 'playing'
  }

  /** Watching never joins the room, changes activity timers or opens the players' stream. */
  watch(userId: number, player: number): WatchFrame {
    if (this.seatOf(userId)) throw new RoomError('You are seated in this match. Choose Join to play.', 403)
    if (!this.isPublic) throw new RoomError('Private matches cannot be spectated.', 403)
    if (this.host.sharing !== 'map') throw new RoomError('Spectators are disabled for this match.', 403)
    const views = this.seats.filter(s => s.sharing === 'map').map(s => ({
      name: s.name, player: s.player, team: s.team ?? s.player, civilization: s.civilization ?? 'roman' as const,
    }))
    if (!views.some(v => v.player === player)) throw new RoomError('This player has not shared their map.', 403)
    let map: WatchMap | null = null
    let seatStats: WatchSeatStats[] | undefined
    let events: WatchEvent[] | undefined
    if (this.session) {
      const cached = this.sharedMaps.get(player)
      if (cached?.turn === this.n) map = cached.map
      else {
        map = watchMap(this.session, player)
        this.sharedMaps.set(player, { turn: this.n, map })
      }
      // Compute compact live standings once per turn in a single pass across all shared players.
      const sharedKey = views.map(v => `${v.player}:${v.name}:${v.civilization}`).join('|')
      if (this.cachedWatchStandings && this.cachedWatchStandings.turn === this.n && this.cachedWatchStandings.key === sharedKey) {
        seatStats = this.cachedWatchStandings.seatStats
        events = this.cachedWatchStandings.events
      }
      else {
        const { state } = this.session
        const ownerArr = state.map.owner
        const maxP = state.players.length + 1
        const settlersByP = new Int32Array(maxP)
        const soldiersByP = new Int32Array(maxP)
        const buildingsByP = new Int32Array(maxP)
        const territoryByP = new Int32Array(maxP)
        const goldByP = new Int32Array(maxP)
        const isShared = new Uint8Array(maxP)
        for (let i = 0; i < views.length; i++) {
          const p = views[i]!.player
          if (p > 0 && p < maxP) isShared[p] = 1
        }
        for (const s of state.settlers.values()) {
          if (s.owner > 0 && s.owner < maxP && isShared[s.owner]) {
            settlersByP[s.owner]!++
            if (s.soldier) soldiersByP[s.owner]!++
          }
        }
        for (const b of state.buildings.values()) {
          if (b.phase === 'active' && b.owner > 0 && b.owner < maxP && isShared[b.owner]) buildingsByP[b.owner]!++
        }
        for (let i = 0; i < ownerArr.length; i++) {
          const o = ownerArr[i]!
          if (o > 0 && o < maxP && isShared[o]) territoryByP[o]!++
        }
        for (const st of state.stacks.values()) {
          if (st.good === 'gold' && st.owner > 0 && st.owner < maxP && isShared[st.owner]) goldByP[st.owner]! += st.amount
        }
        seatStats = views.map(v => ({
          player: v.player,
          name: v.name,
          civilization: v.civilization,
          settlers: settlersByP[v.player] ?? 0,
          buildings: buildingsByP[v.player] ?? 0,
          soldiers: soldiersByP[v.player] ?? 0,
          territory: territoryByP[v.player] ?? 0,
          gold: goldByP[v.player] ?? 0,
        }))
        const notable = new Set(['capture', 'intervention', 'diplomacy', 'mission', 'attack', 'built'])
        events = state.events
          .filter(ev => ev.player > 0 && ev.player < maxP && isShared[ev.player] === 1 && (notable.has(ev.type) || ev.text.length > 0))
          .slice(-6)
          .map(ev => ({ tick: ev.tick, type: ev.type, text: ev.text }))
        this.cachedWatchStandings = { turn: this.n, key: sharedKey, seatStats, events }
      }
    }
    return { player, views, ...(seatStats ? { seatStats } : {}), ...(events?.length ? { events } : {}), turn: this.n, status: this.status, rules: this.negotiatedRules, outcome: this.outcomeOf(player), map }
  }

  /** One complete observation and a short, bounded delta window per seat. */
  private feed(player: number) {
    if (!this.session) throw new RoomError('The match has not started.', 409)
    const prior = this.feeds.get(player)
    if (prior?.full.n === this.n) return prior
    const latest = this.history.at(-1)
    const data = projectSeat(this.session, player, latest?.commands ?? [])
    const { full, delta } = encodeFrame(data, player, this.n, this.tick, prior?.full)
    const recent = delta.base === null ? [] : prior!.recent.slice(-7)
    recent.push(delta)
    let bytes = 0
    for (let i = recent.length - 1; i >= 0; i--) {
      const parts = recent[i]!.parts as Record<string, string | undefined>
      for (const key in parts) {
        const part = parts[key]
        if (part) bytes += part.length
      }
      if (bytes > 524288) { recent.splice(0, i + 1); break }
    }
    const feed = { full, recent }
    this.feeds.set(player, feed)
    return feed
  }

  snapshotFor(userId: number) {
    const seat = this.seatOf(userId)
    if (!seat) throw new RoomError('You are not in this match.', 403)
    return { turn: this.n, tick: this.tick, envelope: this.feed(seat.player).full }
  }

  turnFor(userId: number): SeatPacket {
    const seat = this.seatOf(userId)
    if (!seat) throw new RoomError('You are not in this match.', 403)
    const feed = this.feed(seat.player)
    return feed.recent.at(-1) ?? feed.full
  }

  /** Trusted server diagnostics and simulation tests only. Never serve this to a player. */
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

  /** Marks a seated player disconnected/backgrounded, pausing an active match safely within per-player pause budget (max 2 pauses, 60s cooldown). */
  markDisconnected(userId: number): void {
    const seat = this.seatOf(userId)
    if (!seat) throw new RoomError('You are not in this match.', 403)
    const now = Date.now()
    const alreadyAway = this.disconnected.has(userId)
    this.disconnected.add(userId)
    if (this.status === 'running' && !alreadyAway) {
      const used = this.pauseCounts.get(userId) ?? 0
      const last = this.lastPauseAt.get(userId) ?? 0
      if (used < 3 || now - last >= 60_000) {
        this.pauseCounts.set(userId, used + 1)
        this.lastPauseAt.set(userId, now)
        this.status = 'paused'
      }
    }
    this.touched = now
  }

  /** Reconnects a seated player, resuming if everyone is back and returning incremental turns or a fresh snapshot. */
  reconnect(userId: number, lastSeenTurn = -1): ReconnectPayload {
    const seat = this.seatOf(userId)
    if (!seat) throw new RoomError('You are not in this match.', 403)
    if (!this.session) throw new RoomError('The match has not started.', 409)
    this.disconnected.delete(userId)
    const now = Date.now()
    if (this.status === 'paused' && this.disconnected.size === 0) {
      this.status = 'running'
      this.lastPauseAt.set(userId, now)
    }
    this.touched = now
    if (Number.isSafeInteger(lastSeenTurn) && lastSeenTurn >= 0 && lastSeenTurn <= this.n) {
      const turns = this.feed(seat.player).recent.filter(turn => turn.n > lastSeenTurn)
      if (lastSeenTurn === this.n || turns[0]?.n === lastSeenTurn + 1 && turns.at(-1)?.n === this.n)
        return { mode: 'turns', turns, currentTurn: this.n, status: this.status }
    }
    return { mode: 'snapshot', snapshot: this.snapshotFor(userId), status: this.status }
  }

  /** Visibility-filtered PlayerView for an authenticated seated player (never exposes fogged enemy state). */
  viewFor(userId: number) {
    const seat = this.seatOf(userId)
    if (!seat) throw new RoomError('You are not in this match.', 403)
    if (!this.session) throw new RoomError('The match has not started.', 409)
    const filtered = new SeatReader(seat.player).open(this.feed(seat.player).full)
    try { return filtered.view(seat.player) }
    finally { filtered.dispose() }
  }

  /** Serializes an active match, seat roster, turn counter, and sequence map for authoritative network save/resume. */
  networkSave(): NetworkSaveEnvelope {
    if (!this.session) throw new RoomError('The match has not started.', 409)
    return {
      version: 1,
      matchId: this.matchId,
      code: this.code,
      seed: this.seed,
      turn: this.n,
      seats: this.seats.map(s => ({ ...s })),
      setup: this.setup, chat: this.chat, publicSeed: this.publicSeed, maxPlayers: this.maxPlayers,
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
    if (!Array.isArray(data.seats) || data.seats.length < 2 || data.seats.length > 4) throw new RoomError('Network save seats are invalid.', 422)
    const seats: Seat[] = []
    for (let i = 0; i < data.seats.length; i++) {
      const s = data.seats[i] as Record<string, unknown>
      if (!s || typeof s !== 'object' || !Number.isInteger(s.userId) || typeof s.name !== 'string' || s.player !== i + 1) {
        throw new RoomError('Network save seat entry is invalid.', 422)
      }
      const civ = s.civilization === 'roman' || s.civilization === 'egyptian' || s.civilization === 'asian' || s.civilization === 'amazon' ? s.civilization : 'roman'
      const team = typeof s.team === 'number' && Number.isInteger(s.team) ? s.team : s.player
      const rawBot = s.bot && typeof s.bot === 'object' ? (s.bot as Record<string, unknown>) : null
      const botDifficulty = rawBot ? choice(rawBot.difficulty, DIFFICULTIES, 'AI difficulty') : undefined
      seats.push({ sharing: choice(s.sharing, ['map', 'off'] as const, 'map sharing') ?? 'off', userId: s.userId as number, name: s.name, player: s.player, civilization: civ, team, ...(botDifficulty ? { bot: { difficulty: botDifficulty } } : {}) })
    }
    const maxPlayers = choice(data.maxPlayers, [2, 3, 4] as const, 'room capacity') ?? seats.length as 2 | 3 | 4
    if (maxPlayers < seats.length || new Set(seats.map(s => s.userId)).size !== seats.length) throw new RoomError('Network save seats are invalid.', 422)
    const setup = data.setup as MatchSetup | undefined
    const settings = setup?.kind === 'skirmish' ? roomOptions(setup) : {}
    const savedMatchId = typeof data.matchId === 'string' && data.matchId.trim() ? data.matchId.trim().slice(0, 64) : `legacy-${data.code}-${data.seed}`
    const room = new Room(data.code, { id: seats[0]!.userId, name: seats[0]!.name }, data.seed as number, { ...settings, maxPlayers, chat: choice(data.chat, ['all', 'team', 'off'] as const, 'chat policy') }, data.publicSeed === true, savedMatchId)
    let session: Session
    try { session = sessionFromSnapshot(data.envelope) }
    catch { throw new RoomError('Network save simulation state is damaged.', 422) }
    if (seats.length !== session.state.players.length || seats.some((seat, i) => seat.civilization !== session.state.players[i]!.civilization)) {
      session.dispose()
      throw new RoomError('Network save seats do not match the settlement roster.', 422)
    }
    if (session.identity.content.id.startsWith('duel-')) room.restoredSetup = { kind: 'duel' }
    else if (setup?.kind !== 'skirmish') room.restoredSetup = { kind: 'restored' }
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
    room.initBots()
    return room
  }

  close(): void {
    this.feeds.clear()
    this.sharedMaps.clear()
    this.session?.dispose()
    this.session = null
    this.status = 'over'
  }

  /** The room's public face: what the lobby shows, never the simulation. */
  describe(viewerUserId?: number) {
    const outcome: Record<number, Outcome> = { 1: this.outcomeOf(1), 2: this.outcomeOf(2) }
    for (const seat of this.seats) outcome[seat.player] = this.outcomeOf(seat.player)
    const hideRivals = this.status === 'lobby' && !!this.options.blindDraft
    return {
      code: this.code, status: this.status, isPublic: this.isPublic, blindDraft: !!this.options.blindDraft, series: this.options.series ?? null, vetoedMaps: [...this.vetoed], seed: this.publicSeed ? this.seed : null, turn: this.n, tick: this.tick, maxPlayers: this.maxPlayers,
      rules: this.negotiatedRules, chat: this.chat, setup: this.setup, startProblem: this.status === 'lobby' ? this.startProblem : null,
      seats: this.seats.map(seat => {
        const masked = hideRivals && !seat.bot && (viewerUserId === undefined || seat.userId !== viewerUserId)
        let handle: string | null = null
        if (!seat.bot && seat.userId > 0) {
          try { handle = handleForUser(seat.userId, seat.name) }
          catch { handle = null }
        }
        return { sharing: seat.sharing ?? 'off', userId: seat.bot ? null : seat.userId, handle, name: seat.name, player: seat.player, host: seat.userId === this.host.userId, civilization: masked ? ('hidden' as const) : (seat.civilization ?? 'roman'), team: seat.team ?? seat.player, ready: seat.bot ? true : !!seat.ready, bot: seat.bot ?? null, connected: !this.disconnected.has(seat.userId) }
      }),
      outcome,
    }
  }
}

/** The HTTP statuses a refusal can carry. */
export type RefusalStatus = 401 | 403 | 404 | 409 | 413 | 422 | 429 | 503

export class RoomError extends Error {
  constructor(message: string, readonly status: RefusalStatus) { super(message) }
}

/** Restore a trusted full snapshot for server diagnostics and tests. */
export function sessionFromSnapshot(envelope: unknown): Session {
  return restore(envelope, PUBLISHED_RULES)
}
