import type { Race } from '@stacksjs/ts-game-engine/simulation/faction-names'
import { RACES } from '@stacksjs/ts-game-engine/simulation/faction-names'
import { ensurePlayerProfile } from '../Social/Store'
import { rooms, type Rooms } from './Rooms'

export interface QueueTicket {
  userId: number
  name: string
  civilization: Race
  elo: number
  joinedAt: number
}

export interface MatchedAssignment {
  code: string
  opponentName: string
  opponentElo: number
  createdAt: number
}

export type QuickMatchResult =
  | { status: 'queued', waiting: number, elo: number, window: number, elapsedSeconds: number }
  | { status: 'matched', code: string, opponentName: string, opponentElo: number, room: ReturnType<Rooms['get']> extends infer R ? R extends { describe: () => infer D } ? D & { you: number } : never : never }

const QUEUE_TTL_MS = 5 * 60_000
const ASSIGNMENT_TTL_MS = 2 * 60_000

/**
 * In-memory ELO-window 1v1 Quick-Match queue. Pairs two compatible queued commanders
 * automatically into a fair 180-degree Tournament Mirror skirmish room.
 */
export class MatchmakingQueue {
  private readonly waiting = new Map<number, QueueTicket>()
  private readonly matched = new Map<number, MatchedAssignment>()

  constructor(
    private readonly roomStore: Rooms = rooms,
    private readonly now: () => number = Date.now,
  ) {}

  private prune(): void {
    const ts = this.now()
    for (const [id, ticket] of this.waiting) {
      if (ts - ticket.joinedAt > QUEUE_TTL_MS) this.waiting.delete(id)
    }
    for (const [id, assign] of this.matched) {
      if (ts - assign.createdAt > ASSIGNMENT_TTL_MS) this.matched.delete(id)
    }
  }

  private eloWindow(ticket: QueueTicket, ts: number): number {
    const elapsedSec = Math.max(0, Math.floor((ts - ticket.joinedAt) / 1000))
    // V10: Cap QuickMatch ELO spread at 450 so new players aren't matched against 2400+ Imperators
    return Math.min(450, 200 + Math.floor(elapsedSec / 15) * 75)
  }

  enqueue(player: { id: number, name: string }, rawCiv?: unknown, eloOverride?: number): QuickMatchResult {
    this.prune()
    const ts = this.now()

    // If this commander was already paired while polling, deliver their match room immediately.
    const pending = this.matched.get(player.id)
    if (pending) {
      this.matched.delete(player.id)
      try {
        const room = this.roomStore.get(pending.code)
        const seat = room.seatOf(player.id)
        if (seat) {
          return {
            status: 'matched',
            code: pending.code,
            opponentName: pending.opponentName,
            opponentElo: pending.opponentElo,
            room: { ...room.describe(), you: seat.player },
          }
        }
      }
      catch { /* room expired, re-enqueue below */ }
    }

    const civilization: Race = RACES.includes(rawCiv as Race) ? rawCiv as Race : 'roman'
    let elo = eloOverride
    if (elo === undefined) {
      try {
        const profile = ensurePlayerProfile(player, false)
        elo = Number(profile.elo_rating ?? 1200) || 1200
      }
      catch { elo = 1200 }
    }

    const existing = this.waiting.get(player.id)
    const ticket: QueueTicket = existing
      ? { ...existing, civilization, elo }
      : { userId: player.id, name: player.name, civilization, elo, joinedAt: ts }
    this.waiting.set(player.id, ticket)

    const myWindow = this.eloWindow(ticket, ts)
    let bestOpponent: QueueTicket | null = null
    let bestDiff = Infinity
    for (const candidate of this.waiting.values()) {
      if (candidate.userId === player.id) continue
      const diff = Math.abs(candidate.elo - ticket.elo)
      const allowed = Math.max(myWindow, this.eloWindow(candidate, ts))
      if (diff <= allowed && diff < bestDiff) {
        bestDiff = diff
        bestOpponent = candidate
      }
    }

    if (bestOpponent) {
      this.waiting.delete(player.id)
      this.waiting.delete(bestOpponent.userId)
      const room = this.roomStore.create(
        { id: bestOpponent.userId, name: bestOpponent.name },
        undefined,
        {
          template: 'mirror',
          size: 'small',
          resources: 'medium',
          army: 'patrol',
          victory: 'elimination',
          maxPlayers: 2,
          civilization: bestOpponent.civilization,
          team: 1,
          isPublic: false,
          ranked: true,
          chat: 'all',
        },
      )
      this.roomStore.join(room.code, player, { civilization: ticket.civilization, team: 2 })
      this.matched.set(bestOpponent.userId, {
        code: room.code,
        opponentName: ticket.name,
        opponentElo: ticket.elo,
        createdAt: ts,
      })
      const mySeat = room.seatOf(player.id)!
      return {
        status: 'matched',
        code: room.code,
        opponentName: bestOpponent.name,
        opponentElo: bestOpponent.elo,
        room: { ...room.describe(), you: mySeat.player },
      }
    }

    return {
      status: 'queued',
      waiting: this.waiting.size,
      elo: ticket.elo,
      window: myWindow,
      elapsedSeconds: Math.max(0, Math.floor((ts - ticket.joinedAt) / 1000)),
    }
  }

  leave(userId: number): { left: boolean } {
    const hadWait = this.waiting.delete(userId)
    const hadMatch = this.matched.delete(userId)
    return { left: hadWait || hadMatch }
  }

  get size(): number {
    this.prune()
    return this.waiting.size
  }

  clear(): void {
    this.waiting.clear()
    this.matched.clear()
  }
}

export const quickMatchQueue = new MatchmakingQueue(rooms)
