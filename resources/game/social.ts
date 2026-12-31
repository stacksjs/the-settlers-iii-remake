import type { Race } from '@stacksjs/ts-game-engine/simulation/faction-names'
import type { HighscoreRecord } from './highscore'

export type BannerStyle = 'imperial' | 'nile' | 'jade' | 'amazon' | 'olympus' | 'pharaoh' | 'celestial' | 'grove' | 'obsidian'
export type FriendshipStatus = 'self' | 'friend' | 'outgoing' | 'incoming' | 'blocked' | 'blocked_by' | 'none'

export interface ProfileBadge {
  id: string
  label: string
  detail: string
  tier: 'bronze' | 'silver' | 'gold'
}

export interface PlayerProfileSummary {
  userId: number
  handle: string
  displayName: string
  favoriteCiv: Race
  title: string
  motto: string
  bannerStyle: BannerStyle
  equippedTitle?: string
  equippedFrame?: string
  guildTag?: string
  currentStreak?: number
  bestStreak?: number
  seasonTier?: number
  empirePower?: number
  empireAge?: number
  empireHonor?: number
  isPublic: boolean
  allowFriendRequests: boolean
  statusMessage: string
  bestScore: number
  victories: number
  matchesRecorded: number
  eloRating: number
  rankedWins: number
  rankedLosses: number
  rankTier: string
  friendCount: number
  online: boolean
  activeRoomCode: string | null
  friendshipStatus: FriendshipStatus
  friendshipId: number | null
  lastSeenAt: string
}

export interface RankedMatchEntry {
  id: number
  opponentName: string
  result: 'win' | 'loss'
  eloBefore: number
  eloAfter: number
  delta: number
  mapName: string
  createdAt: string
}

export interface RankedDivisionInfo {
  tier: 'Provisional' | 'Bronze' | 'Silver' | 'Gold' | 'Platinum' | 'Imperial'
  division: 'I' | 'II' | 'III' | ''
  label: string
  provisional: boolean
  placementsRemaining: number
}

export interface RankedSeasonArchiveItem {
  id: number
  seasonKey: string
  seasonName: string
  finalElo: number
  divisionLabel: string
  wins: number
  losses: number
  archivedAt: string
}

export interface RivalHeadToHeadItem {
  viewerId: number
  targetUserId: number
  rankedWins: number
  rankedLosses: number
  raidWins: number
  raidLosses: number
  totalWins: number
  totalLosses: number
  lastEncounterAt: string | null
}

export interface PublicProfileDetail extends PlayerProfileSummary {
  bio: string
  joinedAt: string
  badges: ProfileBadge[]
  civCounts: Record<Race, number>
  totalSettlers: number
  totalBuildings: number
  totalGold: number
  fastestWinSeconds: number | null
  recentScores: HighscoreRecord[]
  eloHistory: RankedMatchEntry[]
  rankedDivision?: RankedDivisionInfo
  rankedSeasonArchives?: RankedSeasonArchiveItem[]
  mutualFriendsCount: number
  syncedDeeds?: Record<string, string>
  unlockedCosmetics?: string[]
}

/** Builds normalized SVG polyline coordinates (viewBox 0 0 240 56) for an ELO history sparkline. */
export function buildEloSparklinePoints(entries: readonly RankedMatchEntry[], currentElo = 1200): string {
  const ordered = [...entries].reverse()
  const values = ordered.length
    ? [ordered[0]!.eloBefore, ...ordered.map(e => e.eloAfter)]
    : [currentElo, currentElo]
  const min = Math.min(...values) - 15
  const max = Math.max(...values) + 15
  const span = Math.max(1, max - min)
  const w = 232
  const h = 44
  return values.map((v, i) => {
    const x = 4 + (values.length === 1 ? w / 2 : (i / (values.length - 1)) * w)
    const y = 6 + h - ((v - min) / span) * h
    return `${x.toFixed(1)},${y.toFixed(1)}`
  }).join(' ')
}

export interface FriendItem {
  friendshipId: number
  userId: number
  handle: string
  displayName: string
  favoriteCiv: Race
  title: string
  bannerStyle: BannerStyle
  statusMessage: string
  bestScore: number
  victories: number
  online: boolean
  activeRoomCode: string | null
  unreadMessages: number
  since: string
}

export interface FriendRequestItem {
  friendshipId: number
  direction: 'incoming' | 'outgoing'
  userId: number
  handle: string
  displayName: string
  favoriteCiv: Race
  title: string
  createdAt: string
}

export interface BlockedPlayerItem {
  friendshipId: number
  userId: number
  handle: string
  displayName: string
  createdAt: string
}

export interface RoomInviteItem {
  id: number
  roomCode: string
  fromUserId: number
  fromHandle: string
  fromName: string
  note: string
  createdAt: string
  active: boolean
}

export interface DirectMessage {
  id: number
  senderId: number
  recipientId: number
  senderName: string
  senderHandle: string
  body: string
  roomCode: string | null
  createdAt: string
  readAt: string | null
}

export interface LobbyChatMessage {
  id: number
  player: number
  userId: number
  name: string
  handle: string
  text: string
  createdAt: string
}

export interface FriendsOverview {
  friends: FriendItem[]
  incoming: FriendRequestItem[]
  outgoing: FriendRequestItem[]
  blocked: BlockedPlayerItem[]
  invites: RoomInviteItem[]
}

export interface CommanderStatsInput {
  bestScore: number
  victories: number
  matchesRecorded: number
  friendCount: number
  civCounts: Record<Race, number>
  maxSettlers: number
  maxBuildings: number
  maxGold: number
  fastestWinSeconds: number | null
}

export function rankTierForElo(elo: number): string {
  if (elo >= 1750) return 'Imperator'
  if (elo >= 1500) return 'Praetor'
  if (elo >= 1300) return 'Tribune'
  if (elo >= 1150) return 'Centurion'
  return 'Recruit'
}

/** Computes seasonal Ranked Division (I–III) with a 5-match Provisional placement window. */
export function rankDivisionForElo(elo: number, gamesPlayed: number): RankedDivisionInfo {
  const games = Math.max(0, Math.round(gamesPlayed))
  if (games < 5) {
    return {
      tier: 'Provisional',
      division: '',
      label: `Provisional (${games}/5)`,
      provisional: true,
      placementsRemaining: 5 - games,
    }
  }
  const rating = Math.round(elo)
  let tier: RankedDivisionInfo['tier'] = 'Bronze'
  let min = 900
  let span = 250
  if (rating >= 1750) { tier = 'Imperial'; min = 1750; span = 300 }
  else if (rating >= 1500) { tier = 'Platinum'; min = 1500; span = 250 }
  else if (rating >= 1300) { tier = 'Gold'; min = 1300; span = 200 }
  else if (rating >= 1150) { tier = 'Silver'; min = 1150; span = 150 }
  const pct = Math.max(0, Math.min(0.999, (rating - min) / Math.max(1, span)))
  const division: 'I' | 'II' | 'III' = pct >= 0.66 ? 'I' : pct >= 0.33 ? 'II' : 'III'
  return {
    tier,
    division,
    label: `${tier} ${division}`,
    provisional: false,
    placementsRemaining: 0,
  }
}

/** Soft-compresses Ranked ELO toward 1200 at each 8-week Celestial Era boundary. */
export function softResetElo(elo: number): number {
  return Math.max(800, Math.min(2400, 1200 + Math.round(0.6 * (elo - 1200))))
}

export function computeCommanderRank(stats: Pick<CommanderStatsInput, 'bestScore' | 'victories' | 'matchesRecorded'>): string {
  if (stats.bestScore >= 14000 || stats.victories >= 20) return 'Imperator'
  if (stats.bestScore >= 10000 || stats.victories >= 12) return 'Consul'
  if (stats.bestScore >= 7500 || stats.victories >= 7) return 'Legate'
  if (stats.bestScore >= 5000 || stats.victories >= 4) return 'Tribune'
  if (stats.bestScore >= 2500 || stats.victories >= 1) return 'Centurion'
  if (stats.matchesRecorded >= 1) return 'Pioneer'
  return 'Settler'
}

export function computeCommanderBadges(stats: CommanderStatsInput): ProfileBadge[] {
  const badges: ProfileBadge[] = []
  if (stats.victories >= 1) {
    badges.push({
      id: 'first-victory',
      label: stats.victories >= 10 ? 'Veteran Conqueror' : 'First Victory',
      detail: stats.victories >= 10 ? `${stats.victories} recorded victories across Settlers III.` : 'Claimed victory in a recorded settlement.',
      tier: stats.victories >= 10 ? 'gold' : 'bronze',
    })
  }
  if (stats.bestScore >= 8000) {
    badges.push({
      id: 'hall-legend',
      label: stats.bestScore >= 12000 ? 'Hall of Fame Legend' : 'Grand Governor',
      detail: `Personal best of ${stats.bestScore.toLocaleString('en-US')} settlement points.`,
      tier: stats.bestScore >= 12000 ? 'gold' : 'silver',
    })
  }
  const playedCivs = (['roman', 'egyptian', 'asian', 'amazon'] as Race[]).filter(c => (stats.civCounts[c] ?? 0) > 0).length
  if (playedCivs >= 4) {
    badges.push({
      id: 'four-factions',
      label: 'Four-Faction Commander',
      detail: 'Led Romans, Egyptians, Asians, and Amazons to recorded finishes.',
      tier: 'gold',
    })
  }
  else if (playedCivs >= 2) {
    badges.push({
      id: 'polymath',
      label: 'Versatile Leader',
      detail: `Recorded settlements with ${playedCivs} distinct civilizations.`,
      tier: 'bronze',
    })
  }
  if (stats.maxBuildings >= 20) {
    badges.push({
      id: 'architect',
      label: 'Master Architect',
      detail: `Sustained ${stats.maxBuildings} active buildings in a single settlement.`,
      tier: stats.maxBuildings >= 35 ? 'gold' : 'silver',
    })
  }
  if (stats.maxGold >= 10) {
    badges.push({
      id: 'gold-baron',
      label: 'Treasury Keeper',
      detail: `Smelted ${stats.maxGold} gold bars in one settlement.`,
      tier: stats.maxGold >= 20 ? 'gold' : 'silver',
    })
  }
  if (stats.maxSettlers >= 100) {
    badges.push({
      id: 'populace',
      label: 'Thriving Colony',
      detail: `Grew a settlement to ${stats.maxSettlers} settlers.`,
      tier: stats.maxSettlers >= 180 ? 'gold' : 'silver',
    })
  }
  if (stats.fastestWinSeconds !== null && stats.fastestWinSeconds > 0 && stats.fastestWinSeconds <= 900) {
    badges.push({
      id: 'swift',
      label: 'Swift Strategist',
      detail: 'Won a recorded match in under 15 minutes.',
      tier: 'silver',
    })
  }
  if (stats.friendCount >= 3) {
    badges.push({
      id: 'allies',
      label: 'Alliance Builder',
      detail: `Connected with ${stats.friendCount} allied commanders.`,
      tier: stats.friendCount >= 10 ? 'gold' : 'bronze',
    })
  }
  return badges
}

export function profileUrl(handleOrId: string | number): string {
  return `/players/${encodeURIComponent(String(handleOrId))}`
}

export function sanitizeHandle(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 28)
}

const readCookie = (name: string): string | null => {
  if (typeof document === 'undefined') return null
  const hit = document.cookie.split('; ').find(part => part.startsWith(`${name}=`))
  if (!hit) return null
  const raw = hit.slice(name.length + 1)
  try { return decodeURIComponent(raw) }
  catch { return raw }
}

let csrfPromise: Promise<void> | null = null
async function ensureCsrf(force = false): Promise<string> {
  let token = force ? null : readCookie('X-CSRF-Token')
  if (!token) {
    csrfPromise ??= fetch('/login', { credentials: 'same-origin' }).then(() => {}, () => {}).finally(() => { csrfPromise = null })
    await csrfPromise
    token = readCookie('X-CSRF-Token')
  }
  return token ?? ''
}

async function apiCall<T>(method: string, url: string, body?: unknown): Promise<T> {
  const payload = body === undefined ? undefined : JSON.stringify(body)
  const send = async (forceCsrf: boolean): Promise<Response> => {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (method !== 'GET') {
      headers['Content-Type'] = 'application/json'
      const token = await ensureCsrf(forceCsrf)
      if (token) headers['X-CSRF-Token'] = token
    }
    return fetch(url, { method, credentials: 'same-origin', headers, body: payload })
  }
  let res = await send(false)
  if (res.status === 419 && method !== 'GET') res = await send(true)
  const text = await res.text()
  let data: unknown = null
  try { data = text ? JSON.parse(text) : null } catch { /* ignore */ }
  if (!res.ok) {
    if (res.status === 401) throw new Error('Sign in to use social features.')
    throw new Error((data as { message?: string } | null)?.message ?? `Request failed (${res.status}).`)
  }
  return data as T
}

export async function fetchPlayerDirectory(params: { q?: string, civ?: string, guild?: string, sort?: string, limit?: number } = {}): Promise<{ players: PlayerProfileSummary[], total: number }> {
  const query = new URLSearchParams()
  if (params.q?.trim()) query.set('q', params.q.trim())
  if (params.civ && params.civ !== 'all') query.set('civ', params.civ)
  if (params.guild?.trim()) query.set('guild', params.guild.trim().toUpperCase())
  if (params.sort) query.set('sort', params.sort)
  if (params.limit) query.set('limit', String(params.limit))
  const qs = query.toString()
  return apiCall('GET', `/api/players${qs ? `?${qs}` : ''}`)
}

export const fetchPublicProfile = (handleOrId: string | number): Promise<{ profile: PublicProfileDetail }> =>
  apiCall('GET', `/api/profiles/${encodeURIComponent(String(handleOrId))}`)

export const fetchMyProfile = (): Promise<{ profile: PublicProfileDetail }> =>
  apiCall('GET', '/api/social/profile')

export const updateMyProfile = (patch: {
  handle?: string
  displayName?: string
  favoriteCiv?: Race
  motto?: string
  bio?: string
  bannerStyle?: BannerStyle
  equippedTitle?: string
  equippedFrame?: string
  guildTag?: string
  isPublic?: boolean
  allowFriendRequests?: boolean
  statusMessage?: string
}): Promise<{ profile: PublicProfileDetail }> =>
  apiCall('POST', '/api/social/profile', patch)

export const fetchFriendsOverview = (): Promise<FriendsOverview> =>
  apiCall('GET', '/api/social/friends')

export const sendFriendRequest = (target: { userId?: number, handle?: string }): Promise<{ status: FriendshipStatus, friendshipId: number, autoAccepted?: boolean }> =>
  apiCall('POST', '/api/social/friends/request', target)

export const acceptFriendRequest = (friendshipId: number): Promise<{ ok: boolean }> =>
  apiCall('POST', `/api/social/friends/${encodeURIComponent(String(friendshipId))}/accept`)

export const declineFriendRequest = (friendshipId: number): Promise<{ ok: boolean }> =>
  apiCall('POST', `/api/social/friends/${encodeURIComponent(String(friendshipId))}/decline`)

export const removeFriend = (friendshipId: number): Promise<{ ok: boolean }> =>
  apiCall('POST', `/api/social/friends/${encodeURIComponent(String(friendshipId))}/remove`)

export const blockPlayer = (userId: number): Promise<{ ok: boolean }> =>
  apiCall('POST', '/api/social/friends/block', { userId })

export const unblockPlayer = (userId: number): Promise<{ ok: boolean }> =>
  apiCall('POST', '/api/social/friends/unblock', { userId })

export const sendRoomInvite = (recipientId: number, roomCode: string, note = ''): Promise<{ invite: RoomInviteItem }> =>
  apiCall('POST', '/api/social/invites', { recipientId, roomCode, note })

export const dismissRoomInvite = (inviteId: number): Promise<{ ok: boolean }> =>
  apiCall('POST', `/api/social/invites/${encodeURIComponent(String(inviteId))}/dismiss`)

export const fetchDirectMessages = (friendUserId: number): Promise<{ messages: DirectMessage[], friend: PlayerProfileSummary }> =>
  apiCall('GET', `/api/social/chat/${encodeURIComponent(String(friendUserId))}`)

export const sendDirectMessage = (friendUserId: number, body: string, roomCode?: string): Promise<{ message: DirectMessage, messages: DirectMessage[] }> =>
  apiCall('POST', `/api/social/chat/${encodeURIComponent(String(friendUserId))}`, { body, ...(roomCode ? { roomCode } : {}) })

export const fetchSocialBadge = (): Promise<{ unreadMessages: number, pendingRequests: number, activeInvites: number, total: number }> =>
  apiCall('GET', '/api/social/unread')

export const readLobbyChat = (code: string): Promise<{ messages: LobbyChatMessage[] }> =>
  apiCall('GET', `/api/multiplayer/rooms/${encodeURIComponent(code)}/lobby-chat`)

export const postLobbyChat = (code: string, text: string): Promise<{ messages: LobbyChatMessage[] }> =>
  apiCall('POST', `/api/multiplayer/rooms/${encodeURIComponent(code)}/lobby-chat`, { text })

export const fetchRivalHeadToHead = (targetUserId: number): Promise<RivalHeadToHeadItem> =>
  apiCall('GET', `/api/social/h2h/${encodeURIComponent(String(targetUserId))}`)

export const createRivalRematchChallenge = (targetUserId: number, note?: string): Promise<{ ok: true, code: string, joinUrl: string, watchUrl: string }> =>
  apiCall('POST', '/api/social/challenge-rematch', { targetUserId, ...(note ? { note } : {}) })
