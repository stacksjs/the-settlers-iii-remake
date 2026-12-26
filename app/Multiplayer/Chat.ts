import type { ChatHistory, ChatMessage } from '../../resources/game/match-chat'
import { CHAT_LENGTH, chatAudiences, chatText } from '../../resources/game/match-chat'
import type { Room } from './Room'
import { RoomError } from './Room'

/** Conversations live only as long as this room. Each team has its own history. */
export class Chat {
  private messages = new Map<number | 'all', ChatMessage[]>()
  private sent = new Map<number, number[]>()

  private access(room: Room, userId: number) {
    const seat = room.seatOf(userId)
    if (!seat) throw new RoomError('You are not in this match.', 403)
    if (room.status === 'lobby') throw new RoomError('The match has not started.', 409)
    const team = seat.team ?? seat.player
    const size = room.seats.filter(s => !s.bot && (s.team ?? s.player) === team).length
    return { player: seat.player, team, allowed: chatAudiences(room.chat, size) }
  }

  read(room: Room, userId: number): ChatHistory {
    const { team, allowed } = this.access(room, userId)
    const copy = (key: number | 'all') => (this.messages.get(key) ?? []).map(m => ({ ...m }))
    return { all: allowed.includes('all') ? copy('all') : [], team: allowed.includes('team') ? copy(team) : [] }
  }

  post(room: Room, userId: number, audience: unknown, value: unknown, now: number): number | undefined {
    const { player, team, allowed } = this.access(room, userId)
    if (room.status === 'over') throw new RoomError('This match has ended.', 409)
    if (audience !== 'all' && audience !== 'team') throw new RoomError('Choose a chat audience.', 422)
    if (!allowed.includes(audience)) {
      if (audience === 'team' && room.chat !== 'off') throw new RoomError('You need a starting teammate for team chat.', 403)
      throw new RoomError('The host disabled this chat audience.', 403)
    }
    if (typeof value !== 'string' || value.length > CHAT_LENGTH) throw new RoomError(`Enter up to ${CHAT_LENGTH} characters.`, 422)
    const text = chatText(value)
    if (!/[^\p{Cf}\s]/u.test(text)) throw new RoomError('Enter a message.', 422)
    const recent = (this.sent.get(player) ?? []).filter(at => now - at < 10000)
    if (recent.length >= 5) throw new RoomError('Please wait before sending more messages.', 429)
    this.sent.set(player, [...recent, now])
    const key = audience === 'team' ? team : 'all'
    const messages = this.messages.get(key) ?? []
    // Separate counters prevent another team's activity from leaving gaps.
    messages.push({ id: (messages.at(-1)?.id ?? 0) + 1, player, turn: room.turn, text })
    if (messages.length > 50) messages.shift()
    this.messages.set(key, messages)
    return audience === 'team' ? team : undefined
  }
}
