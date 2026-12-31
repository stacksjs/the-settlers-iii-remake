/**
 * Typed browser & native client SDK for Daily Engagement, Royal Chronicle Seasons,
 * Royal Herald Inbox, Notification Preferences, and opt-in Web Push (VAPID).
 */

import type { DailyChallenge, DailyStreakState } from './daily-challenge'
import type { ContractTelemetryInput, DailyContract } from './daily-contracts'
import type { HeraldDispatch } from './empire-story'
import type { Race } from '@stacksjs/ts-game-engine/simulation/faction-names'
import type { CelestialSeasonSpec } from './seasons'
import type { TournamentBracket } from './tournament'

export interface DailyTrialBoardEntry {
  id: number
  rank: number
  userId: number
  playerName: string
  playerHandle?: string
  civilization: Race
  score: number
  durationSeconds: number
  medal: string
  settlers: number
  goldBars: number
  highscoreId: number
  hasReplay?: boolean
  createdAt: string
}

export interface DailyHubContractItem {
  slotKey: string
  contract: DailyContract
  progress: number
  target: number
  completed: boolean
  claimed: boolean
  rewardRenown: number
}

export interface DailyHubResponse {
  today: DailyChallenge & { countdownMs: number }
  heraldDispatch: HeraldDispatch
  streak: DailyStreakState | null
  checkedInToday: boolean
  contracts: DailyHubContractItem[]
  rerollsRemaining: number
  weeklyDecree: {
    weekKey: string
    id: string
    title: string
    tagline: string
    steps: Array<{ id: string, label: string, target: number, progress: number, completed: boolean }>
    allCompleted: boolean
    claimed: boolean
    rewardRenown: number
  }
  communityGoal: {
    weekKey: string
    eraId: CelestialSeasonSpec['eraId']
    chapterIndex: number
    chapterTitle: string
    loreSnippet: string
    title: string
    metricLabel: string
    currentValue: number
    targetValue: number
    participants: number
    festivalActive: boolean
  }
  spotlight: {
    dateKey: string
    workshopMapId: number
    title: string
    authorUserId: number
    authorName: string
    authorHandle?: string
    plays: number
  } | null
  season: CelestialSeasonSpec & {
    renown: number
    tier: number
    paragonLevel?: number
    nextTierRenown: number
    claimableTiers: number[]
    claimedTiers: number[]
    unlockedCosmetics: string[]
  }
  eraArchives?: Array<{
    seasonId: string
    seasonName: string
    finalTier: number
    finalRenown: number
    peakStreak: number
    trophyLabel: string
    archivedAt: string
  }>
  dailyBoard: {
    entries: DailyTrialBoardEntry[]
    friends: DailyTrialBoardEntry[]
    yesterdayPodium: DailyTrialBoardEntry[]
    participantCount: number
  }
  archiveDates: string[]
  flags: Record<string, boolean>
}

export interface InboxItem {
  id: number
  type: string
  data: {
    title?: string
    body?: string
    url?: string
    [key: string]: unknown
  }
  readAt: string | null
  createdAt: string
}

export interface NotificationPrefsMatrix {
  categories: Record<string, { database: boolean, push: boolean, email: boolean }>
  timezone: string
  locale: 'en' | 'de' | 'pl' | 'fr'
  quietHoursStart: string
  quietHoursEnd: string
  urgentRaidBypassQuiet: boolean
  pushDevices: Array<{ id: number, platform: string, driver: string, created_at: string }>
}

let nativeApiBaseUrl = ''
let cachedNativeAuthToken: string | null = null
const NATIVE_TOKEN_KEY = 'settlers-native-auth-token-v1'

interface CraftSecureStorage {
  getItem?: (key: string) => Promise<string | null> | string | null
  setItem?: (key: string, value: string) => Promise<void> | void
  removeItem?: (key: string) => Promise<void> | void
}

function craftSecureStorage(): CraftSecureStorage | null {
  const craft = (globalThis as { craft?: { secureStorage?: CraftSecureStorage } }).craft
  return craft?.secureStorage ?? null
}

/** Returns the cached Bearer auth token for Craft native hosts (or reads from storage). */
export function getNativeAuthToken(): string | null {
  if (cachedNativeAuthToken) return cachedNativeAuthToken
  try {
    const ss = craftSecureStorage()
    if (ss?.getItem) {
      const val = ss.getItem(NATIVE_TOKEN_KEY)
      if (typeof val === 'string' && val.trim()) {
        cachedNativeAuthToken = val.trim()
        return cachedNativeAuthToken
      }
    }
    if (typeof localStorage !== 'undefined') {
      const ls = localStorage.getItem(NATIVE_TOKEN_KEY)
      if (ls && ls.trim()) {
        cachedNativeAuthToken = ls.trim()
        return cachedNativeAuthToken
      }
    }
  }
  catch { /* ignore storage restrictions */ }
  return null
}

/** Asynchronously hydrates the cached native Bearer token from Craft SecureStorage on boot. */
export async function hydrateNativeAuthToken(): Promise<string | null> {
  if (cachedNativeAuthToken) return cachedNativeAuthToken
  try {
    const ss = craftSecureStorage()
    if (ss?.getItem) {
      const val = await Promise.resolve(ss.getItem(NATIVE_TOKEN_KEY))
      if (typeof val === 'string' && val.trim()) {
        cachedNativeAuthToken = val.trim()
        return cachedNativeAuthToken
      }
    }
  }
  catch { /* ignore */ }
  return getNativeAuthToken()
}

/** Persists or clears the Bearer token for Craft native hosts. */
export function setNativeAuthToken(token: string | null): void {
  const clean = token?.trim() || null
  cachedNativeAuthToken = clean
  try {
    const ss = craftSecureStorage()
    if (ss) {
      if (clean) void Promise.resolve(ss.setItem?.(NATIVE_TOKEN_KEY, clean))
      else void Promise.resolve(ss.removeItem?.(NATIVE_TOKEN_KEY))
    }
    if (typeof localStorage !== 'undefined') {
      if (clean) localStorage.setItem(NATIVE_TOKEN_KEY, clean)
      else localStorage.removeItem(NATIVE_TOKEN_KEY)
    }
  }
  catch { /* ignore */ }
}

/** Configures an explicit HTTPS/localhost API origin for Craft native shells where `window.location` is not the web host. */
export function setEngagementApiBaseUrl(baseUrl: string): void {
  nativeApiBaseUrl = baseUrl.trim().replace(/\/+$/, '')
}

function resolveApiUrl(url: string): string {
  if (!url.startsWith('/')) return url
  if (nativeApiBaseUrl) return `${nativeApiBaseUrl}${url}`
  if (typeof window !== 'undefined') {
    const custom = (window as unknown as { __SETTLERS_API_BASE__?: string }).__SETTLERS_API_BASE__
    if (typeof custom === 'string' && custom.trim()) return `${custom.trim().replace(/\/+$/, '')}${url}`
  }
  return url
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null
  const hit = document.cookie.split('; ').find(part => part.startsWith(`${name}=`))
  if (!hit) return null
  const raw = hit.slice(name.length + 1)
  try { return decodeURIComponent(raw) } catch { return raw }
}

let csrfPromise: Promise<void> | null = null
async function ensureCsrf(force = false): Promise<string> {
  let token = force ? null : readCookie('X-CSRF-Token')
  if (!token && typeof fetch !== 'undefined') {
    csrfPromise ??= fetch(resolveApiUrl('/login'), { credentials: 'same-origin' }).then(() => {}, () => {}).finally(() => { csrfPromise = null })
    await csrfPromise
    token = readCookie('X-CSRF-Token')
  }
  return token ?? ''
}

export async function engagementApi<T>(method: string, url: string, body?: unknown): Promise<T> {
  const payload = body === undefined ? undefined : JSON.stringify(body)
  const bearer = getNativeAuthToken()
  const sendReq = async (forceCsrf: boolean): Promise<Response> => {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (bearer) headers.Authorization = `Bearer ${bearer}`
    if (method !== 'GET') {
      headers['Content-Type'] = 'application/json'
      if (!bearer) {
        const token = await ensureCsrf(forceCsrf)
        if (token) headers['X-CSRF-Token'] = token
      }
    }
    return fetch(resolveApiUrl(url), { method, credentials: 'same-origin', headers, body: payload })
  }
  let res = await sendReq(false)
  if (res.status === 419 && method !== 'GET' && !bearer) res = await sendReq(true)
  const text = await res.text()
  let data: unknown = null
  try { data = text ? JSON.parse(text) : null } catch { /* ignore */ }
  if (!res.ok) {
    if (res.status === 401) throw new Error('Sign in to sync your Daily Frontier progress.')
    throw new Error((data as { message?: string } | null)?.message ?? `Request failed (${res.status}).`)
  }
  return data as T
}

export const fetchDailyHub = (dateKey?: string): Promise<DailyHubResponse> =>
  engagementApi('GET', `/api/engagement/hub${dateKey ? `?date=${encodeURIComponent(dateKey)}` : ''}`)

export const fetchDailyTrialBoard = (dateKey: string, scope: 'global' | 'friends' = 'global'): Promise<{ dateKey: string, entries: DailyTrialBoardEntry[], participantCount: number }> =>
  engagementApi('GET', `/api/engagement/daily-trial/leaderboard?date=${encodeURIComponent(dateKey)}&scope=${scope}`)

export interface DailyTrialRunDetail {
  id: number
  highscoreId: number
  dateKey: string
  seed: number
  playerName: string
  playerHandle?: string
  civilization: Race
  score: number
  durationSeconds: number
  medal: string
  splits: Array<{ seconds: number, score: number, settlers: number, goldBars: number }>
}

export const fetchDailyTrialRun = (id: number): Promise<DailyTrialRunDetail> =>
  engagementApi('GET', `/api/engagement/daily-trial/run/${encodeURIComponent(String(id))}`)

export const postDailyCheckIn = (payload: { timezone?: string, locale?: string, localStreak?: Partial<DailyStreakState> } = {}) =>
  engagementApi<{ checkedIn: boolean, alreadyCheckedIn: boolean, renownAwarded: number, streak: DailyStreakState }>('POST', '/api/engagement/check-in', payload)

export const submitDailyTrialRun = (payload: {
  dateKey: string
  seed: number
  outcome: 'won' | 'attempted'
  score: number
  durationSeconds: number
  settlers: number
  buildings: number
  goldBars: number
  checksum: string
  highscoreId?: number
  imperatorMode?: boolean
  splits?: Array<{ seconds: number, score: number, settlers: number, goldBars: number }>
}) => engagementApi<{ runId: number, medal: string, firstWinToday: boolean, renownAwarded: number, earnedShield: boolean, streak: DailyStreakState }>('POST', '/api/engagement/daily-trial', payload)

export const syncDailyContracts = (telemetry: ContractTelemetryInput) =>
  engagementApi<{ contracts: DailyHubContractItem[], newlyCompleted: Array<{ slotKey: string, title: string, rewardRenown: number }> }>('POST', '/api/engagement/contracts/sync', { telemetry })

export interface DailyPuzzleBoardItem {
  rank: number
  id: number
  userId: number
  playerName: string
  handle: string
  durationSeconds: number
  score: number
  medal: 'gold' | 'silver' | 'bronze'
  createdAt: string
}

export interface DailyPuzzleResponse {
  dateKey: string
  puzzle: {
    archetype: string
    title: string
    tagline: string
    objectiveSummary: string
    template: string
    victory: string
    dateKey: string
    seed: number
    civilization: string
    rivalCiv: string
    mapName: string
    goldParSeconds: number
    silverParSeconds: number
    rewardRenown: number
    rewardHasteMinutes: number
  }
  participantCount: number
  entries: DailyPuzzleBoardItem[]
  myBest: DailyPuzzleBoardItem | null
}

export const fetchDailyPuzzle = (dateKey?: string) =>
  engagementApi<DailyPuzzleResponse>('GET', dateKey ? `/api/engagement/daily-puzzle?date=${encodeURIComponent(dateKey)}` : '/api/engagement/daily-puzzle')

export const submitDailyPuzzleRun = (payload: { dateKey: string, durationSeconds: number, score: number }) =>
  engagementApi<{ ok: true, medal: 'gold' | 'silver' | 'bronze', renownAwarded: number, hasteAwarded: number, alreadyRewarded: boolean }>('POST', '/api/engagement/daily-puzzle', payload)

export interface LiveSpectateMatch {
  code: string
  hostName: string
  hostCivilization: string
  hostElo: number
  hostRankTier: string
  seatsFilled: number
  maxPlayers: number
  bots: number
  mapLabel: string
  modeLabel: string
  watchUrl: string
  updatedAt: string
}

export const fetchLiveSpectateMatches = () =>
  engagementApi<{ matches: LiveSpectateMatch[], total: number }>('GET', '/api/spectate/live')

export const claimDailyContract = (slotKey: string, periodKey?: string) =>
  engagementApi<{ claimed: boolean, renownAwarded: number, hasteAwarded: number }>('POST', '/api/engagement/contracts/claim', { slotKey, ...(periodKey ? { periodKey } : {}) })

export const rerollDailyContract = (slot: number) =>
  engagementApi<{ contracts: DailyHubContractItem[], rerollsRemaining: number }>('POST', '/api/engagement/contracts/reroll', { slot })

export const syncRoyalDeedsCloud = (unlocked: Record<string, string>, sourceMode = 'skirmish') =>
  engagementApi<{ unlocked: Record<string, string>, newlySynced: number }>('POST', '/api/engagement/deeds/sync', { unlocked, sourceMode })

export const claimSeasonReward = (tier: number) =>
  engagementApi<{ claimed: boolean, tier: number, unlockedCosmetics: string[] }>('POST', '/api/engagement/season/claim', { tier })

export const fetchRoyalInbox = () =>
  engagementApi<{ items: InboxItem[], unread: number }>('GET', '/api/engagement/inbox')

export const markInboxItemRead = (id: number) =>
  engagementApi<{ ok: boolean, unread: number }>('POST', `/api/engagement/inbox/${encodeURIComponent(String(id))}/read`)

export const markAllInboxRead = () =>
  engagementApi<{ ok: boolean, unread: number }>('POST', '/api/engagement/inbox/read-all')

export const deleteInboxItem = (id: number) =>
  engagementApi<{ ok: boolean, unread: number }>('DELETE', `/api/engagement/inbox/${encodeURIComponent(String(id))}`)

export const fetchNotificationPrefs = () =>
  engagementApi<NotificationPrefsMatrix>('GET', '/api/engagement/preferences')

export const saveNotificationPrefs = (patch: Partial<NotificationPrefsMatrix>) =>
  engagementApi<NotificationPrefsMatrix>('PUT', '/api/engagement/preferences', patch)

export const postOneClickUnsubscribe = (token: string) =>
  engagementApi<{ ok: boolean, channel: string, category: string }>('POST', '/api/engagement/unsubscribe', { token })

export const accountApiRequest = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: Record<string, unknown>) =>
  engagementApi<Record<string, unknown>>(method, path, body)

export const reportAbuseContent = (payload: {
  targetType: 'player' | 'dm' | 'guild_chat' | 'workshop_map' | 'workshop_comment' | 'tournament' | 'kingdom'
  targetId: string
  targetUserId?: number
  reason: 'harassment' | 'hate_speech' | 'spam' | 'cheating' | 'inappropriate_name' | 'other'
  details?: string
}) => engagementApi<{ ok: true, id: number, status: 'open' }>('POST', '/api/social/report', payload)

export function detectBrowserTimezone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { return 'UTC' }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = atob(base64)
  const out = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; i++) out[i] = rawData.charCodeAt(i)
  return out
}

/** Returns browser Notification permission state safely outside .stx templates. */
export function getPushPermissionState(): 'unsupported' | 'default' | 'granted' | 'denied' {
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
    return 'unsupported'
  }
  const p = Notification.permission
  if (p === 'granted' || p === 'denied') return p
  return 'default'
}

/** Browser-safe sign-out helper (handles CSRF + POST /logout + SW auth cache purge outside .stx templates). */
export async function signOutSession(): Promise<void> {
  try {
    const token = await ensureCsrf(false)
    const res = await fetch('/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: token ? { 'X-CSRF-Token': token } : {},
    })
    if (res.status === 419) {
      const fresh = await ensureCsrf(true)
      await fetch('/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: fresh ? { 'X-CSRF-Token': fresh } : {},
      })
    }
  }
  catch { /* ignore network issues during logout */ }
  finally {
    await clearSwAuthCache()
  }
}

/** Listens for service-worker HERALD_NAVIGATE push click messages so open tabs deep-link cleanly. */
export function listenHeraldNavigate(onNavigate: (url: string) => void): () => void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return () => {}
  const handler = (event: MessageEvent) => {
    const data = event.data as { type?: string, url?: string } | null
    if (data?.type === 'HERALD_NAVIGATE' && typeof data.url === 'string' && data.url.startsWith('/')) {
      onNavigate(data.url)
    }
  }
  navigator.serviceWorker.addEventListener('message', handler)
  return () => navigator.serviceWorker.removeEventListener('message', handler)
}

/** Browser-safe opt-in Web Push registration (isolated outside .stx templates). */
export async function subscribeBrowserWebPush(): Promise<{ ok: boolean, message: string }> {
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
    return { ok: false, message: 'Browser push notifications are not supported on this device.' }
  }
  const keyRes = await engagementApi<{ enabled: boolean, publicKey: string }>('GET', '/api/engagement/push/vapid-key')
  if (!keyRes.enabled || !keyRes.publicKey) {
    return { ok: false, message: 'Server Web Push keys are not configured yet — your in-app Royal Herald inbox remains active!' }
  }
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    return { ok: false, message: 'Browser notification permission was not granted.' }
  }
  const reg = await navigator.serviceWorker.ready
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(keyRes.publicKey) as unknown as BufferSource,
  })
  const json = sub.toJSON()
  await engagementApi('POST', '/api/engagement/push/subscribe', {
    platform: 'web',
    driver: 'web-push',
    endpoint: json.endpoint,
    keys: json.keys,
    userAgent: navigator.userAgent.slice(0, 200),
  })
  return { ok: true, message: 'Push alerts enabled for streaks, raids, and returning fleets!' }
}

export async function unsubscribeBrowserWebPush(): Promise<{ ok: boolean }> {
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready
      const sub = await reg.pushManager.getSubscription()
      if (sub) {
        await engagementApi('DELETE', '/api/engagement/push/subscribe', { endpoint: sub.endpoint }).catch(() => {})
        await sub.unsubscribe().catch(() => {})
        return { ok: true }
      }
    }
  }
  catch { /* ignore */ }
  await engagementApi('DELETE', '/api/engagement/push/subscribe', {}).catch(() => {})
  return { ok: true }
}

/** Formats an ISO timestamp into a compact relative label ("just now", "4m ago", "2h ago", "3d ago"). */
export function formatRelativeTime(iso: string, nowMs = Date.now()): string {
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return ''
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000))
  if (diffSec < 45) return 'just now'
  const mins = Math.floor(diffSec / 60)
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  return `${days}d ago`
}

/** Tells the active service worker to drop any cached authenticated HTML on logout. */
export async function clearSwAuthCache(): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration()
      reg?.active?.postMessage({ type: 'CLEAR_AUTH_CACHE' })
    }
  }
  catch { /* ignore */ }
}

/** Shared UI browser helpers kept out of `.stx` templates (URL sync, title alerts, viewport, speech, scroll). */
export function replaceUrlQueryParam(key: string, value: string | null): void {
  try {
    if (typeof window === 'undefined' || typeof history === 'undefined') return
    const url = new URL(window.location.href)
    if (value === null || value === '') url.searchParams.delete(key)
    else url.searchParams.set(key, value)
    history.replaceState(null, '', url.pathname + url.search + url.hash)
  }
  catch { /* ignore */ }
}

export function setBrowserTabTitle(title: string): void {
  try {
    if (typeof document !== 'undefined') document.title = title
  }
  catch { /* ignore */ }
}

export function getBrowserTabTitle(): string {
  try {
    return typeof document !== 'undefined' ? document.title : ''
  }
  catch {
    return ''
  }
}

export function isCompactViewport(maxWidth = 768): boolean {
  try {
    return typeof window !== 'undefined' && window.innerWidth <= maxWidth
  }
  catch {
    return false
  }
}

export function stopBrowserSpeech(): void {
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
    }
  }
  catch { /* ignore */ }
}

export function speakBrowserLine(text: string, opts?: { rate?: number, pitch?: number, onEnd?: () => void }): boolean {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return false
    window.speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(text)
    if (opts?.rate) u.rate = opts.rate
    if (opts?.pitch) u.pitch = opts.pitch
    if (opts?.onEnd) u.onend = opts.onEnd
    window.speechSynthesis.speak(u)
    return true
  }
  catch {
    return false
  }
}

export interface PersistedTournamentSummary {
  code: string
  name: string
  hostUserId: number
  hostName: string
  status: string
  bracket: TournamentBracket
  createdAt: string
}

export const fetchCommunityTournaments = () =>
  engagementApi<{ tournaments: PersistedTournamentSummary[] }>('GET', '/api/tournaments')

export const createCommunityTournament = (name: string, players: string[]) =>
  engagementApi<PersistedTournamentSummary>('POST', '/api/social/tournaments', { name, players })

export const advanceCommunityTournament = (code: string, matchId: string, winner: string) =>
  engagementApi<PersistedTournamentSummary>('POST', `/api/social/tournaments/${encodeURIComponent(code)}/advance`, { matchId, winner })

export async function nativeSignIn(email: string, password: string): Promise<{ token: string, user?: { id?: number, name?: string, email?: string } }> {
  const res = await fetch(resolveApiUrl('/api/login'), {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), password }),
  })
  const data = await res.json().catch(() => ({})) as { token?: string, access_token?: string, plainTextToken?: string, user?: { id?: number, name?: string, email?: string }, message?: string }
  const token = String(data.token ?? data.access_token ?? data.plainTextToken ?? '').trim()
  if (!res.ok || !token) {
    throw new Error(data.message || 'Sign-in failed. Verify your email and password.')
  }
  setNativeAuthToken(token)
  return { token, user: data.user }
}

export async function nativeSignOut(): Promise<void> {
  try {
    if (getNativeAuthToken()) await engagementApi('POST', '/api/logout', {})
  }
  catch { /* clear local token even if server unreachable */ }
  finally {
    setNativeAuthToken(null)
  }
}

export const exportMyGameData = () =>
  engagementApi<Record<string, unknown>>('GET', '/api/social/account/export')

export async function deleteMyAccount(password: string): Promise<{ deleted?: boolean, message?: string }> {
  const res = await engagementApi<{ deleted?: boolean, message?: string }>('DELETE', '/api/account', { password })
  setNativeAuthToken(null)
  return res
}

export function scrollElementIntoViewById(elementId: string): void {
  try {
    if (typeof document === 'undefined') return
    const el = document.getElementById(elementId)
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }
  catch { /* ignore */ }
}

/** Shared reference-counted SSE EventSource hub so multiple views share one `/api/engagement/stream` connection. */
const heraldListeners = new Set<() => void>()
let sharedHeraldEs: EventSource | null = null

function notifyHeraldListeners(): void {
  for (const fn of heraldListeners) {
    try { fn() } catch { /* ignore */ }
  }
}

export function connectRoyalHeraldStream(onEvent: () => void): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') return () => {}
  heraldListeners.add(onEvent)
  if (!sharedHeraldEs) {
    try {
      const es = new EventSource('/api/engagement/stream', { withCredentials: true })
      es.onmessage = notifyHeraldListeners
      es.addEventListener('notifications.created', notifyHeraldListeners)
      es.onerror = () => {
        if (es.readyState === EventSource.CLOSED && sharedHeraldEs === es) {
          sharedHeraldEs = null
        }
      }
      sharedHeraldEs = es
    }
    catch {
      sharedHeraldEs = null
    }
  }
  return () => {
    heraldListeners.delete(onEvent)
    if (heraldListeners.size === 0 && sharedHeraldEs) {
      try { sharedHeraldEs.close() } catch { /* ignore */ }
      sharedHeraldEs = null
    }
  }
}
