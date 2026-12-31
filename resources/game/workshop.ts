import type { WorkshopPreview } from './workshop-preview'

export interface WorkshopMapSummary {
  id: number
  authorName: string
  authorHandle?: string
  title: string
  description: string
  width: number
  height: number
  playerCount: number
  goalCount: number
  tags: string[]
  upvotes: number
  plays: number
  versionNum?: number
  changelog?: string
  upvoted: boolean
  isDailySpotlight?: boolean
  spotlightPlays?: number
  preview?: WorkshopPreview
  createdAt: string
}

export interface WorkshopMapDetail extends WorkshopMapSummary {
  scenarioJson: string
}

export interface WorkshopListResponse {
  maps: WorkshopMapSummary[]
  total: number
}

export interface WorkshopComment {
  id: number
  mapId: number
  authorName: string
  authorHandle?: string
  body: string
  createdAt: string
}

const EDITOR_FORK_KEY = 'settlers-workshop-fork'

function csrfToken(): string {
  if (typeof document === 'undefined') return ''
  const raw = document.cookie.split('; ').find(entry => entry.startsWith('X-CSRF-Token='))?.slice('X-CSRF-Token='.length) ?? ''
  return raw ? decodeURIComponent(raw) : ''
}

export function stageWorkshopFork(json: string): void {
  sessionStorage.setItem(EDITOR_FORK_KEY, json)
}

export function takeWorkshopFork(): string | null {
  try {
    const raw = sessionStorage.getItem(EDITOR_FORK_KEY)
    if (raw !== null) sessionStorage.removeItem(EDITOR_FORK_KEY)
    return raw
  }
  catch {
    return null
  }
}

export interface WorkshopCollectionItem {
  slug: string
  title: string
  description: string
  filterTag: string
  filterPlayers: number
  maps: WorkshopMapSummary[]
}

export async function fetchWorkshopCollections(): Promise<WorkshopCollectionItem[]> {
  const res = await fetch('/api/workshop/collections', { credentials: 'same-origin' })
  if (!res.ok) return []
  const data = await res.json().catch(() => ({})) as { collections?: WorkshopCollectionItem[] }
  return Array.isArray(data.collections) ? data.collections : []
}

export async function fetchWorkshopMaps(params: {
  q?: string
  players?: number | ''
  sort?: 'popular' | 'newest' | 'plays'
  limit?: number
} = {}): Promise<WorkshopListResponse> {
  const query = new URLSearchParams()
  if (params.q?.trim()) query.set('q', params.q.trim())
  if (params.players) query.set('players', String(params.players))
  if (params.sort && params.sort !== 'popular') query.set('sort', params.sort)
  if (params.limit) query.set('limit', String(params.limit))
  const qs = query.toString()
  const res = await fetch(`/api/workshop/maps${qs ? '?' + qs : ''}`, { credentials: 'same-origin' })
  if (!res.ok) throw new Error('Could not load the Community Workshop.')
  return await res.json() as WorkshopListResponse
}

export async function fetchWorkshopMap(id: number): Promise<WorkshopMapDetail> {
  const res = await fetch(`/api/workshop/maps/${id}`, { credentials: 'same-origin' })
  const data = await res.json().catch(() => ({})) as WorkshopMapDetail & { message?: string }
  if (!res.ok || !data.scenarioJson) throw new Error(data.message ?? 'Could not load that workshop map.')
  return data
}

export async function publishWorkshopMap(payload: {
  title: string
  description: string
  tags: string
  scenarioJson: string
}): Promise<WorkshopMapDetail> {
  const token = csrfToken()
  const res = await fetch('/api/workshop/maps', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'X-CSRF-Token': token } : {}),
    },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({})) as WorkshopMapDetail & { message?: string }
  if (!res.ok || !data.id) throw new Error(data.message ?? 'Could not publish this map. Sign in first if needed.')
  return data
}

export async function toggleWorkshopUpvote(id: number): Promise<{ id: number, upvotes: number, upvoted: boolean }> {
  const token = csrfToken()
  const res = await fetch(`/api/workshop/maps/${id}/upvote`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: token ? { 'X-CSRF-Token': token } : {},
  })
  const data = await res.json().catch(() => ({})) as { id?: number, upvotes?: number, upvoted?: boolean, message?: string }
  if (!res.ok || typeof data.upvotes !== 'number') throw new Error(data.message ?? 'Sign in to upvote community maps.')
  return { id, upvotes: data.upvotes, upvoted: !!data.upvoted }
}

export async function incrementWorkshopPlay(id: number): Promise<void> {
  const token = csrfToken()
  await fetch(`/api/workshop/maps/${id}/play`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: token ? { 'X-CSRF-Token': token } : {},
  }).catch(() => {})
}

export async function fetchWorkshopComments(id: number): Promise<WorkshopComment[]> {
  const res = await fetch(`/api/workshop/maps/${id}/comments`, { credentials: 'same-origin' })
  if (!res.ok) throw new Error('Could not load map comments.')
  const data = await res.json() as { comments?: WorkshopComment[] }
  return data.comments ?? []
}

export async function postWorkshopComment(id: number, body: string): Promise<WorkshopComment> {
  const token = csrfToken()
  const res = await fetch(`/api/workshop/maps/${id}/comments`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(token ? { 'X-CSRF-Token': token } : {}),
    },
    body: JSON.stringify({ body }),
  })
  const data = await res.json().catch(() => ({})) as { comment?: WorkshopComment, message?: string }
  if (!res.ok || !data.comment) throw new Error(data.message ?? 'Sign in to post a map note or comment.')
  return data.comment
}
