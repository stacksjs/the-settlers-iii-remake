import { useBroadcastStream } from '@stacksjs/stx/composables'
import type { Sharing } from '@stacksjs/ts-game-engine/netcode/watch-frame'
import type { Audience, ChatHistory, ChatPolicy } from './match-chat'
import type { MatchSetup } from './match-setup'
import type { Race } from '@stacksjs/ts-game-engine/simulation/faction-names'
import type { MatchLink, MatchTurn } from './controller'

/**
 * The browser's side of an online match, over Stacks realtime: orders go to the
 * match's HTTP routes, and the server's turns arrive on its authenticated
 * broadcast stream. The controller sees only the `MatchLink` it is given.
 */
const MP_BASE = '/api/multiplayer'
const BASE = `${MP_BASE}/rooms`

interface Snapshot { turn: number, tick: number, envelope: unknown, you: number }
export interface RoomInfo {
  code: string
  status: 'lobby' | 'running' | 'paused' | 'over'
  blindDraft?: boolean
  series?: { game: number, bestOf: number, scores: Record<string, number> } | null
  vetoedMaps?: string[]
  seed: number | null
  turn: number
  maxPlayers: number
  setup: MatchSetup
  chat: ChatPolicy
  startProblem: string | null
  rules?: { id: string, version: string, digest: string }
  seats: { sharing: Sharing, userId?: number | null, handle?: string | null, name: string, player: number, host: boolean, civilization: Race | 'hidden', team: number, ready?: boolean, bot?: { difficulty: 'easy' | 'normal' | 'hard' } | null, connected?: boolean }[]
  outcome: Record<string, 'playing' | 'won' | 'lost'>
  you: number
}

const cookie = (name: string): string | null => {
  const hit = document.cookie.split('; ').find(part => part.startsWith(`${name}=`))
  if (!hit) return null
  const raw = hit.slice(name.length + 1)
  try { return decodeURIComponent(raw) }
  catch { return raw }
}

/** Every state-changing request carries the CSRF token the server issued; a first visit fetches one. */
let csrfRequest: Promise<void> | null = null
async function csrf(forceRefresh = false): Promise<string> {
  let token = forceRefresh ? null : cookie('X-CSRF-Token')
  if (!token) {
    csrfRequest ??= fetch('/login', { credentials: 'same-origin' }).then(() => {}, () => {}).finally(() => { csrfRequest = null })
    await csrfRequest
    token = cookie('X-CSRF-Token')
  }
  if (!token) throw new Error('The server did not issue a session token. Reload and try again.')
  return token
}

async function call<T>(method: string, path: string, body?: unknown, keepalive = false, base = BASE): Promise<T> {
  const payload = body === undefined ? undefined : JSON.stringify(body)
  const send = async (forceCsrf: boolean): Promise<Response> => {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (method !== 'GET') {
      headers['Content-Type'] = 'application/json'
      headers['X-CSRF-Token'] = keepalive && !forceCsrf
        ? (cookie('X-CSRF-Token') ?? await csrf())
        : await csrf(forceCsrf)
    }
    return fetch(`${base}${path}`, { method, credentials: 'same-origin', headers, keepalive, body: payload })
  }
  let response = await send(false)
  // A rotated or expired CSRF token during a long match refreshes once transparently.
  if (response.status === 419 && method !== 'GET' && !keepalive) response = await send(true)
  const text = await response.text()
  let data: unknown = null
  try { data = text ? JSON.parse(text) : null } catch { /* not JSON */ }
  if (!response.ok) {
    if (response.status === 401) throw new Error('Sign in to play online.')
    throw new Error((data as { message?: string } | null)?.message ?? `The server answered ${response.status}.`)
  }
  return data as T
}

export interface PublicRoomSummary {
  code: string
  status: 'lobby' | 'running'
  hostName: string
  hostCivilization: Race
  seatsFilled: number
  maxPlayers: number
  bots: number
  setup: MatchSetup
  sharing: boolean
  touched: number
}

export type QuickMatchResponse =
  | { status: 'queued', waiting: number, elo: number, window: number, elapsedSeconds: number }
  | { status: 'matched', code: string, opponentName: string, opponentElo: number, room: RoomInfo }

export const listPublicMatches = (): Promise<{ rooms: PublicRoomSummary[] }> => call('GET', '')
export const joinQuickMatch = (civilization: Race): Promise<QuickMatchResponse> => call('POST', '/quickmatch', { civilization }, false, MP_BASE)
export const leaveQuickMatch = (): Promise<{ left: boolean }> => call('DELETE', '/quickmatch', undefined, false, MP_BASE)
export const createMatch = (options?: Record<string, unknown>): Promise<RoomInfo> => call('POST', '', options)
export const joinMatch = (code: string, options?: Record<string, unknown>): Promise<RoomInfo> => call('POST', `/${encodeURIComponent(code)}/join`, options)
export const updateMatchSeat = (code: string, options: { civilization?: Race, team?: number, sharing?: Sharing, ready?: boolean, vetoTemplate?: string }): Promise<RoomInfo> => call('POST', `/${encodeURIComponent(code)}/seat`, options)
export const addMatchBot = (code: string, options: { civilization?: Race, team?: number, difficulty?: 'easy' | 'normal' | 'hard' }): Promise<RoomInfo> => call('POST', `/${encodeURIComponent(code)}/bots`, options)
export const removeMatchBot = (code: string, player: number): Promise<RoomInfo> => call('POST', `/${encodeURIComponent(code)}/bots/remove`, { player })
export const startMatch = (code: string): Promise<RoomInfo> => call('POST', `/${encodeURIComponent(code)}/start`)
export const rematchMatch = (code: string): Promise<RoomInfo> => call('POST', `/${encodeURIComponent(code)}/rematch`)
export const readChat = (code: string): Promise<ChatHistory> => call('GET', `/${encodeURIComponent(code)}/chat`)
export const postChat = (code: string, audience: Audience, text: string): Promise<ChatHistory> => call('POST', `/${encodeURIComponent(code)}/chat`, { audience, text })
export const leaveMatch = (code: string): Promise<{ left: boolean }> => call('POST', `/${encodeURIComponent(code)}/leave`)
export const showMatch = (code: string): Promise<RoomInfo> => call('GET', `/${encodeURIComponent(code)}`)
export const disconnectMatch = (code: string): Promise<RoomInfo> => call('POST', `/${encodeURIComponent(code)}/disconnect`)
export const reconnectMatch = (code: string, lastSeenTurn = -1): Promise<{ mode: 'turns' | 'snapshot', turns?: MatchTurn[], snapshot?: Snapshot, currentTurn?: number, status: RoomInfo['status'], you: number }> => call('POST', `/${encodeURIComponent(code)}/reconnect`, { lastSeenTurn })
/** A match as the server hands it to one of its players: sealed, so only that server can open it. */
export interface SealedMatchSave { version: 1, code: string, turn: number, sealed: string }
export const saveMatch = (code: string): Promise<SealedMatchSave> => call('GET', `/${encodeURIComponent(code)}/save`)
export const restoreMatch = (saveEnvelope: unknown): Promise<RoomInfo> => call('POST', '/restore', { save: saveEnvelope })

const KEPT_SAVE = 'the-settlers-iii-remake:match-save'
type Shelf = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const sealedSave = (value: unknown): SealedMatchSave | null => {
  const save = value as Partial<SealedMatchSave> | null
  return save && typeof save === 'object' && save.version === 1 && typeof save.code === 'string' && /^[A-Z0-9]{5}$/.test(save.code) && Number.isSafeInteger(save.turn) && save.turn! >= 0 && typeof save.sealed === 'string' && save.sealed.length > 0
    ? { version: 1, code: save.code, turn: save.turn!, sealed: save.sealed }
    : null
}
/** The saved match kept on this device, if there is a readable one. */
export function keptMatchSave(shelf: Shelf = localStorage): SealedMatchSave | null {
  try { return sealedSave(JSON.parse(shelf.getItem(KEPT_SAVE) ?? 'null')) }
  catch { return null }
}
/** Asks the server for the match as it stands and keeps it on this device, replacing an earlier one. */
export async function keepMatchSave(code: string, shelf: Shelf = localStorage, fetchSave: (code: string) => Promise<unknown> = saveMatch): Promise<SealedMatchSave> {
  const save = sealedSave(await fetchSave(code))
  if (!save) throw new Error('The server did not send a save of this match.')
  try { shelf.setItem(KEPT_SAVE, JSON.stringify(save)) }
  catch { throw new Error('This device has no room to keep the match. The earlier save, if any, is unchanged.') }
  return save
}
export function forgetMatchSave(shelf: Shelf = localStorage): void {
  try { shelf.removeItem(KEPT_SAVE) }
  catch { /* Nothing was kept. */ }
}
export const fetchMatchView = (code: string): Promise<unknown> => call('GET', `/${encodeURIComponent(code)}/view`)

/**
 * The lobby as a live view: every change to who is seated, and the host's start,
 * arrive on the room's stream. Returns a function that stops listening.
 */
export function watchLobby(code: string, onRoom: (room: RoomInfo | null) => void, onStart: () => void, onClosed: () => void = () => {}, onLobbyChat?: () => void): () => void {
  // A departure may renumber seats. The public broadcast has no personal
  // 'you' field, so re-read it privately and ignore stale responses.
  let revision = 0
  let closed = false
  function refresh(): void {
    const request = ++revision
    void showMatch(code).then(room => {
      if (closed || request !== revision) return
      onRoom(room)
      if (room.status === 'running' || room.status === 'paused') onStart()
    }).catch(() => { if (!closed && request === revision) onRoom(null) })
  }
  const stream = useBroadcastStream({
    request: (path, init) => fetch(path, { ...init, credentials: 'same-origin' }),
    endpoint: `${BASE}/${encodeURIComponent(code)}/stream`,
    onMessage: frame => {
      if (closed) return
      if (frame.event === 'lobby') refresh()
      if (frame.event === 'lobby-chat') onLobbyChat?.()
      if (frame.event === 'start') onStart()
      if (frame.event === 'closed') onClosed()
    },
    // A reconnect may have missed the start, so the lobby is read again.
    onConnected: () => { refresh(); onLobbyChat?.() },
  })
  return () => { closed = true; stream.close() }
}

/** The link the controller plays one match through. */
export function matchLink(code: string, player: number, refreshChat?: () => void): MatchLink {
  const id = encodeURIComponent(code)
  let stream: { close: () => void } | null = null
  let closed = false
  // Serialize player orders so rapid clicks always reach the server in FIFO order.
  let orderQueue: Promise<unknown> = Promise.resolve()
  const snapshot = (): Promise<Snapshot> => call('GET', `/${id}/snapshot`)
  return {
    player,
    async open(onTurn, onStatus, onNotice) {
      if (closed) throw new Error('Match connection closed.')
      const buffered: MatchTurn[] = []
      let deliver: ((turn: MatchTurn) => void) | null = null
      let connect: () => void = () => {}
      const connected = new Promise<void>(resolve => { connect = resolve })
      let first = true
      stream = useBroadcastStream({
        request: (path, init) => fetch(path, { ...init, credentials: 'same-origin' }),
        endpoint: `${BASE}/${id}/stream`,
        onMessage: frame => {
          if (closed) return
          if (frame.event === 'turn') { if (deliver) deliver(frame.data as MatchTurn); else buffered.push(frame.data as MatchTurn) }
          else if (frame.event === 'chat') refreshChat?.()
          else if (frame.event === 'paused') onNotice('Match paused while a player reconnects.')
          else if (frame.event === 'resumed') onNotice('All players reconnected. Match resumed.')
          else if (frame.event === 'error') onNotice(String((frame.data as { message?: string }).message ?? 'The match stopped.'))
          else if (frame.event === 'over') onNotice('The match is over.')
        },
        onConnected: () => { connect(); if (!closed) { refreshChat?.(); if (!first) onStatus(true) } first = false },
        onStatus: up => { if (!closed && !up && !first) onStatus(false) },
      })
      // Listening first and reading the seat snapshot second means no turn can fall between the two.
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        await Promise.race([connected, new Promise<void>(resolve => { timer = setTimeout(resolve, 8000) })])
      }
      finally { clearTimeout(timer) }
      if (closed) { stream?.close(); stream = null; throw new Error('Match connection closed.') }
      let world: Snapshot
      try { world = await snapshot() }
      catch (error) { stream?.close(); stream = null; throw error }
      if (closed) { stream?.close(); stream = null; throw new Error('Match connection closed.') }
      deliver = onTurn
      for (const turn of buffered.splice(0)) if (!closed && turn.n > world.turn) onTurn(turn)
      return { envelope: world.envelope, turn: world.turn }
    },
    async resync() {
      const world = await snapshot()
      return { envelope: world.envelope, turn: world.turn }
    },
    order(type, fields) {
      const next = orderQueue.then(() => {
        if (closed) throw new Error('Match connection closed.')
        return call('POST', `/${id}/orders`, { type, fields })
      })
      orderQueue = next.then(() => {}, () => {})
      return next.then(() => {})
    },
    // Sent as the page is hidden or closed, so the request must outlive the page.
    async away() { await call('POST', `/${id}/disconnect`, {}, true) },
    async back(lastSeenTurn) {
      const answer = await reconnectMatch(code, lastSeenTurn)
      if (answer.mode === 'turns') return { turns: answer.turns ?? [] }
      if (!answer.snapshot) throw new Error('The server did not send the match.')
      return { envelope: answer.snapshot.envelope, turn: answer.snapshot.turn }
    },
    close() { closed = true; stream?.close(); stream = null },
  }
}

/** Copies text for the player. Returns whether the browser allowed it. */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true }
  catch { return false }
}

/** The invite link a host shares: the lobby page with the code ready to join. */
export const spectatorLink = (code: string): string => `${location.origin}/watch?room=${encodeURIComponent(code)}`
export function enterSpectator(code: string): void { location.assign(spectatorLink(code)) }
export const inviteLink = (code: string): string => `${location.origin}/multiplayer?join=${encodeURIComponent(code)}`

/** Leaves the lobby for the match. A full page load, because the game owns the whole page. */
export function enterMatch(code: string): void { location.assign(`/play?room=${encodeURIComponent(code)}`) }
