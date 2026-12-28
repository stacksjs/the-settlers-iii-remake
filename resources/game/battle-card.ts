/**
 * Shareable 1200x630 Settlers III Match Chronicle Battle Card PNG generator
 * and deterministic Seed Challenge deep-link builder.
 */

export interface SeedChallengeParams {
  seed: number | string
  civilization?: string
  mode?: 'skirmish' | 'quick' | 'daily'
  template?: string
}

export interface BattleCardData {
  outcome: 'won' | 'lost' | 'playing'
  commander: string
  civilization: string
  mapName: string
  seed?: number | null
  score: number
  duration: string
  settlers: number
  buildings: number
  soldiers: number
  goldBars: number
  territoryTiles: number
  deedSummary?: string
}

const CIV_ACCENTS: Record<string, { primary: string, bg: string, title: string, deity: string }> = {
  roman: { primary: '#f5c451', bg: '#26140b', title: 'Roman Empire', deity: 'Jupiter' },
  egyptian: { primary: '#fde047', bg: '#161b2e', title: 'Kingdom of the Nile', deity: 'Horus' },
  asian: { primary: '#6ee7b7', bg: '#0c231e', title: 'Dragon Dynasty', deity: "Ch'ih-Yu" },
  amazon: { primary: '#a3e635', bg: '#132412', title: 'Amazon Sanctuary', deity: "Q'nqüra" },
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** Builds a clean shareable `/play` challenge link for the exact same map seed and civilization. */
export function buildSeedChallengeUrl(origin: string, params: SeedChallengeParams): string {
  const base = origin.replace(/\/+$/, '')
  const url = new URL(`${base}/play`)
  if (params.mode === 'daily') {
    url.searchParams.set('daily', '1')
    return url.toString()
  }
  const cleanSeed = String(params.seed ?? '').replace(/[^0-9]/g, '').slice(0, 10)
  if (cleanSeed) url.searchParams.set('seed', cleanSeed)
  if (params.civilization) url.searchParams.set('civ', params.civilization)
  if (params.mode && params.mode !== 'quick') url.searchParams.set('mode', params.mode)
  if (params.template) url.searchParams.set('template', params.template)
  return url.toString()
}

/** Generates a crisp 1200x630 gilded SVG Match Chronicle Card suitable for PNG rasterization. */
export function renderBattleCardSvg(data: BattleCardData): string {
  const theme = CIV_ACCENTS[data.civilization.toLowerCase()] ?? CIV_ACCENTS.roman!
  const banner = data.outcome === 'won' ? 'VICTORY CHRONICLE' : data.outcome === 'lost' ? 'FALLEN CITADEL' : 'SETTLEMENT DISPATCH'
  const scoreFmt = Number(data.score || 0).toLocaleString('en-US')
  const seedLabel = data.seed ? `Seed #${data.seed}` : 'Classic Realm'
  const stats = [
    { label: 'SCORE', value: scoreFmt },
    { label: 'DURATION', value: data.duration || '0:00' },
    { label: 'SETTLERS', value: String(data.settlers) },
    { label: 'BUILDINGS', value: String(data.buildings) },
    { label: 'SOLDIERS', value: String(data.soldiers) },
    { label: 'GOLD BARS', value: String(data.goldBars) },
  ]

  const statBoxes = stats.map((st, idx) => {
    const col = idx % 3
    const row = Math.floor(idx / 3)
    const x = 76 + col * 356
    const y = 304 + row * 116
    return `<g transform="translate(${x},${y})">
      <rect width="332" height="96" rx="14" fill="rgba(12,8,5,0.72)" stroke="${theme.primary}" stroke-opacity="0.38" stroke-width="1.5"/>
      <text x="24" y="34" fill="#d6c29f" font-family="ui-sans-serif,system-ui,sans-serif" font-size="14" font-weight="700" letter-spacing="2">${escapeXml(st.label)}</text>
      <text x="24" y="76" fill="${idx === 0 ? theme.primary : '#fef3c7'}" font-family="Georgia,serif" font-size="36" font-weight="700">${escapeXml(st.value)}</text>
    </g>`
  }).join('')

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${theme.bg}"/>
      <stop offset="55%" stop-color="#17100b"/>
      <stop offset="100%" stop-color="#0b0806"/>
    </linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#b45309"/>
      <stop offset="50%" stop-color="${theme.primary}"/>
      <stop offset="100%" stop-color="#b45309"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect x="24" y="24" width="1152" height="582" rx="22" fill="none" stroke="url(#gold)" stroke-width="3"/>
  <rect x="36" y="36" width="1128" height="558" rx="16" fill="none" stroke="${theme.primary}" stroke-opacity="0.22" stroke-width="1"/>
  <text x="76" y="96" fill="${theme.primary}" font-family="ui-sans-serif,system-ui,sans-serif" font-size="16" font-weight="800" letter-spacing="4">${escapeXml(banner)} · ${escapeXml(theme.title.toUpperCase())}</text>
  <text x="76" y="168" fill="#fef3c7" font-family="Georgia,serif" font-size="56" font-weight="700">${escapeXml(data.commander || 'Commander')}</text>
  <text x="76" y="216" fill="#d6c29f" font-family="ui-sans-serif,system-ui,sans-serif" font-size="24">${escapeXml(data.mapName)} · ${escapeXml(seedLabel)} · ${data.territoryTiles.toLocaleString('en-US')} tiles claimed</text>
  <line x1="76" y1="256" x2="1124" y2="256" stroke="url(#gold)" stroke-opacity="0.55" stroke-width="2"/>
  ${statBoxes}
  <text x="76" y="568" fill="#a89376" font-family="ui-sans-serif,system-ui,sans-serif" font-size="18" font-weight="600">${escapeXml(data.deedSummary || `Patron Deity: ${theme.deity} · Deterministic Settlers III Gold Engine`)}</text>
  <text x="1124" y="568" text-anchor="end" fill="${theme.primary}" font-family="Georgia,serif" font-size="22" font-weight="700">settlers-remake.app</text>
</svg>`
}

/** Rasterizes a 1200x630 Battle Card SVG to a PNG Blob in the browser for download or clipboard copy. */
export async function renderBattleCardPngBlob(data: BattleCardData): Promise<Blob | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null
  const svg = renderBattleCardSvg(data)
  const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(svgBlob)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Battle card image decode failed'))
      el.src = url
    })
    const canvas = document.createElement('canvas')
    canvas.width = 1200
    canvas.height = 630
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, 1200, 630)
    return await new Promise<Blob | null>(resolve => canvas.toBlob(b => resolve(b), 'image/png'))
  }
  catch {
    return null
  }
  finally {
    URL.revokeObjectURL(url)
  }
}
