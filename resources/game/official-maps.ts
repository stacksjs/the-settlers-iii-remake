import type { CampaignMissionSpec } from './campaign-catalog'
import { CAMPAIGN_BY_SLOT } from './campaign-catalog'
import { buildCampaignMissionDefinition, campaignStart } from './campaigns'
import { startMission, validateMission } from '@stacksjs/ts-game-engine/simulation/mission'
import { loadUserS3Map, type LoadedOriginalMap } from './original-map-loader'

export interface OfficialClassicMap {
  readonly slug: string
  readonly name: string
  readonly size: number
  readonly players: number
  readonly category: 'multiplayer' | 'singleplayer'
  readonly summary: string
  readonly url: string
}

/** Curated set of 12 iconic 1998/1999 handcrafted Settlers III Single & Multiplayer maps. */
export const OFFICIAL_CLASSIC_MAPS: readonly OfficialClassicMap[] = [
  { slug: 'quick-256', name: 'Quick 256', size: 256, players: 2, category: 'multiplayer', summary: 'Fast 1v1 classic skirmish', url: '/maps/classic/quick-256.map.gz' },
  { slug: 'lakes-384', name: 'Lakes', size: 384, players: 2, category: 'multiplayer', summary: 'Twin inland lakes & chokepoints', url: '/maps/classic/lakes-384.map.gz' },
  { slug: 'beginner-1', name: 'Beginner I', size: 448, players: 2, category: 'singleplayer', summary: 'Classic gentle introductory valley', url: '/maps/classic/beginner-1.map.gz' },
  { slug: 'paradise-384', name: 'Paradise', size: 384, players: 4, category: 'multiplayer', summary: '4-player lush island ring', url: '/maps/classic/paradise-384.map.gz' },
  { slug: 'utopia-448', name: 'Utopia', size: 448, players: 4, category: 'multiplayer', summary: 'Balanced 4-seat classic arena', url: '/maps/classic/utopia-448.map.gz' },
  { slug: 'frontier-448', name: 'Frontier', size: 448, players: 2, category: 'multiplayer', summary: 'Amazons expansion border clash', url: '/maps/classic/frontier-448.map.gz' },
  { slug: 'marinea-448', name: 'Marinea', size: 448, players: 4, category: 'singleplayer', summary: 'Naval expansion & coastal harbors', url: '/maps/classic/marinea-448.map.gz' },
  { slug: 'maberia-512', name: 'Maberia', size: 512, players: 4, category: 'multiplayer', summary: 'Rich mountain core 4-player battle', url: '/maps/classic/maberia-512.map.gz' },
  { slug: '1on1-576', name: '1on1', size: 576, players: 4, category: 'multiplayer', summary: 'Tournament-favorite mirror continent', url: '/maps/classic/1on1-576.map.gz' },
  { slug: 'egypt-640', name: 'Egypt', size: 640, players: 4, category: 'singleplayer', summary: 'Nile delta & desert oases', url: '/maps/classic/egypt-640.map.gz' },
  { slug: 'italy-640', name: 'Italy', size: 640, players: 4, category: 'singleplayer', summary: 'Mediterranean peninsula campaign', url: '/maps/classic/italy-640.map.gz' },
  { slug: 'goldrush-640', name: 'Goldrush', size: 640, players: 4, category: 'singleplayer', summary: 'High-stakes mountain gold veins', url: '/maps/classic/goldrush-640.map.gz' },
]

export function officialCampaignMapUrl(slot: string): string | null {
  return CAMPAIGN_BY_SLOT.has(slot) ? `/maps/campaign/${slot}.map.gz` : null
}

/** All 48 canonical campaign slots that ship original 1998/1999 voice-acted briefing MP3s. */
export const OFFICIAL_BRIEFING_SLOTS: ReadonlySet<string> = new Set([
  ...Array.from({ length: 8 }, (_, i) => `base-roman-${String(i + 1).padStart(2, '0')}`),
  ...Array.from({ length: 8 }, (_, i) => `base-egyptian-${String(i + 1).padStart(2, '0')}`),
  ...Array.from({ length: 8 }, (_, i) => `base-asian-${String(i + 1).padStart(2, '0')}`),
  ...Array.from({ length: 12 }, (_, i) => `amazons-${String(i + 1).padStart(2, '0')}`),
  ...Array.from({ length: 12 }, (_, i) => `three-gods-${String(i + 1).padStart(2, '0')}`),
])

export function officialBriefingAudioUrl(slot: string): string | null {
  return OFFICIAL_BRIEFING_SLOTS.has(slot) ? `/audio/briefings/${slot}.mp3` : null
}

let activeBriefingAudio: HTMLAudioElement | null = null

export function stopOfficialBriefingAudio(): void {
  if (!activeBriefingAudio) return
  activeBriefingAudio.onended = null
  activeBriefingAudio.onerror = null
  try { activeBriefingAudio.pause() }
  catch { /* ignore */ }
  try { activeBriefingAudio.removeAttribute('src'); activeBriefingAudio.load() }
  catch { /* ignore */ }
  activeBriefingAudio = null
}

/** Streams the genuine 1998/1999 voice-acted briefing MP3 for a campaign chapter, returning true if started. */
export function playOfficialBriefingAudio(slot: string, volume = 0.9, onEnd?: () => void): Promise<boolean> {
  stopOfficialBriefingAudio()
  const url = officialBriefingAudioUrl(slot)
  if (!url || typeof Audio === 'undefined') return Promise.resolve(false)
  return new Promise(resolve => {
    let settled = false
    const finish = (ok: boolean) => { if (!settled) { settled = true; resolve(ok) } }
    try {
      const el = new Audio(url)
      el.preload = 'auto'
      el.volume = Math.max(0, Math.min(1, volume))
      activeBriefingAudio = el
      el.onended = () => { if (activeBriefingAudio === el) activeBriefingAudio = null; onEnd?.() }
      el.onerror = () => { if (activeBriefingAudio === el) activeBriefingAudio = null; finish(false) }
      const p = el.play()
      if (p && typeof p.then === 'function') {
        p.then(() => finish(true)).catch(() => { if (activeBriefingAudio === el) activeBriefingAudio = null; finish(false) })
      }
      else {
        finish(true)
      }
    }
    catch {
      stopOfficialBriefingAudio()
      finish(false)
    }
  })
}

export function officialClassicMapBySlug(slug: string): OfficialClassicMap | undefined {
  return OFFICIAL_CLASSIC_MAPS.find(m => m.slug === slug)
}

const prefetchedMapBytes = new Map<string, Promise<Uint8Array | null>>()
const prefetchedAudioUrls = new Set<string>()

/** Warms an official `.map.gz` archive in the browser cache & memory on button hover/focus so launch is instant. */
export function prefetchOfficialMap(url: string | null | undefined): void {
  if (!url || typeof fetch !== 'function' || prefetchedMapBytes.has(url)) return
  if (prefetchedMapBytes.size >= 8) {
    const oldest = prefetchedMapBytes.keys().next().value
    if (oldest) prefetchedMapBytes.delete(oldest)
  }
  const pending = fetchOfficialMapBytes(url).catch(() => null)
  prefetchedMapBytes.set(url, pending)
}

/** Prefetches both the original 1998 campaign `.map.gz` and voice-acted briefing MP3 on hover/focus. */
export function prefetchCampaignAssets(slot: string | null | undefined): void {
  if (!slot) return
  prefetchOfficialMap(officialCampaignMapUrl(slot))
  const audioUrl = officialBriefingAudioUrl(slot)
  if (audioUrl && typeof fetch === 'function' && !prefetchedAudioUrls.has(audioUrl)) {
    prefetchedAudioUrls.add(audioUrl)
    void fetch(audioUrl, { cache: 'force-cache' }).catch(() => { prefetchedAudioUrls.delete(audioUrl) })
  }
}

/** Fetches an official gzipped `.map.gz` binary and transparently decompresses it via DecompressionStream. */
export async function fetchOfficialMapBytes(url: string, signal?: AbortSignal): Promise<Uint8Array | null> {
  if (typeof fetch !== 'function') return null
  const cached = !signal ? prefetchedMapBytes.get(url) : undefined
  if (cached) {
    const resolved = await cached
    if (resolved) return resolved
    prefetchedMapBytes.delete(url)
  }
  try {
    const res = await fetch(url, { cache: 'force-cache', signal })
    if (!res.ok) return null
    const raw = new Uint8Array(await res.arrayBuffer())
    if (raw.byteLength < 16) return null
    // Check gzip magic header (0x1f 0x8b); if CDN already decompressed transparently, return raw bytes directly.
    if (raw[0] === 0x1f && raw[1] === 0x8b) {
      if (typeof DecompressionStream === 'undefined') return null
      const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'), signal ? { signal } : undefined)
      return new Uint8Array(await new Response(stream).arrayBuffer())
    }
    return raw
  }
  catch {
    return null
  }
}

/**
 * Loads an authentic 1998/1999 Blue Byte `.MAP` binary into a campaign session,
 * preserving the handcrafted terrain, starts, and briefings while binding the
 * campaign slot's progress identity and objectives cleanly.
 */
export function createCampaignSessionFromOriginal(
  spec: CampaignMissionSpec,
  bytes: Uint8Array,
  opts?: { heroic?: boolean },
): LoadedOriginalMap {
  const loaded = loadUserS3Map(bytes, `${spec.title}.map`, spec.seed)
  const { session } = loaded
  if (opts?.heroic) {
    for (let i = 1; i < loaded.seats.length; i++) {
      const seat = loaded.seats[i]!
      if (!seat.ally) seat.difficulty = 'hard'
    }
  }
  if (!session.state.mission || loaded.mode === 'sandbox') {
    const missionDef = buildCampaignMissionDefinition(spec, campaignStart(session))
    const validated = validateMission(missionDef, {
      players: session.state.players.length,
      width: session.state.map.width,
      height: session.state.map.height,
      goods: session.rules.goods,
      buildings: session.rules.buildings.map(b => b.id),
    })
    session.state.mission = startMission(validated, session.state.players.length)
  }
  else {
    session.state.mission = {
      ...session.state.mission,
      definition: { ...session.state.mission.definition, id: `campaign-${spec.slot}` },
    }
  }
  session.identity.content = {
    id: `campaign:${spec.slot}`,
    digest: `original-1998:${loaded.mapDigest.slice(0, 12)}`,
  }
  return loaded
}
