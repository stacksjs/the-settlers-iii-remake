import type { Audience } from './match-chat'
import { CHAT_LENGTH, chatText } from './match-chat'
import type { SandboxCommandId } from '@stacksjs/ts-game-engine/command/sandbox-commands'

/**
 * Tactical slash commands, classic Settlers quick-callouts, live settlement sitreps,
 * and clickable map coordinate pins (`[x, y]`) for in-game chat.
 */
export interface TacticalPin {
  x: number
  y: number
  label: string
}

export interface SitrepSnapshot {
  settlers: number
  soldiers: number
  buildings: number
  planks: number
  stone: number
  gold: number
  iron: number
  food: number
  tileX: number
  tileY: number
}

export interface QuickCallout {
  code: string
  shortcut: string
  label: string
  text: string
  audienceHint?: Audience
  includePin?: boolean
}

export const QUICK_CALLOUTS: readonly QuickCallout[] = [
  { code: '1', shortcut: '/1', label: 'Yes', text: 'Yes, understood.' },
  { code: '2', shortcut: '/2', label: 'No', text: 'Negative, hold off.' },
  { code: '3', shortcut: '/3', label: 'Need planks', text: 'Running low on planks & wood!' },
  { code: '4', shortcut: '/4', label: 'Need stone', text: 'Need stone for construction!' },
  { code: '5', shortcut: '/5', label: 'Need troops', text: 'Need soldiers to reinforce here!', audienceHint: 'team', includePin: true },
  { code: '6', shortcut: '/6', label: 'Attack!', text: 'Moving out to attack!', audienceHint: 'team', includePin: true },
  { code: '7', shortcut: '/7', label: 'Defend', text: 'Defending our frontier.', audienceHint: 'team', includePin: true },
  { code: '8', shortcut: '/8', label: 'GLHF', text: 'Good luck, have fun!', audienceHint: 'all' },
  { code: '9', shortcut: '/9', label: 'GG', text: 'Well played, GG!', audienceHint: 'all' },
]

const COMMAND_ALIASES: Record<string, string> = {
  '/gg': 'Well played, GG!',
  '/glhf': 'Good luck, have fun!',
  '/gl': 'Good luck, have fun!',
  '/yes': 'Yes, understood.',
  '/no': 'Negative, hold off.',
  '/wood': 'Need planks & wood for construction!',
  '/planks': 'Need planks & wood for construction!',
  '/stone': 'Need stone for new buildings!',
  '/gold': 'Minting gold — send ore or coal if you can spare it.',
  '/iron': 'Forging weapons — low on iron!',
  '/food': 'Miners need bread, fish, or meat!',
  '/trade': 'Ready to set up a marketplace or harbor trade route.',
  '/defend': 'Holding the line and reinforcing our border!',
  '/attack': 'Launching an assault — coordinate with me!',
}

export type ParsedChatInput
  = | { kind: 'send', audience?: Audience, text: string, pin?: TacticalPin }
    | { kind: 'local', lines: string[] }
    | { kind: 'sandbox', command: SandboxCommandId }
    | { kind: 'empty' }

const PIN_PATTERN = /\[(\d{1,3})\s*,\s*(\d{1,3})\]/
const FLARE_PATTERN = /\[FLARE:(attack|defend|assist)\]\s*\[(\d{1,3})\s*,\s*(\d{1,3})\]/i

export type TeamFlareKind = 'attack' | 'defend' | 'assist'

/** Formats a synchronized team flare message carrying kind and map tile coordinates. */
export function formatTeamFlareMessage(kind: TeamFlareKind, x: number, y: number): string {
  const label = kind === 'attack' ? 'Attack here!' : kind === 'defend' ? 'Defend this position!' : 'Need assistance here!'
  return `[FLARE:${kind}] [${Math.max(0, Math.round(x))}, ${Math.max(0, Math.round(y))}] ${label}`.slice(0, CHAT_LENGTH)
}

/** Parses an incoming synchronized team flare message into a live map beacon payload. */
export function parseTeamFlareMessage(text: string): { kind: TeamFlareKind, x: number, y: number } | null {
  const match = FLARE_PATTERN.exec(text)
  if (!match) return null
  const x = Number(match[2]), y = Number(match[3])
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x > 999 || y > 999) return null
  return { kind: match[1]!.toLowerCase() as TeamFlareKind, x, y }
}

/** Extracts the first tactical `[x, y]` map pin embedded in a chat message, if any. */
export function extractMapPin(text: string): TacticalPin | null {
  const match = PIN_PATTERN.exec(text)
  if (!match) return null
  const x = Number(match[1])
  const y = Number(match[2])
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x > 999 || y > 999) return null
  const label = text.replace(match[0], '').replace(/^[📍\s:-]+/, '').trim() || `Map tile ${x}, ${y}`
  return { x, y, label }
}

/** Splits a message into plain segments and clickable map coordinate chips. */
export function splitMessagePins(text: string): { kind: 'text' | 'pin', text: string, x?: number, y?: number }[] {
  const parts: { kind: 'text' | 'pin', text: string, x?: number, y?: number }[] = []
  const re = /\[(\d{1,3})\s*,\s*(\d{1,3})\]/g
  let cursor = 0
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    if (match.index > cursor) parts.push({ kind: 'text', text: text.slice(cursor, match.index) })
    parts.push({ kind: 'pin', text: match[0], x: Number(match[1]), y: Number(match[2]) })
    cursor = match.index + match[0].length
  }
  if (cursor < text.length) parts.push({ kind: 'text', text: text.slice(cursor) })
  return parts.length ? parts : [{ kind: 'text', text }]
}

/** Formats a live economy & military sitrep from the current settlement state. */
export function formatSitrep(snap: SitrepSnapshot, focus: 'full' | 'res' | 'army' = 'full'): string {
  if (focus === 'res') {
    return `Treasury: ${snap.planks} planks · ${snap.stone} stone · ${snap.iron} iron · ${snap.gold} gold · ${snap.food} food`
  }
  if (focus === 'army') {
    return `Forces: ${snap.soldiers} soldiers · ${snap.settlers} total settlers · ${snap.buildings} active buildings`
  }
  return `Sitrep: ${snap.settlers} settlers (${snap.soldiers} soldiers) · ${snap.buildings} buildings · ${snap.planks} planks, ${snap.stone} stone, ${snap.gold} gold`
}

/**
 * Resolves smart in-game chat syntax before sending:
 * - `/t <msg>` or `/team <msg>` routes to team chat
 * - `/all <msg>` or `/a <msg>` routes to all chat
 * - `/ping [note]` embeds the player's current map view coordinates `[x, y]`
 * - `/status`, `/res`, `/army` share a live settlement sitrep
 * - `/1`–`/9`, `/gg`, `/glhf`, `/attack`, `/defend`, `/wood`, `/stone`, etc. expand callouts
 * - `/help` prints the command guide locally without sending
 */
export function parseSmartChatInput(raw: string, snap?: SitrepSnapshot | null): ParsedChatInput {
  const clean = chatText(raw)
  if (!clean) return { kind: 'empty' }

  if (!clean.startsWith('/')) {
    const withPin = snap && clean.includes('@ping')
      ? clean.replace(/@ping\b/gi, `[${Math.round(snap.tileX)}, ${Math.round(snap.tileY)}]`)
      : clean
    const clipped = withPin.slice(0, CHAT_LENGTH)
    return { kind: 'send', text: clipped, pin: extractMapPin(clipped) ?? undefined }
  }

  const space = clean.indexOf(' ')
  const cmd = (space < 0 ? clean : clean.slice(0, space)).toLowerCase()
  const rest = space < 0 ? '' : clean.slice(space + 1).trim()

  if (cmd === '/help' || cmd === '/?') {
    return {
      kind: 'local',
      lines: [
        'Chat commands: /t <msg> (team), /all <msg> (everyone), /ping [note] (share map tile), /status, /res, /army',
        'Quick callouts: /1 Yes · /2 No · /3 Need planks · /4 Need stone · /5 Need troops · /6 Attack · /7 Defend · /8 GLHF · /9 GG',
        'Solo sandbox commands: /attackme · /mana · /fog · /spawn',
      ],
    }
  }

  if (cmd === '/attackme') return { kind: 'sandbox', command: 'attackme' }
  if (cmd === '/mana') return { kind: 'sandbox', command: 'mana' }
  if (cmd === '/fog') return { kind: 'sandbox', command: 'fog' }
  if (cmd === '/spawn') return { kind: 'sandbox', command: 'spawn' }

  if (cmd === '/t' || cmd === '/team') {
    if (!rest) return { kind: 'empty' }
    const inner = parseSmartChatInput(rest, snap)
    if (inner.kind === 'send') return { ...inner, audience: 'team' }
    return inner
  }

  if (cmd === '/a' || cmd === '/all') {
    if (!rest) return { kind: 'empty' }
    const inner = parseSmartChatInput(rest, snap)
    if (inner.kind === 'send') return { ...inner, audience: 'all' }
    return inner
  }

  if (cmd === '/flare') {
    if (!snap) return { kind: 'local', lines: ['Open a map first to drop a synchronized team flare.'] }
    const rawKind = rest.split(/\s+/)[0]?.toLowerCase()
    const kind: TeamFlareKind = rawKind === 'defend' || rawKind === 'assist' ? rawKind : 'attack'
    const text = formatTeamFlareMessage(kind, snap.tileX, snap.tileY)
    return { kind: 'send', audience: 'team', text, pin: extractMapPin(text) ?? undefined }
  }

  if (cmd === '/ping' || cmd === '/here' || cmd === '/loc') {
    if (!snap) return { kind: 'local', lines: ['Open a map first to share tile coordinates.'] }
    const x = Math.max(0, Math.round(snap.tileX))
    const y = Math.max(0, Math.round(snap.tileY))
    const note = rest || 'Look here!'
    const text = `[${x}, ${y}] ${note}`.slice(0, CHAT_LENGTH)
    return { kind: 'send', text, pin: { x, y, label: note } }
  }

  if (cmd === '/status' || cmd === '/sitrep' || cmd === '/res' || cmd === '/army') {
    if (!snap) return { kind: 'local', lines: ['No active settlement to report.'] }
    const focus = cmd === '/res' ? 'res' : cmd === '/army' ? 'army' : 'full'
    const text = formatSitrep(snap, focus).slice(0, CHAT_LENGTH)
    return { kind: 'send', text }
  }

  const numbered = QUICK_CALLOUTS.find(c => c.shortcut === cmd)
  if (numbered) {
    const pinPrefix = numbered.includePin && snap ? `[${Math.max(0, Math.round(snap.tileX))}, ${Math.max(0, Math.round(snap.tileY))}] ` : ''
    const suffix = rest ? ` ${rest}` : ''
    const text = `${pinPrefix}${numbered.text}${suffix}`.slice(0, CHAT_LENGTH)
    return {
      kind: 'send',
      audience: numbered.audienceHint,
      text,
      pin: extractMapPin(text) ?? undefined,
    }
  }

  const alias = COMMAND_ALIASES[cmd]
  if (alias) {
    const text = (rest ? `${alias} ${rest}` : alias).slice(0, CHAT_LENGTH)
    return { kind: 'send', text, pin: extractMapPin(text) ?? undefined }
  }

  // Unknown leading slash: treat as plain text so players can type "/shrug" or paths safely.
  const clipped = clean.slice(0, CHAT_LENGTH)
  return { kind: 'send', text: clipped, pin: extractMapPin(clipped) ?? undefined }
}
