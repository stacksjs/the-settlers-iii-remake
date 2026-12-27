import type { Session } from './engine'
import type { Race } from './engine/faction-names'
import { statistics } from './engine/statistics'

export type ScoreMode = 'campaign' | 'skirmish' | 'multiplayer' | 'original' | 'sandbox'

export interface ScoreBreakdown {
  total: number
  settlers: number
  buildings: number
  economy: number
  territory: number
  victoryBonus: number
  population: number
  activeBuildings: number
  ownedTiles: number
  goldBars: number
  soldiers: number
  durationSeconds: number
}

export interface HighscoreRecord {
  id: number
  rank: number
  playerName: string
  playerHandle?: string
  civilization: Race
  mode: ScoreMode
  mapName: string
  outcome: 'won' | 'milestone'
  score: number
  settlers: number
  buildings: number
  territory: number
  goldBars: number
  durationSeconds: number
  campaignSlot?: string
  hasReplay?: boolean
  createdAt: string
}

export interface HighscoreReplayResponse {
  id: number
  playerName: string
  mapName: string
  civilization: Race
  mode: ScoreMode
  score: number
  durationSeconds: number
  campaignSlot?: string
  replayJson: string
}

export interface HighscoreBoardResponse {
  entries: HighscoreRecord[]
  summary: {
    totalEntries: number
    topScore: number
    byCivilization: Record<Race, number>
  }
  personal: HighscoreRecord[]
}

export interface HighscoreSubmission {
  civilization: Race
  mode: ScoreMode
  mapName: string
  outcome: 'won' | 'milestone'
  score: number
  settlers: number
  buildings: number
  territory: number
  goldBars: number
  durationSeconds: number
  checksum: string
  campaignSlot?: string
  replayJson?: string
}

const LOCAL_STORAGE_KEY = 'the-settlers-iii-remake:highscores:v1'
const MAX_LOCAL_SCORES = 30

/**
 * Deterministic Settlers III settlement score derived strictly from live world state.
 * Matches classic breakdown categories: Settlers, Buildings, Economy/Gold, Territory, and Victory bonus.
 */
export function computeSettlementScore(session: Session, player: number, won = false): ScoreBreakdown {
  const { state, rules } = session
  const stats = statistics(session, player)
  let population = 0
  let soldiers = 0
  let priests = 0
  const priestProf = rules.religion?.priest
  for (const s of state.settlers.values()) {
    if (s.owner !== player) continue
    population++
    if (s.soldier) soldiers++
    else if (priestProf && s.profession === priestProf) priests++
  }

  let activeBuildings = 0
  let buildingPoints = 0
  for (const b of state.buildings.values()) {
    if (b.owner !== player || b.phase !== 'active') continue
    activeBuildings++
    const rule = session.context.building.get(b.type)
    buildingPoints += rule?.temple === 'large' || b.type === 'castle' ? 120
      : rule?.garrison || rule?.temple === 'small' ? 75
        : 45
  }

  let ownedTiles = 0
  const ownerArr = state.map.owner
  for (let i = 0; i < ownerArr.length; i++) {
    if (ownerArr[i] === player) ownedTiles++
  }

  let totalProduced = 0
  for (const n of Object.values(stats.produced)) totalProduced += n ?? 0
  const goldBars = (stats.total.gold ?? 0) + (stats.produced.gold ?? 0)
  const manna = state.players[player - 1]?.religion?.manna ?? 0

  const settlers = population * 12 + soldiers * 18 + priests * 40
  const buildings = buildingPoints
  const economy = totalProduced * 3 + goldBars * 65 + manna * 15
  const territory = ownedTiles
  const durationSeconds = Math.max(0, Math.floor(state.tick / Math.max(1, rules.tickRate)))
  // Reward decisive victories and brisk completion times without punishing thorough builders.
  const speedBonus = won ? Math.max(0, Math.round(1800 - Math.min(1800, durationSeconds / 2))) : 0
  const victoryBonus = won ? 2500 + speedBonus : 0
  const total = Math.max(0, Math.min(999_999, settlers + buildings + economy + territory + victoryBonus))

  return {
    total,
    settlers,
    buildings,
    economy,
    territory,
    victoryBonus,
    population,
    activeBuildings,
    ownedTiles,
    goldBars,
    soldiers,
    durationSeconds,
  }
}

export function formatScoreDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  const h = Math.floor(safe / 3600)
  const m = Math.floor((safe % 3600) / 60)
  const s = safe % 60
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`
  return `${m}:${String(s).padStart(2, '0')}`
}

export function readLocalHighscores(storage: Pick<Storage, 'getItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined): HighscoreRecord[] {
  if (!storage) return []
  try {
    const raw = storage.getItem(LOCAL_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is HighscoreRecord => !!item && typeof item.score === 'number' && typeof item.mapName === 'string')
      .sort((a, b) => b.score - a.score || a.durationSeconds - b.durationSeconds)
      .map((item, i) => ({ ...item, rank: i + 1 }))
  }
  catch {
    return []
  }
}

export function saveLocalHighscore(
  entry: Omit<HighscoreRecord, 'id' | 'rank' | 'createdAt'>,
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
): HighscoreRecord[] {
  const existing = readLocalHighscores(storage)
  const next: HighscoreRecord = {
    ...entry,
    id: Date.now(),
    rank: 1,
    createdAt: new Date().toISOString(),
  }
  const merged = [next, ...existing]
    .sort((a, b) => b.score - a.score || a.durationSeconds - b.durationSeconds)
    .slice(0, MAX_LOCAL_SCORES)
    .map((item, i) => ({ ...item, rank: i + 1 }))
  try {
    storage?.setItem(LOCAL_STORAGE_KEY, JSON.stringify(merged))
  }
  catch { /* Quota full; ignore local cache write */ }
  return merged
}

export async function fetchHighscores(params: {
  mode?: string
  civilization?: string
  campaignSlot?: string
  mapName?: string
  outcome?: 'won' | 'milestone'
  sort?: 'score' | 'speedrun'
  limit?: number
} = {}): Promise<HighscoreBoardResponse> {
  const query = new URLSearchParams()
  if (params.mode && params.mode !== 'all') query.set('mode', params.mode)
  if (params.civilization && params.civilization !== 'all') query.set('civilization', params.civilization)
  if (params.campaignSlot && params.campaignSlot !== 'all') query.set('campaignSlot', params.campaignSlot)
  if (params.mapName) query.set('mapName', params.mapName)
  if (params.outcome) query.set('outcome', params.outcome)
  if (params.sort && params.sort !== 'score') query.set('sort', params.sort)
  if (params.limit) query.set('limit', String(params.limit))
  const qs = query.toString()
  const res = await fetch(`/api/highscores${qs ? '?' + qs : ''}`, { credentials: 'same-origin' })
  if (!res.ok) throw new Error('Could not load the Hall of Fame.')
  return await res.json() as HighscoreBoardResponse
}

export async function fetchHighscoreReplay(id: number): Promise<HighscoreReplayResponse> {
  const res = await fetch(`/api/highscores/${id}/replay`, { credentials: 'same-origin' })
  const data = await res.json().catch(() => ({})) as HighscoreReplayResponse & { message?: string }
  if (!res.ok || !data.replayJson) throw new Error(data.message ?? 'Could not download this replay.')
  return data
}

export async function submitHighscore(payload: HighscoreSubmission): Promise<{ entry: HighscoreRecord, rank: number, duplicate?: boolean }> {
  let csrf = ''
  if (typeof document !== 'undefined') {
    csrf = document.cookie.split('; ').find(entry => entry.startsWith('X-CSRF-Token='))?.slice('X-CSRF-Token='.length) ?? ''
  }
  const res = await fetch('/api/highscores', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(csrf ? { 'X-CSRF-Token': decodeURIComponent(csrf) } : {}),
    },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({})) as { message?: string, entry?: HighscoreRecord, rank?: number, duplicate?: boolean }
  if (!res.ok || !data.entry) throw new Error(data.message ?? 'Could not record your score.')
  return { entry: data.entry, rank: data.rank ?? 1, duplicate: data.duplicate }
}
