import type { CampaignProgressSnapshot } from './campaigns'

export interface CloudCampaignProgress {
  completed: string[]
  bestTimes?: Record<string, number>
  lastGroup: string | null
  totalWins: number
  updatedAt: string | null
}

function csrfToken(): string {
  if (typeof document === 'undefined') return ''
  const raw = document.cookie.split('; ').find(entry => entry.startsWith('X-CSRF-Token='))?.slice('X-CSRF-Token='.length) ?? ''
  return raw ? decodeURIComponent(raw) : ''
}

export function mergeCampaignProgress(
  local: (CampaignProgressSnapshot & { lastGroup?: string, bestTimes?: Record<string, number> }) | null,
  cloud: CloudCampaignProgress | null,
): CampaignProgressSnapshot & { lastGroup?: string, bestTimes: Record<string, number> } {
  const merged = new Set<string>()
  for (const slot of local?.completed ?? []) merged.add(slot)
  for (const slot of cloud?.completed ?? []) merged.add(slot)
  const attempted = new Set<string>(local?.attempted ?? [])
  for (const slot of merged) attempted.add(slot)
  const lastOutcomes: CampaignProgressSnapshot['lastOutcomes'] = { ...(local?.lastOutcomes ?? {}) }
  for (const slot of merged) {
    if (!lastOutcomes[slot]) lastOutcomes[slot] = 'won'
  }
  const bestTimes: Record<string, number> = { ...(local?.bestTimes ?? {}) }
  for (const [slot, secs] of Object.entries(cloud?.bestTimes ?? {})) {
    if (secs > 0 && (!bestTimes[slot] || secs < bestTimes[slot]!)) bestTimes[slot] = secs
  }
  const lastGroup = local?.lastGroup || cloud?.lastGroup || undefined
  return {
    version: 1,
    completed: Array.from(merged).sort(),
    attempted: Array.from(attempted).sort(),
    lastOutcomes,
    bestTimes,
    ...(lastGroup ? { lastGroup } : {}),
  }
}

export async function fetchCloudCampaignProgress(): Promise<CloudCampaignProgress | null> {
  try {
    const res = await fetch('/api/campaigns/progress', {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) return null
    return await res.json() as CloudCampaignProgress
  }
  catch {
    return null
  }
}

export async function pushCloudCampaignProgress(
  completed: string[],
  lastGroup?: string | null,
  bestTimes?: Record<string, number>,
): Promise<CloudCampaignProgress | null> {
  try {
    const token = csrfToken()
    const res = await fetch('/api/campaigns/progress', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(token ? { 'X-CSRF-Token': token } : {}),
      },
      body: JSON.stringify({ completed, lastGroup: lastGroup ?? '', bestTimes: bestTimes ?? {} }),
    })
    if (!res.ok) return null
    return await res.json() as CloudCampaignProgress
  }
  catch {
    return null
  }
}
