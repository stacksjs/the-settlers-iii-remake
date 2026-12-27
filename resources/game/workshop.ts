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
  upvoted: boolean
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
