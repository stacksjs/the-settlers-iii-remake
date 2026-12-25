export const CHAT_LENGTH = 240
export type ChatPolicy = 'all' | 'team' | 'off'
export type Audience = 'all' | 'team'
export interface ChatMessage { id: number, player: number, text: string, turn: number }
export type ChatHistory = Record<Audience, ChatMessage[]>

export function chatAudiences(policy: ChatPolicy, teamSize: number): Audience[] {
  const channels: Audience[] = []
  if (policy !== 'off' && teamSize > 1) channels.push('team')
  if (policy === 'all') channels.push('all')
  return channels
}

/** Requests can finish out of order. Keep the newest window of each conversation. */
export function newerChat(current: ChatHistory, incoming: ChatHistory): ChatHistory {
  const latest = (key: Audience) => (incoming[key].at(-1)?.id ?? 0) > (current[key].at(-1)?.id ?? 0) ? incoming[key] : current[key]
  return { team: latest('team'), all: latest('all') }
}

export function chatText(value: string): string {
  return value.replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ').replace(/\s+/gu, ' ').trim()
}
