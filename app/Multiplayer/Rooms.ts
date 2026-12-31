import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import process from 'node:process'
import { config } from '@stacksjs/config'
import { db, mutationCount } from '@stacksjs/database'
import { createBroadcastHub, emit, getServer } from '@stacksjs/realtime'
import { utcDateKey } from '../../resources/game/daily-challenge'
import { CHAT_LENGTH, chatText } from '../../resources/game/match-chat'
import type { LobbyChatMessage } from '../../resources/game/social'
import { awardSeasonRenown, grantOrBankEmpireCrate, incrementCommunityGoal, syncContractProgress } from '../Engagement/Store'
import { createRoomInviteFor, handleForUser, recordRankedMatchResult, registerRoomPresenceHooks } from '../Social/Store'
import { assertCleanUgcText, assertUserNotMuted } from '../Security/Moderation'
import { autoAdvanceTournamentByRoom } from '../Social/Tournaments'
import type { BotOptions, JoinOptions, ReconnectPayload, RoomOptions, Turn } from './Room'
import { Chat } from './Chat'
import { Room, RoomError, TURN_TICKS } from './Room'

/** Real time between turns: the turn's ticks at the rules' 20 ticks a second. */
export const TURN_MS = TURN_TICKS * 50
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const MAX_ROOMS = 200
const LOBBY_TTL_MS = 30 * 60_000
const OVER_TTL_MS = 10 * 60_000
const IDLE_TTL_MS = 6 * 60 * 60_000
/** How long a match waits for a player who left before it goes on without them. An engineering value. */
export const PAUSE_LIMIT_MS = 2 * 60_000
/** A sealed save is the whole world, encrypted and base64 encoded; anything longer is refused unread. */
const MAX_SEALED_CHARS = 24 * 1024 * 1024

/**
 * A network save as it leaves the server. The match itself is sealed with a
 * key only the server holds (AES-256-GCM), so a save can be kept by a player
 * and handed back, but not read for what the fog hides and not altered or
 * made up. Without an APP_KEY the key lasts for this process only.
 */
export interface SealedNetworkSave { version: 1, code: string, turn: number, sealed: string }
const RAW_SEAL_SECRET = String(config.app?.key || process.env.APP_KEY || '').trim()
if (!RAW_SEAL_SECRET && String(process.env.NODE_ENV || process.env.APP_ENV || '').toLowerCase() === 'production') {
  throw new Error('APP_KEY is required in production to seal multiplayer network saves.')
}
const SEAL_KEY = createHash('sha256').update('settlers:network-save:').update(RAW_SEAL_SECRET || randomBytes(32)).digest()

let settlementTableReady = false
function ensureMatchSettlementTable(): void {
  if (settlementTableReady) return
  try {
    db.unsafe(`
      CREATE TABLE IF NOT EXISTS "match_settlements" (
        "match_id" TEXT PRIMARY KEY,
        "code" TEXT NOT NULL,
        "settled_at" TEXT NOT NULL
      )
    `).execute()
    db.unsafe(`
      CREATE TABLE IF NOT EXISTS "mp_daily_bot_crates" (
        "user_id" INTEGER NOT NULL,
        "date_key" TEXT NOT NULL,
        "count" INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY ("user_id", "date_key")
      )
    `).execute()
    settlementTableReady = true
  }
  catch { /* allow in-memory tests if DB not initialized */ }
}

function seal(save: unknown): string {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', SEAL_KEY, iv)
  return Buffer.concat([iv, cipher.update(JSON.stringify(save), 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64')
}
function unseal(raw: unknown): unknown {
  const refused = new RoomError('This saved match was not issued by this server, or it has been altered.', 422)
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw refused
  const sealed = (raw as Record<string, unknown>).sealed
  if ((raw as Record<string, unknown>).version !== 1 || typeof sealed !== 'string' || sealed.length > MAX_SEALED_CHARS || !/^[A-Za-z0-9+/]+={0,2}$/.test(sealed)) throw refused
  const bytes = Buffer.from(sealed, 'base64')
  if (bytes.length < 12 + 16 + 2) throw refused
  try {
    const decipher = createDecipheriv('aes-256-gcm', SEAL_KEY, bytes.subarray(0, 12))
    decipher.setAuthTag(bytes.subarray(bytes.length - 16))
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(12, bytes.length - 16)), decipher.final()]).toString('utf8'))
  }
  catch { throw refused }
}

/** Private match and starting team channels. Only seated players may subscribe. */
function channel(code: string, team?: number, seat?: number): string {
  if (seat !== undefined) return `room.${code}.seat.${seat}`
  return team === undefined ? `room.${code}` : `room.${code}.team.${team}`
}
export const roomChannel = (code: string, team?: number, seat?: number): string => `private-${channel(code, team, seat)}`

/**
 * The matches this server process is running. Online matches use Stacks
 * realtime for delivery, which is a single-process contract: rooms live where
 * the broadcast hub does. Scaling beyond one process would need the
 * application-provided fan-out the realtime package describes.
 */
export class Rooms {
  private rooms = new Map<string, Room>()
  private timers = new Map<string, ReturnType<typeof setInterval>>()
  private pauses = new Map<string, ReturnType<typeof setTimeout>>()
  private ticking = new Set<string>()
  private reaper: ReturnType<typeof setInterval> | null = null

  private conversations = new WeakMap<Room, Chat>()
  private lobbyConversations = new WeakMap<Room, { messages: LobbyChatMessage[], sent: Map<number, number[]> }>()

  constructor(
    private readonly publish: (code: string, event: string, data: unknown, team?: number, seat?: number) => void = defaultPublish,
    private readonly now: () => number = Date.now,
  ) {}

  private chat(room: Room): Chat {
    let chat = this.conversations.get(room)
    if (!chat) {
      chat = new Chat()
      this.conversations.set(room, chat)
    }
    return chat
  }

  private lobbyChatState(room: Room): { messages: LobbyChatMessage[], sent: Map<number, number[]> } {
    let state = this.lobbyConversations.get(room)
    if (!state) {
      state = { messages: [], sent: new Map() }
      this.lobbyConversations.set(room, state)
    }
    return state
  }

  readLobbyChat(code: string, userId: number): LobbyChatMessage[] {
    const room = this.get(code)
    const seat = room.seatOf(userId)
    if (!seat) throw new RoomError('You are not in this lobby.', 403)
    return this.lobbyChatState(room).messages.map(m => ({ ...m }))
  }

  postLobbyChat(code: string, userId: number, value: unknown): LobbyChatMessage[] {
    const room = this.get(code)
    const seat = room.seatOf(userId)
    if (!seat) throw new RoomError('You are not in this lobby.', 403)
    assertUserNotMuted(userId)
    if (room.status !== 'lobby') throw new RoomError('The match has already started.', 409)
    if (room.chat === 'off') throw new RoomError('Chat is disabled for this room.', 403)
    if (typeof value !== 'string' || value.length > CHAT_LENGTH) throw new RoomError(`Enter up to ${CHAT_LENGTH} characters.`, 422)
    const text = assertCleanUgcText(chatText(value), 'Lobby message')
    if (!/[^\p{Cf}\s]/u.test(text)) throw new RoomError('Enter a message.', 422)
    const state = this.lobbyChatState(room)
    const now = this.now()
    const recent = (state.sent.get(seat.player) ?? []).filter(at => now - at < 10_000)
    if (recent.length >= 6) throw new RoomError('Please wait before sending more messages.', 429)
    state.sent.set(seat.player, [...recent, now])
    const handle = handleForUser(userId, seat.name)
    state.messages.push({
      id: (state.messages.at(-1)?.id ?? 0) + 1,
      player: seat.player,
      userId,
      name: seat.name,
      handle,
      text,
      createdAt: new Date(now).toISOString(),
    })
    if (state.messages.length > 50) state.messages.shift()
    this.publish(room.code, 'lobby-chat', {})
    return state.messages.map(m => ({ ...m }))
  }

  activeLobbyForUser(userId: number): string | null {
    for (const room of this.rooms.values()) {
      if (room.status === 'lobby' && room.seats.some(s => !s.bot && s.userId === userId)) return room.code
    }
    return null
  }

  isRoomJoinable(code: string): boolean {
    const room = this.rooms.get(code.trim().toUpperCase())
    return !!room && room.status === 'lobby' && room.seats.length < room.maxPlayers
  }

  /** Lists open public lobbies and live spectatable matches for the public lobby browser. */
  listPublicRooms() {
    this.reap()
    const list: {
      code: string
      status: 'lobby' | 'running'
      hostName: string
      hostCivilization: string
      seatsFilled: number
      maxPlayers: number
      bots: number
      setup: ReturnType<Room['describe']>['setup']
      sharing: boolean
      touched: number
    }[] = []
    for (const room of this.rooms.values()) {
      if (!room.isPublic) continue
      const desc = room.describe()
      const canJoin = room.status === 'lobby' && desc.seats.length < desc.maxPlayers
      const canWatch = room.status === 'running' && desc.seats.some(s => s.sharing === 'map')
      if (!canJoin && !canWatch) continue
      list.push({
        code: room.code,
        status: room.status === 'lobby' ? 'lobby' : 'running',
        hostName: room.host.name,
        hostCivilization: room.host.civilization ?? 'roman',
        seatsFilled: desc.seats.length,
        maxPlayers: desc.maxPlayers,
        bots: desc.seats.filter(s => !!s.bot).length,
        setup: desc.setup,
        sharing: desc.seats.some(s => s.sharing === 'map'),
        touched: room.touched,
      })
    }
    return list.sort((a, b) => Number(b.status === 'lobby') - Number(a.status === 'lobby') || b.touched - a.touched).slice(0, 30)
  }

  readChat(code: string, userId: number) {
    const room = this.get(code)
    return this.chat(room).read(room, userId)
  }

  postChat(code: string, userId: number, audience: unknown, text: unknown) {
    const room = this.get(code)
    const chat = this.chat(room)
    const team = chat.post(room, userId, audience, text, this.now())
    // The stream carries only a change notice. Each client reads its own permitted history.
    this.publish(room.code, 'chat', {}, team)
    return chat.read(room, userId)
  }

  create(host: { id: number, name: string }, seed?: number, options?: RoomOptions): Room {
    this.reap()
    let priorLobby: string | undefined
    let activeMatchesForHost = 0
    for (const existing of this.rooms.values()) {
      if (existing.status === 'lobby' && existing.host.userId === host.id) { priorLobby = existing.code }
      else if ((existing.status === 'running' || existing.status === 'paused') && existing.seatOf(host.id)) { activeMatchesForHost++ }
    }
    if (activeMatchesForHost >= 2) throw new RoomError('You already have 2 active online matches in progress. Finish one before starting another.', 429)
    if (this.rooms.size >= MAX_ROOMS && !priorLobby) throw new RoomError('The server is full of matches. Try again shortly.', 503)
    let code = ''
    do { code = Array.from(crypto.getRandomValues(new Uint8Array(5)), byte => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join('') } while (this.rooms.has(code))
    const room = new Room(code, host, seed ?? crypto.getRandomValues(new Uint32Array(1))[0]!, options, seed !== undefined)
    if (priorLobby) this.leave(priorLobby, host.id)
    this.rooms.set(code, room)
    this.watch()
    return room
  }

  get(code: string): Room {
    const room = this.rooms.get(code.trim().toUpperCase())
    if (!room) throw new RoomError('No match has that code.', 404)
    return room
  }

  join(code: string, user: { id: number, name: string }, options?: JoinOptions): Room {
    const room = this.get(code)
    room.join(user, options)
    this.publish(room.code, 'lobby', room.describe())
    return room
  }

  updateSeat(code: string, userId: number, options: JoinOptions): Room {
    const room = this.get(code)
    room.updateSeat(userId, options)
    this.publish(room.code, 'lobby', room.describe())
    return room
  }

  addBot(code: string, hostUserId: number, options: BotOptions = {}): Room {
    const room = this.get(code)
    room.addBot(hostUserId, options)
    this.publish(room.code, 'lobby', room.describe())
    return room
  }

  removeBot(code: string, hostUserId: number, playerNumber: number): Room {
    const room = this.get(code)
    room.removeBot(hostUserId, playerNumber)
    this.publish(room.code, 'lobby', room.describe())
    return room
  }

  /**
   * Leaves a lobby. A guest frees the seat for someone else; the host closes the match, since the code is theirs.
   * A match already running is not left this way: both seats stay held so the player can come back.
   */
  leave(code: string, userId: number): void {
    const room = this.get(code)
    if (!room.seatOf(userId) || room.status !== 'lobby') return
    if (room.host.userId === userId) { this.publish(room.code, 'closed', { message: 'The host closed the match.' }); this.drop(room.code); return }
    room.leave(userId)
    this.publish(room.code, 'lobby', room.describe())
  }

  start(code: string, userId: number): Room {
    const room = this.get(code)
    room.start(userId)
    this.publish(room.code, 'start', room.describe())
    this.startClock(room)
    return room
  }

  /** Pauses an active match when a seated player disconnects or backgrounds the app. */
  disconnect(code: string, userId: number): Room {
    const room = this.get(code)
    room.markDisconnected(userId)
    if (room.status !== 'paused') return room
    this.stopClock(room.code)
    // One player cannot hold a match for good: after the limit it goes on without whoever is still away.
    if (!this.pauses.has(room.code)) {
      const limit = setTimeout(() => this.expirePause(room.code), PAUSE_LIMIT_MS)
      ;(limit as { unref?: () => void }).unref?.()
      this.pauses.set(room.code, limit)
    }
    this.publish(room.code, 'paused', room.describe())
    return room
  }

  /** Ends a pause that has run its limit. Players still away stay seated and can come back at any time. */
  expirePause(code: string): boolean {
    this.clearPause(code)
    const room = this.rooms.get(code)
    if (!room?.endPause()) return false
    this.startClock(room)
    this.publish(room.code, 'resumed', room.describe())
    return true
  }

  private clearPause(code: string): void {
    const limit = this.pauses.get(code)
    if (limit) clearTimeout(limit)
    this.pauses.delete(code)
  }

  /** Reconnects a seated player, resuming the match clock when all seats are connected again. */
  reconnect(code: string, userId: number, lastSeenTurn = -1): { payload: ReconnectPayload, room: Room } {
    const room = this.get(code)
    const wasPaused = room.status === 'paused'
    const payload = room.reconnect(userId, lastSeenTurn)
    if (wasPaused && room.status === 'running') {
      this.clearPause(room.code)
      this.startClock(room)
      this.publish(room.code, 'resumed', room.describe())
    }
    return { payload, room }
  }

  /** Exports the match for a seated player, sealed so that only this server can open it. */
  networkSave(code: string, userId: number): SealedNetworkSave {
    const room = this.get(code)
    if (!room.seatOf(userId)) throw new RoomError('You are not in this match.', 403)
    const save = room.networkSave()
    return { version: 1, code: save.code, turn: save.turn, sealed: seal(save) }
  }

  /**
   * Puts a match this server exported back into play for one of its players.
   * Only a save this server sealed is accepted, so the world, the seats and
   * the code are the server's own, and a match that is still held here is
   * never replaced by an older copy of itself.
   */
  restoreMatch(user: { id: number, name: string }, rawSave: unknown): Room {
    this.reap()
    if (this.rooms.size >= MAX_ROOMS) throw new RoomError('The server is full of matches. Try again shortly.', 503)
    const room = Room.fromNetworkSave(unseal(rawSave))
    if (!room.seatOf(user.id)) {
      room.close()
      throw new RoomError('You are not seated in this saved match.', 403)
    }
    if (this.rooms.has(room.code)) {
      room.close()
      throw new RoomError('This match is still held by the server. Rejoin it instead of restoring a save.', 409)
    }
    if (room.status === 'over') {
      room.close()
      throw new RoomError('Completed matches cannot be restored into active play.', 409)
    }
    let activeMatchesForUser = 0
    for (const existing of this.rooms.values()) {
      if ((existing.status === 'running' || existing.status === 'paused') && existing.seatOf(user.id)) activeMatchesForUser++
    }
    if (activeMatchesForUser >= 2) {
      room.close()
      throw new RoomError('You already have 2 active online matches in progress.', 429)
    }
    try {
      ensureMatchSettlementTable()
      const settled = db.unsafe('SELECT "match_id" FROM "match_settlements" WHERE "match_id" = ? LIMIT 1', [room.matchId]).execute() as unknown as { match_id?: string }[]
      if (Array.isArray(settled) && settled[0]?.match_id) {
        room.close()
        throw new RoomError('This match has already concluded and been settled.', 409)
      }
    }
    catch (err) {
      if (err instanceof RoomError) throw err
    }
    this.rooms.set(room.code, room)
    this.watch()
    if (room.status === 'running') this.startClock(room)
    else if (room.status === 'paused' && !this.pauses.has(room.code)) {
      const limit = setTimeout(() => this.expirePause(room.code), PAUSE_LIMIT_MS)
      ;(limit as { unref?: () => void }).unref?.()
      this.pauses.set(room.code, limit)
    }
    this.publish(room.code, 'resumed', room.describe())
    return room
  }

  private startClock(room: Room): void {
    this.stopClock(room.code)
    this.timers.set(room.code, setInterval(() => this.tick(room), TURN_MS))
  }

  private stopClock(code: string): void {
    const timer = this.timers.get(code)
    if (timer) clearInterval(timer)
    this.timers.delete(code)
  }

  /** One turn of one match, published to its channel. A failing simulation ends the match instead of the process. */
  tick(room: Room): Turn | null {
    if (this.ticking.has(room.code)) return null
    this.ticking.add(room.code)
    try {
      const turn = room.step()
      for (const seat of room.seats) {
        if (seat.bot) continue
        this.publish(room.code, 'turn', room.turnFor(seat.userId), undefined, seat.player)
      }
      if (room.status === 'over') void this.finish(room)
      return turn
    }
    catch (error) {
      room.status = 'over'
      room.touched = this.now()
      this.publish(room.code, 'error', { message: error instanceof Error ? error.message : 'The match stopped.' })
      void this.finish(room, true)
      return null
    }
    finally {
      this.ticking.delete(room.code)
    }
  }

  /** Opens a fresh lobby reusing a finished match's settings, advancing Best-of-3 series scores, and inviting former opponents. */
  rematch(code: string, user: { id: number, name: string }): Room {
    const prior = this.get(code)
    const ownSeat = prior.seatOf(user.id)
    if (!ownSeat) throw new RoomError('You were not in that match.', 403)
    const scores: Record<string, number> = { ...(prior.options.series?.scores ?? {}) }
    for (const seat of prior.seats) {
      scores[seat.name] ??= 0
      if (prior.outcomeOf(seat.player) === 'won') scores[seat.name] = (scores[seat.name] ?? 0) + 1
    }
    const prevGame = prior.options.series?.game ?? 1
    const bestOf = prior.options.series?.bestOf ?? 3
    const next = this.create(user, undefined, {
      ...prior.options,
      civilization: ownSeat.civilization ?? 'roman',
      team: ownSeat.team ?? 1,
      series: { game: prevGame + 1, bestOf, scores },
    })
    for (const seat of prior.seats) {
      if (seat.bot) {
        try { next.addBot(user.id, { civilization: seat.civilization ?? 'roman', team: seat.team ?? 2, difficulty: seat.bot.difficulty }) }
        catch { /* room capacity or rules guard */ }
        continue
      }
      if (seat.userId === user.id || seat.userId <= 0) continue
      void Promise.resolve(createRoomInviteFor(user, seat.userId, next.code, `Series Game ${prevGame + 1}/${bestOf} rematch from ${prior.code}`)).catch(() => {})
    }
    return next
  }

  private async finish(room: Room, aborted = false): Promise<void> {
    this.clearPause(room.code)
    const timer = this.timers.get(room.code)
    if (timer) clearInterval(timer)
    this.timers.delete(room.code)
    const desc = room.describe()
    if (aborted) {
      this.publish(room.code, 'over', desc)
      return
    }
    // Persist match_id settlement so sealed-save replays can NEVER re-award ELO, Renown, or Supply Crates
    ensureMatchSettlementTable()
    let alreadySettled = false
    try {
      const claim = await db.unsafe(
        'INSERT OR IGNORE INTO "match_settlements" ("match_id", "code", "settled_at") VALUES (?, ?, ?)',
        [room.matchId, room.code, new Date(this.now()).toISOString()],
      ).execute()
      if (mutationCount(claim) <= 0) alreadySettled = true
    }
    catch { /* fall through in pure in-memory unit tests */ }
    if (alreadySettled) {
      this.publish(room.code, 'over', desc)
      return
    }

    const humanWinners = room.seats.filter(s => !s.bot && s.userId > 0 && desc.outcome[s.player] === 'won').map(s => ({ id: s.userId, name: s.name }))
    const humanLosers = room.seats.filter(s => !s.bot && s.userId > 0 && desc.outcome[s.player] === 'lost').map(s => ({ id: s.userId, name: s.name }))
    // V10: Restrict Ranked ELO to QuickMatch (`isRanked`) or public non-workshop matches (>= 60 turns) to block private win-trading
    const isRankedEligible = (room.isRanked || room.isPublic) && desc.setup.kind !== 'workshop' && room.turn >= 60
    if (isRankedEligible && humanWinners.length && humanLosers.length) {
      try { recordRankedMatchResult(humanWinners, humanLosers) }
      catch { /* never block match completion */ }
    }
    if (humanWinners.length > 0 && room.turn >= 12) {
      void autoAdvanceTournamentByRoom(room.code, humanWinners[0]!.name).catch(() => {})
    }
    // Award Eternal Empire Supply Crates, Season Renown, Community Goal & multiplayer contract credit
    // only for legitimate non-trivial matches (turn >= 12) and cap bot-match crates at 3/day per player.
    const matchTitle = desc.setup.kind === 'workshop' ? desc.setup.title : `Online Match ${room.code}`
    const hasBots = room.seats.some(s => !!s.bot)
    const isCoopVsAi = hasBots && humanWinners.length > 0 && humanLosers.length === 0
    const rewardsEligible = room.turn >= 12
    const todayKey = utcDateKey(new Date(this.now()))
    for (const seat of room.seats) {
      if (seat.bot || seat.userId <= 0) continue
      const outcome = desc.outcome[seat.player]
      if (outcome !== 'won' && outcome !== 'lost') continue
      const won = outcome === 'won'
      try {
        if (rewardsEligible) {
          awardSeasonRenown(seat.userId, won ? 60 : 20, won ? 'multiplayer_victory' : 'multiplayer_match')
          if (won) incrementCommunityGoal('daily_wins', 1)
          // V10: Apply the 3/day Supply Crate cap to ALL multiplayer matches (PvP & Co-op) to block crate farming
          let allowCrate = true
          try {
            await db.unsafe('INSERT OR IGNORE INTO "mp_daily_bot_crates" ("user_id", "date_key", "count") VALUES (?, ?, 0)', [seat.userId, todayKey]).execute()
            const bump = await db.unsafe(
              'UPDATE "mp_daily_bot_crates" SET "count" = "count" + 1 WHERE "user_id" = ? AND "date_key" = ? AND "count" < 3',
              [seat.userId, todayKey],
            ).execute()
            if (mutationCount(bump) <= 0) allowCrate = false
          }
          catch { /* allow if table unavailable */ }
          if (allowCrate) {
            grantOrBankEmpireCrate(seat.userId, {
              source: `mp:${room.matchId}:${seat.userId}`,
              label: won
                ? (isCoopVsAi ? `Co-op Victory Crate (${matchTitle})` : `Multiplayer Victory Crate (${matchTitle})`)
                : `Multiplayer Spoils Crate (${matchTitle})`,
              planks: won ? 110 : 45,
              stone: won ? 85 : 35,
              gold: won ? 35 : 12,
              manna: won ? 20 : 8,
              relicShards: won ? 15 : 5,
              hasteMinutes: won ? 20 : 5,
            })
          }
        }
        void syncContractProgress(
          { id: seat.userId, name: seat.name },
          {
            isMultiplayer: true,
            outcome: won ? 'won' : 'lost',
            civilization: seat.civilization ?? 'roman',
          },
          undefined,
          { trustedServer: true },
        ).catch(() => {})
      }
      catch { /* never block match completion */ }
    }
    this.publish(room.code, 'over', desc)
  }

  private drop(code: string): void {
    this.clearPause(code)
    const timer = this.timers.get(code)
    if (timer) clearInterval(timer)
    this.timers.delete(code)
    this.rooms.get(code)?.close()
    this.rooms.delete(code)
    if (this.rooms.size === 0 && this.reaper) {
      clearInterval(this.reaper)
      this.reaper = null
    }
  }

  private watch(): void {
    if (this.reaper) return
    this.reaper = setInterval(() => this.reap(), 60_000)
    ;(this.reaper as { unref?: () => void }).unref?.()
  }

  reap(now = Date.now()): void {
    for (const [code, room] of this.rooms) {
      const idle = now - room.touched
      if ((room.status === 'lobby' && idle > LOBBY_TTL_MS) || (room.status === 'over' && idle > OVER_TTL_MS) || idle > IDLE_TTL_MS) this.drop(code)
    }
  }

  /** Stops every timer. Used when the process shuts down and between tests. */
  dispose(): void {
    for (const code of [...this.rooms.keys()]) this.drop(code)
    if (this.reaper) clearInterval(this.reaper)
    this.reaper = null
  }

  get size(): number { return this.rooms.size }
}

// The host can open the first stream before anyone joins or publishes an event.
export function ensureRoomBroadcasts(): void {
  if (!getServer()) createBroadcastHub()
}

function defaultPublish(code: string, event: string, data: unknown, team?: number, seat?: number): void {
  ensureRoomBroadcasts()
  emit(channel(code, team, seat), event, data, { private: true })
}

export const rooms = new Rooms()

// W1: Broadcast graceful restart notice & clean timers on SIGTERM/SIGINT so deploys don't silently hang SSE clients
let roomShutdownHooked = false
if (!roomShutdownHooked && process.env.NODE_ENV !== 'test') {
  roomShutdownHooked = true
  const onDrain = () => {
    try {
      for (const pub of rooms.listPublicRooms()) {
        defaultPublish(pub.code, 'server:restarting', { message: 'Server is restarting briefly — please save or reconnect in a moment.' })
      }
      rooms.dispose()
    }
    catch { /* best effort on shutdown */ }
  }
  process.once('SIGTERM', onDrain)
  process.once('SIGINT', onDrain)
}

registerRoomPresenceHooks({
  activeLobbyForUser: userId => rooms.activeLobbyForUser(userId),
  isRoomJoinable: code => rooms.isRoomJoinable(code),
})
