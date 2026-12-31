/**
 * Typed client SDK for The Eternal Empire (`/api/kingdom/*` & `/api/engagement/empire-leaderboard`).
 */

import type { EmpireStoryAct, FoundingDeedStep } from './empire-story'
import type { Race } from '@stacksjs/ts-game-engine/simulation/faction-names'
import type { TempleBlessingId } from '@stacksjs/ts-game-engine/kingdom/kingdom-combat'
import type {
  GarrisonComposition,
  KingdomBuildingInstance,
  KingdomBuildingSpec,
  KingdomBuildingType,
  KingdomGood,
  KingdomStock,
  WonderCatalogEntry,
} from '@stacksjs/ts-game-engine/kingdom/kingdom-sim'
import type { SkirmishConfig } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { engagementApi } from './engagement-client'

export interface KingdomBuildingView extends KingdomBuildingInstance {
  spec: KingdomBuildingSpec
  adjacencyMultiplier: number
  matchedNeighborIds: number[]
  nextUpgrade: { cost: Partial<KingdomStock>, durationSeconds: number }
}

export interface SupplyCrateItem {
  id: string
  source: string
  label: string
  planks: number
  stone: number
  gold: number
  hasteMinutes: number
  createdAt: string
}

export interface ColonySnapshot {
  id: number
  slotIndex: number
  regionId: number
  worldX: number
  worldY: number
  name: string
  civilization: Race
  age: number
  storyAct: EmpireStoryAct
  wonder: WonderCatalogEntry
  ascensionLevel: number
  gridSize: number
  builderSlots: number
  activeBuilds: number
  stock: KingdomStock
  ratesPerHour: KingdomStock
  storageCap: number
  vaultFloorPerGood: number
  storageFullGoods: KingdomGood[]
  starvedGoods?: KingdomGood[]
  garrisonCap?: number
  marchSlotLimit?: number
  veteranRank?: number
  garrison: GarrisonComposition
  wounded: GarrisonComposition
  activeBlessing: TempleBlessingId
  blessingExpiresAt: string | null
  peaceShieldUntil: string | null
  noviceShieldUntil: string | null
  peacefulMode: boolean
  honorPoints: number
  raidsWon: number
  raidsDefended: number
  powerScore: number
  hasteMinutesBank: number
  pendingCrates: SupplyCrateItem[]
  queuedAction?: { kind: 'upgrade' | 'research', buildingId?: number, techId?: string } | null
  lastPveSiegeDate?: string | null
  buildings: KingdomBuildingView[]
}

export interface WorldMarchItem {
  id: number
  userId: number
  commanderName: string
  guildTag: string
  sourceKingdomId: number
  targetKingdomId: number
  targetLandmarkId: number
  targetX: number
  targetY: number
  kind: string
  routeId: string
  units: GarrisonComposition
  cargo: Partial<KingdomStock>
  rallyId: string | null
  rallyClosesAt?: string | null
  stance?: 'balanced' | 'phalanx' | 'volley-screen' | 'siege-breach'
  departsAt: string
  arrivesAt: string
  status: string
}

export interface GuildDiplomacyEntry {
  otherGuild: string
  stance: 'allied' | 'neutral' | 'rival'
  pending: boolean
  incomingProposal: boolean
  outgoingProposal: boolean
  accepted: boolean
}

export interface GuildCitadelView {
  guildTag: string
  wonderName: string
  wonderStage: number
  progress: { planks: number, stone: number, gold: number }
  targets: { planks: number, stone: number, gold: number }
  festivalActive: boolean
  festivalEndsAt: string | null
  weeklyCampaignPoints: number
  contributors: Record<string, number>
  motd?: string
  hasWebhook?: boolean
  diplomacy?: GuildDiplomacyEntry[]
}

export interface KingdomStateResponse {
  empireFounded: boolean
  activeEra: { id: string, name: string, subtitle: string, plate: string }
  onboarding: { completedStepIds: string[], nextStep: FoundingDeedStep | null, allDone: boolean }
  empireHasteMinutes?: number
  pantheonAuras?: Array<{ civ: Race, label: string, bonus: string }>
  colonies: ColonySnapshot[]
  research: { active: { techId: string, level: number, startedAt: string, completesAt: string } | null, levels: Record<string, number> }
  marches: {
    outgoing: WorldMarchItem[]
    incoming: WorldMarchItem[]
    stationedAllies: WorldMarchItem[]
    guildRallies?: WorldMarchItem[]
  }
  unreadReportsCount: number
  guildCitadel: GuildCitadelView | null
}

export interface WorldViewportResponse {
  region: { id: number, spiralIndex: number, rx: number, ry: number, ring: number, name: string, biome: string, settlementCount: number, maxSettlements: number, monumentOwnerGuildTag: string | null }
  neighbors: Array<{ rx: number, ry: number, name: string, ring: number }>
  kingdoms: Array<{
    id: number
    userId: number
    handle: string
    displayName: string
    guildTag: string
    name: string
    civilization: Race
    age: number
    powerScore: number
    honorPoints: number
    worldX: number
    worldY: number
    shielded: boolean
    peacefulMode: boolean
    raidable: boolean
    raidBlockReason?: string
    isSelf: boolean
    isGuildAlly: boolean
  }>
  landmarks: Array<{
    id: number
    kind: string
    tier: number
    name: string
    worldX: number
    worldY: number
    ownerUserId: number
    ownerHandle: string | null
    ownerGuildTag: string | null
    yieldGood: string
    yieldPerHour: number
    shielded: boolean
    respawnsAt?: string | null
  }>
  activeMarches: WorldMarchItem[]
  guildRallies?: WorldMarchItem[]
}

export interface RaidReportItem {
  id: number
  kind: string
  attackerUserId: number
  defenderUserId: number
  attackerKingdomId: number
  defenderKingdomId: number
  attackerName: string
  defenderName: string
  winner: 'attacker' | 'defender'
  rounds: Array<{ round: number, phase: string, summary: string, attackerPower?: number, defenderPower?: number }>
  loot: Partial<KingdomStock>
  attackerLosses: GarrisonComposition
  defenderLosses: GarrisonComposition
  defenderWounded: GarrisonComposition
  honorDelta: number
  attackerKampfkraft?: number
  defenderKampfkraft?: number
  scoutIntel?: {
    targetName?: string
    civilization?: string
    age?: number
    vaultFloor?: number
    garrison?: GarrisonComposition
    obscured?: boolean
    intercepted?: boolean
    verdict?: string
    yieldGood?: string
    yieldPerHour?: number
  } | null
  shieldGrantedUntil: string
  revengeExpiresAt?: string | null
  canRevenge: boolean
  read: boolean
  createdAt: string
}

export const fetchKingdomState = () => engagementApi<KingdomStateResponse>('GET', '/api/kingdom/state')
export const foundKingdom = (payload: { name: string, civilization: Race, slotIndex?: number, referrerHandle?: string, preferredRegionId?: number }) =>
  engagementApi<KingdomStateResponse>('POST', '/api/kingdom/found', payload)
export const harvestKingdom = (kingdomId: number) =>
  engagementApi<{ producedDelta: Partial<KingdomStock>, state: KingdomStateResponse }>('POST', '/api/kingdom/harvest', { kingdomId })
export const openKingdomCrate = (kingdomId: number, crateId: string) =>
  engagementApi<{ opened: SupplyCrateItem, state: KingdomStateResponse }>('POST', `/api/kingdom/crates/${encodeURIComponent(crateId)}/open`, { kingdomId })
export const buildKingdomStructure = (kingdomId: number, buildingType: KingdomBuildingType, gridX: number, gridY: number) =>
  engagementApi<KingdomStateResponse>('POST', '/api/kingdom/buildings', { kingdomId, buildingType, gridX, gridY })
export const upgradeKingdomStructure = (kingdomId: number, buildingId: number) =>
  engagementApi<KingdomStateResponse>('POST', `/api/kingdom/buildings/${encodeURIComponent(String(buildingId))}/upgrade`, { kingdomId })
export const hasteKingdomStructure = (kingdomId: number, buildingId: number, minutes = 15) =>
  engagementApi<KingdomStateResponse>('POST', `/api/kingdom/buildings/${encodeURIComponent(String(buildingId))}/haste`, { kingdomId, minutes })
export const demolishKingdomBuilding = (kingdomId: number, buildingId: number) =>
  engagementApi<KingdomStateResponse>('DELETE', `/api/kingdom/buildings/${encodeURIComponent(String(buildingId))}`, { kingdomId })
export const relocateKingdomBuilding = (kingdomId: number, buildingId: number, gridX: number, gridY: number) =>
  engagementApi<KingdomStateResponse>('POST', `/api/kingdom/buildings/${encodeURIComponent(String(buildingId))}/relocate`, { kingdomId, gridX, gridY })
export const promoteKingdomVeterans = (kingdomId: number) =>
  engagementApi<KingdomStateResponse>('POST', '/api/kingdom/veterans/promote', { kingdomId })
export const searchWorldEmpires = (q: string, limit = 15) =>
  engagementApi<{
    results: Array<{
      kingdomId: number
      name: string
      civilization: Race
      age: number
      powerScore: number
      worldX: number
      worldY: number
      rx: number
      ry: number
      regionName: string
      commanderName: string
      handle: string
      guildTag: string
    }>
  }>('GET', `/api/kingdom/world/search?q=${encodeURIComponent(q)}&limit=${limit}`)
export const startKingdomResearch = (kingdomId: number, techId: string) =>
  engagementApi<KingdomStateResponse>('POST', '/api/kingdom/research/start', { kingdomId, techId })
export const hasteKingdomResearch = (minutes = 15) =>
  engagementApi<KingdomStateResponse>('POST', '/api/kingdom/research/haste', { minutes })
export const queueNextKingdomAction = (kingdomId: number, action: { kind: 'upgrade' | 'research' | 'clear', buildingId?: number, techId?: string }) =>
  engagementApi<KingdomStateResponse>('POST', '/api/kingdom/queue', { kingdomId, ...action })
export const ascendKingdomEmpire = (kingdomId: number) =>
  engagementApi<KingdomStateResponse>('POST', '/api/kingdom/ascend', { kingdomId })
export const launchKingdomPvESiege = (kingdomId: number) =>
  engagementApi<{ reportId: number, winner: 'attacker' | 'defender', summary: string, state: KingdomStateResponse }>('POST', '/api/kingdom/pve-siege', { kingdomId })
export interface GuildChatResponse {
  guildTag: string
  role: 'founder' | 'officer' | 'member'
  roster: Array<{ userId: number, handle: string, displayName: string, role: 'founder' | 'officer' | 'member', joinedAt: string }>
  messages: Array<{ id: number, guildTag: string, userId: number, authorName: string, kind: 'chat' | 'banner', body: string, createdAt: string }>
}
export const fetchGuildChat = (limit = 50) =>
  engagementApi<GuildChatResponse>('GET', `/api/social/guild/chat?limit=${limit}`)
export const sendGuildChat = (body: string) =>
  engagementApi<{ id: number, guildTag: string, userId: number, authorName: string, kind: 'chat' | 'banner', body: string, createdAt: string }>('POST', '/api/social/guild/chat', { body })
export const setGuildMemberRoleApi = (targetUserId: number, role: 'officer' | 'member') =>
  engagementApi<{ ok: boolean, guildTag: string, role: 'founder' | 'officer' | 'member' }>('POST', '/api/social/guild/role', { targetUserId, role })
export const saveGuildCitadelSettings = (fields: { motd?: string, webhookUrl?: string }) =>
  engagementApi<{ ok: boolean, guildCitadel: GuildCitadelView | null }>('POST', '/api/kingdom/guild/motd', fields)

export interface WorldBossStateResponse {
  active: boolean
  boss: { id: number, bossKey: string, name: string, maxHp: number, currentHp: number, hpPct: number, status: string, endsAt: string, defeatedAt: string | null } | null
  leaderboard: Array<{ rank: number, userId: number, playerName: string, guildTag: string, damageDealt: number, strikesCount: number }>
  guildLeaderboard: Array<{ rank: number, guildTag: string, totalDamage: number, strikers: number }>
  myContribution: { damageDealt: number, strikesCount: number, lastStrikeAt: string } | null
}

export interface StandingTradeRouteItem {
  id: number
  sourceKingdomId: number
  targetKingdomId: number
  sourceName: string
  targetName: string
  good: KingdomGood
  amount: number
  minReserve: number
  intervalMinutes: number
  active: boolean
  lastDispatchedAt: string | null
  lastSkipReason: string | null
}

export const fetchWorldBossState = () =>
  engagementApi<WorldBossStateResponse>('GET', '/api/kingdom/boss')
export const strikeWorldBossApi = (kingdomId: number, units: Partial<GarrisonComposition>) =>
  engagementApi<{ ok: boolean, damageDealt: number, remainingHp: number, defeated: boolean, bossState: WorldBossStateResponse, state: KingdomStateResponse }>('POST', '/api/kingdom/boss/strike', { kingdomId, units })
export const fetchStandingTradeRoutes = () =>
  engagementApi<{ routes: StandingTradeRouteItem[] }>('GET', '/api/kingdom/trade-routes')
export const createStandingTradeRouteApi = (fields: { sourceKingdomId: number, targetKingdomId: number, good: KingdomGood, amount: number, minReserve: number, intervalMinutes: number }) =>
  engagementApi<{ ok: boolean, routes: StandingTradeRouteItem[] }>('POST', '/api/kingdom/trade-routes', fields)
export const deleteStandingTradeRouteApi = (id: number) =>
  engagementApi<{ ok: boolean, routes: StandingTradeRouteItem[] }>('DELETE', `/api/kingdom/trade-routes/${encodeURIComponent(String(id))}`)
export const applyCapitalBlueprintApi = (kingdomId: number, placements: Array<{ buildingId: number, gridX: number, gridY: number }>) =>
  engagementApi<KingdomStateResponse>('POST', '/api/kingdom/blueprint/apply', { kingdomId, placements })
export const trainKingdomUnits = (kingdomId: number, units: Partial<GarrisonComposition>) =>
  engagementApi<KingdomStateResponse>('POST', '/api/kingdom/train', { kingdomId, units })
export const healKingdomWounded = (kingdomId: number) =>
  engagementApi<KingdomStateResponse>('POST', '/api/kingdom/healers/heal', { kingdomId })
export const activateKingdomBlessing = (kingdomId: number, blessingId: TempleBlessingId) =>
  engagementApi<KingdomStateResponse>('POST', '/api/kingdom/blessing', { kingdomId, blessingId })
export const activateKingdomPeaceShield = (kingdomId: number) =>
  engagementApi<KingdomStateResponse>('POST', '/api/kingdom/peace-shield', { kingdomId })
export const setKingdomPeacefulMode = (kingdomId: number, enabled: boolean) =>
  engagementApi<KingdomStateResponse>('POST', '/api/kingdom/peaceful-mode', { kingdomId, enabled })
export const fetchWorldViewport = (rx?: number, ry?: number) => {
  const qs = rx !== undefined && ry !== undefined ? `?rx=${rx}&ry=${ry}` : ''
  return engagementApi<WorldViewportResponse>('GET', `/api/kingdom/world${qs}`)
}
export const fetchRaidTargets = () =>
  engagementApi<{
    rivals: Array<{ id: number, name: string, commanderName: string, handle: string, guildTag: string, civilization: Race, age: number, powerScore: number, distance: number }>
    camps: Array<{ id: number, name: string, kind: string, tier: number, yieldGood: string, yieldPerHour: number, distance: number }>
  }>('GET', '/api/kingdom/world/targets')
export const dispatchKingdomMarch = (payload: Record<string, unknown>) =>
  engagementApi<{ marchId: number, arrivesAt: string, travelSeconds: number, state: KingdomStateResponse }>('POST', '/api/kingdom/marches', payload)
export const recallKingdomMarch = (marchId: number) =>
  engagementApi<KingdomStateResponse>('POST', `/api/kingdom/marches/${encodeURIComponent(String(marchId))}/recall`)
export const fetchRaidReports = () =>
  engagementApi<{ reports: RaidReportItem[] }>('GET', '/api/kingdom/reports')
export const markRaidReportAsRead = (reportId: number) =>
  engagementApi<{ ok: boolean }>('POST', `/api/kingdom/reports/${encodeURIComponent(String(reportId))}/read`)
export interface GuildLeaderboardEntry {
  rank: number
  guildTag: string
  wonderName: string
  wonderStage: number
  weeklyPoints: number
  monumentsHeld: number
  memberCount: number
  festivalActive: boolean
}

export const donateGuildCitadel = (kingdomId: number, good: 'planks' | 'stone' | 'gold' | 'iron' | 'weapons', amount: number) =>
  engagementApi<{ citadel: GuildCitadelView, state: KingdomStateResponse }>('POST', '/api/kingdom/guild/donate', { kingdomId, good, amount })
export const setGuildDiplomacy = (targetGuildTag: string, stance: 'allied' | 'neutral' | 'rival') =>
  engagementApi<{ ok: boolean, guildA: string, guildB: string, stance: 'allied' | 'neutral' | 'rival', pending?: boolean }>('POST', '/api/kingdom/guild/diplomacy', { targetGuildTag, stance })
export const joinGuildRally = (marchId: number, sourceKingdomId: number, units: Partial<GarrisonComposition>) =>
  engagementApi<KingdomStateResponse>('POST', `/api/kingdom/marches/${encodeURIComponent(String(marchId))}/join-rally`, { sourceKingdomId, units })
export const requestLiveSiege = (payload: { targetKingdomId?: number, targetLandmarkId?: number }) =>
  engagementApi<{ sessionToken: string, kingdomId: number, targetType: 'kingdom' | 'landmark', targetId: number, title: string, config: SkirmishConfig }>('POST', '/api/kingdom/siege/start', payload)
export const completeLiveSiege = (payload: {
  sessionToken: string
  kingdomId: number
  targetType: 'kingdom' | 'landmark'
  targetId: number
  outcome: 'won' | 'lost'
  durationSeconds: number
  score: number
  checksum: string
}) => engagementApi<{ ok: boolean, reportId: number, winner: 'attacker' | 'defender', loot: Partial<KingdomStock>, shieldGrantedUntil: string }>('POST', '/api/kingdom/siege/complete', payload)
export const fetchGuildLeaderboard = (limit = 20) =>
  engagementApi<{ guilds: GuildLeaderboardEntry[] }>('GET', `/api/engagement/guild-leaderboard?limit=${limit}`)
export const fetchEmpireLeaderboard = (limit = 25) =>
  engagementApi<{
    empires: Array<{ rank: number, kingdomId: number, name: string, commanderName: string, handle: string, guildTag: string, civilization: Race, age: number, powerScore: number, honorPoints: number, raidsWon: number, raidsDefended: number }>
  }>('GET', `/api/engagement/empire-leaderboard?limit=${limit}`)

/** Stages a live Settlers III siege config into sessionStorage before navigating to `/play?siege=1`. */
export function stageLiveSiegeForPlay(siege: { sessionToken?: string, kingdomId?: number, targetType: 'kingdom' | 'landmark' | string, targetId: number, title: string, config: SkirmishConfig }): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem('settlers-staged-siege-v1', JSON.stringify(siege))
    }
  }
  catch { /* ignore */ }
}

export function consumeStagedLiveSiege(): { sessionToken?: string, kingdomId?: number, targetType: 'kingdom' | 'landmark', targetId: number, title: string, config: SkirmishConfig } | null {
  try {
    if (typeof sessionStorage === 'undefined') return null
    const raw = sessionStorage.getItem('settlers-staged-siege-v1')
    if (!raw) return null
    sessionStorage.removeItem('settlers-staged-siege-v1')
    return JSON.parse(raw)
  }
  catch {
    return null
  }
}

const EMPIRE_MUTE_KEY = 'settlers-empire-audio-muted-v1'
let sharedEmpireAudioCtx: AudioContext | null = null

export function isEmpireAudioMuted(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(EMPIRE_MUTE_KEY) === '1'
  }
  catch {
    return false
  }
}

export function setEmpireAudioMuted(muted: boolean): boolean {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(EMPIRE_MUTE_KEY, muted ? '1' : '0')
  }
  catch { /* ignore */ }
  return muted
}

/** Singleton synthesized wooden/brass UI cues & mobile haptics with mute toggle and gesture guard. */
export function playEmpireCue(kind: 'build' | 'horn' | 'crate' | 'alert' = 'build', opts?: { fromUserGesture?: boolean }): void {
  if (isEmpireAudioMuted()) return
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function' && opts?.fromUserGesture !== false) {
      navigator.vibrate(kind === 'horn' ? [30, 40, 60] : kind === 'alert' ? [25, 25] : 18)
    }
    const Ctx = typeof window !== 'undefined'
      ? (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
      : undefined
    if (!Ctx) return
    if (!sharedEmpireAudioCtx || sharedEmpireAudioCtx.state === 'closed') {
      if (opts?.fromUserGesture === false) return
      sharedEmpireAudioCtx = new Ctx()
    }
    const ctx = sharedEmpireAudioCtx
    if (ctx.state === 'suspended') {
      if (opts?.fromUserGesture === false) return
      void ctx.resume().catch(() => {})
    }
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = kind === 'horn' ? 'sawtooth' : 'triangle'
    const now = ctx.currentTime
    const freqs: Record<typeof kind, [number, number]> = {
      build: [330, 440],
      horn: [196, 293.66],
      crate: [523.25, 783.99],
      alert: [440, 349.23],
    }
    const [f1, f2] = freqs[kind]
    osc.frequency.setValueAtTime(f1, now)
    osc.frequency.exponentialRampToValueAtTime(f2, now + 0.14)
    gain.gain.setValueAtTime(0.05, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.23)
  }
  catch { /* ignore autoplay/audio restrictions */ }
}

export function formatEtaCountdown(iso: string, nowMs = Date.now()): string {
  const diff = Math.max(0, Math.floor((Date.parse(iso) - nowMs) / 1000))
  if (diff <= 0) return 'Done'
  const h = Math.floor(diff / 3600)
  const m = Math.floor((diff % 3600) / 60)
  const s = diff % 60
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`
  return `${m}m ${String(s).padStart(2, '0')}s`
}
