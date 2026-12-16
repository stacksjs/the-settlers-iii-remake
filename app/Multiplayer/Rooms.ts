import { createBroadcastHub, emit, getServer } from '@stacksjs/realtime'
import type { JoinOptions, NetworkSaveEnvelope, ReconnectPayload, RoomOptions, Turn } from './Room'
import { Room, RoomError, TURN_TICKS } from './Room'

/** Real time between turns: the turn's ticks at the rules' 20 ticks a second. */
export const TURN_MS = TURN_TICKS * 50
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const MAX_ROOMS = 200
const LOBBY_TTL_MS = 30 * 60_000
const OVER_TTL_MS = 10 * 60_000
const IDLE_TTL_MS = 6 * 60 * 60_000

/** The private channel every message of one match travels on. Only seated players may subscribe. */
export const roomChannel = (code: string): string => `private-room.${code}`

/**
 * The matches this server process is running. Online matches use Stacks
 * realtime for delivery, which is a single-process contract: rooms live where
 * the broadcast hub does. Scaling beyond one process would need the
 * application-provided fan-out the realtime package describes.
 */
export class Rooms {
  private rooms = new Map<string, Room>()
  private timers = new Map<string, ReturnType<typeof setInterval>>()
  private reaper: ReturnType<typeof setInterval> | null = null

  constructor(private readonly publish: (code: string, event: string, data: unknown) => void = defaultPublish) {}

  create(host: { id: number, name: string }, seed?: number, options?: RoomOptions): Room {
    this.reap()
    if (this.rooms.size >= MAX_ROOMS) throw new RoomError('The server is full of matches. Try again shortly.', 503)
    for (const existing of this.rooms.values()) if (existing.status === 'lobby' && existing.host.userId === host.id) { this.drop(existing.code); break }
    let code = ''
    do { code = Array.from(crypto.getRandomValues(new Uint8Array(5)), byte => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join('') } while (this.rooms.has(code))
    const room = new Room(code, host, seed ?? crypto.getRandomValues(new Uint32Array(1))[0]!, options)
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
    this.stopClock(room.code)
    this.publish(room.code, 'paused', room.describe())
    return room
  }

  /** Reconnects a seated player, resuming the match clock when all seats are connected again. */
  reconnect(code: string, userId: number, lastSeenTurn = -1): { payload: ReconnectPayload, room: Room } {
    const room = this.get(code)
    const wasPaused = room.status === 'paused'
    const payload = room.reconnect(userId, lastSeenTurn)
    if (wasPaused && room.status === 'running') {
      this.startClock(room)
      this.publish(room.code, 'resumed', room.describe())
    }
    return { payload, room }
  }

  /** Exports a verified authoritative network save for a seated player. */
  networkSave(code: string, userId: number): NetworkSaveEnvelope {
    const room = this.get(code)
    if (!room.seatOf(userId)) throw new RoomError('You are not in this match.', 403)
    return room.networkSave()
  }

  /** Restores a previously exported network save back into the live registry for a seated player. */
  restoreMatch(user: { id: number, name: string }, rawSave: unknown): Room {
    this.reap()
    if (this.rooms.size >= MAX_ROOMS) throw new RoomError('The server is full of matches. Try again shortly.', 503)
    const room = Room.fromNetworkSave(rawSave)
    if (!room.seatOf(user.id)) {
      room.close()
      throw new RoomError('You are not seated in this saved match.', 403)
    }
    if (this.rooms.has(room.code)) this.drop(room.code)
    this.rooms.set(room.code, room)
    this.watch()
    if (room.status === 'running') this.startClock(room)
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
    try {
      const turn = room.step()
      this.publish(room.code, 'turn', turn)
      if (room.status === 'over') this.finish(room)
      return turn
    }
    catch (error) {
      this.publish(room.code, 'error', { message: error instanceof Error ? error.message : 'The match stopped.' })
      this.finish(room)
      return null
    }
  }

  private finish(room: Room): void {
    const timer = this.timers.get(room.code)
    if (timer) clearInterval(timer)
    this.timers.delete(room.code)
    this.publish(room.code, 'over', room.describe())
  }

  private drop(code: string): void {
    const timer = this.timers.get(code)
    if (timer) clearInterval(timer)
    this.timers.delete(code)
    this.rooms.get(code)?.close()
    this.rooms.delete(code)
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

function defaultPublish(code: string, event: string, data: unknown): void {
  // The broadcast hub runs inside this process; it is created on first use.
  if (!getServer()) createBroadcastHub()
  emit(`room.${code}`, event, data, { private: true })
}

export const rooms = new Rooms()
