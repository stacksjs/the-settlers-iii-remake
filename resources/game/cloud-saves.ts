/**
 * Client helper for syncing the 8 structured settlement save slots across devices
 * (desktop web, macOS, and iOS Craft builds) via `/api/saves/slots`.
 */

export interface CloudSaveSummary {
  slot: number
  label: string
  mapName: string
  civilization: string
  tick: number
  updatedAt: string
}

export interface CloudSavePayload extends CloudSaveSummary {
  payload: string
}

export async function fetchCloudSaveSlots(): Promise<CloudSaveSummary[]> {
  const res = await fetch('/api/saves/slots', { headers: { Accept: 'application/json' } })
  if (!res.ok) return []
  const data = await res.json() as { slots?: CloudSaveSummary[] }
  return Array.isArray(data.slots) ? data.slots : []
}

export async function fetchCloudSaveSlot(slot: number): Promise<CloudSavePayload | null> {
  const res = await fetch(`/api/saves/slots?slot=${encodeURIComponent(String(slot))}`, { headers: { Accept: 'application/json' } })
  if (!res.ok) return null
  const data = await res.json() as { slot?: CloudSavePayload | null }
  return data.slot ?? null
}

export async function uploadCloudSaveSlot(input: {
  slot: number
  label: string
  mapName: string
  civilization: string
  tick: number
  payload: string
}): Promise<CloudSaveSummary | null> {
  const res = await fetch(`/api/saves/slots/${encodeURIComponent(String(input.slot))}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(input),
  })
  if (!res.ok) return null
  const data = await res.json() as { saved?: CloudSaveSummary }
  return data.saved ?? null
}

export async function deleteCloudSaveSlot(slot: number): Promise<boolean> {
  const res = await fetch(`/api/saves/slots/${encodeURIComponent(String(slot))}`, {
    method: 'DELETE',
    headers: { Accept: 'application/json' },
  })
  return res.ok
}
