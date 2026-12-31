import { dailyChallengeFor } from './daily-challenge'

export interface SocialSharePayload {
  title: string
  text: string
  url: string
  imageBlob?: Blob | null
  filename?: string
}

export interface BragCardOptions {
  /** Optional live gameplay canvas to composite inside the framed postcard window. */
  canvas?: HTMLCanvasElement | null
  title: string
  subtitle: string
  civilization: string
  outcome: 'victory' | 'defeat' | 'chronicle'
  score: number
  settlers: number
  soldiers: number
  buildings: number
  durationLabel: string
  seed?: number | null
  mapName?: string
}

export interface DailyShareStats {
  dateKey: string
  title: string
  civilization: string
  seed: number
  score: number
  settlers: number
  durationLabel: string
  durationSeconds?: number
  medal?: 'gold' | 'silver' | 'bronze' | 'none'
  won: boolean
}

export interface BattleChronicleCardOptions {
  reportId: number
  kind: string
  attackerName: string
  defenderName: string
  winner: 'attacker' | 'defender'
  attackerKampfkraftPct: number
  defenderKampfkraftPct: number
  rounds: ReadonlyArray<{ round: number, summary: string, attackerPower: number, defenderPower: number }>
  lootSummary: string
  honorDelta: number
}

/** Builds clean direct social-media sharing URLs for X, Bluesky, Reddit, and WhatsApp. */
export function buildSocialIntents(payload: Pick<SocialSharePayload, 'title' | 'text' | 'url'>): {
  x: string
  bluesky: string
  reddit: string
  whatsapp: string
} {
  const text = payload.text.trim()
  const url = payload.url.trim()
  const combined = [text, url].filter(Boolean).join(' ')
  const xParams = new URLSearchParams()
  if (text) xParams.set('text', text)
  if (url) xParams.set('url', url)
  const redditParams = new URLSearchParams()
  if (url) redditParams.set('url', url)
  if (payload.title || text) redditParams.set('title', payload.title || text)
  return {
    x: `https://twitter.com/intent/tweet?${xParams.toString()}`,
    bluesky: `https://bsky.app/intent/compose?text=${encodeURIComponent(combined)}`,
    reddit: `https://www.reddit.com/submit?${redditParams.toString()}`,
    whatsapp: `https://wa.me/?text=${encodeURIComponent(combined)}`,
  }
}

/** Creates a shareable deep link that drops a friend directly onto the exact map seed and faction. */
export function challengeSeedUrl(
  origin: string,
  opts: { seed?: number | null, civ?: string, template?: string, daily?: boolean },
): string {
  const base = origin.replace(/\/$/, '')
  const params = new URLSearchParams()
  if (opts.daily) params.set('daily', '1')
  if (opts.seed != null && Number.isFinite(opts.seed)) params.set('seed', String(opts.seed))
  if (opts.civ) params.set('civ', opts.civ)
  if (opts.template) params.set('template', opts.template)
  const qs = params.toString()
  return qs ? `${base}/play?${qs}` : `${base}/play`
}

/** Formats a spoiler-free, Wordle-style copyable Daily Challenge result block for social feeds. */
export function formatDailyShareSnippet(stats: DailyShareStats, origin = 'https://settlers-remake.app'): string {
  const badge = stats.won ? '🏆 Victory' : '⚔️ Settlement Chronicle'
  const civEmoji = stats.civilization === 'egyptian' ? '☀️' : stats.civilization === 'asian' ? '🐉' : stats.civilization === 'amazon' ? '🌿' : '🏛️'
  const par = dailyChallengeFor(stats.dateKey).parTimes
  const resolvedMedal = stats.medal
    ?? (stats.won && typeof stats.durationSeconds === 'number' && stats.durationSeconds > 0
      ? (stats.durationSeconds <= par.goldSeconds ? 'gold' : stats.durationSeconds <= par.silverSeconds ? 'silver' : 'bronze')
      : (stats.score >= 3000 ? 'gold' : stats.score >= 1600 ? 'silver' : 'bronze'))
  const medal = resolvedMedal === 'gold' ? '🥇 Gold Par' : resolvedMedal === 'silver' ? '🥈 Silver Par' : '🥉 Bronze Par'
  const link = challengeSeedUrl(origin, { seed: stats.seed, civ: stats.civilization, daily: true })
  return [
    `${civEmoji} The Settlers III Daily · ${stats.dateKey}`,
    `${badge} · ${stats.title}`,
    `📊 ${stats.score.toLocaleString()} pts (${medal}) · 👥 ${stats.settlers} settlers · ⏱️ ${stats.durationLabel}`,
    `🗺️ Seed #${stats.seed} — Play the same island: ${link}`,
  ].join('\n')
}

/** Copies a PNG Blob directly onto the system clipboard for 1-paste sharing into Discord/Slack/X (Craft native or Web Clipboard API). */
export async function copyImageBlobToClipboard(blob: Blob): Promise<boolean> {
  const craftClipboard = (globalThis as unknown as {
    craft?: { clipboard?: { writeImage?: (data: string) => Promise<boolean> | boolean } }
  }).craft?.clipboard
  if (typeof craftClipboard?.writeImage === 'function') {
    try {
      const bytes = new Uint8Array(await blob.arrayBuffer())
      let binary = ''
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      const base64 = typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64')
      const ok = await craftClipboard.writeImage(base64)
      if (ok) return true
    }
    catch { /* fall through to Web Clipboard API */ }
  }
  if (typeof navigator === 'undefined' || !navigator.clipboard || typeof navigator.clipboard.write !== 'function') return false
  const ItemCtor = (globalThis as unknown as { ClipboardItem?: new (items: Record<string, Blob>) => ClipboardItem }).ClipboardItem
  if (!ItemCtor) return false
  try {
    await navigator.clipboard.write([new ItemCtor({ [blob.type || 'image/png']: blob })])
    return true
  }
  catch {
    return false
  }
}

/** Uses native Craft share sheet, Web Share Level 2 (with PNG attachment), or graceful clipboard fallback. */
export async function shareSocialPayload(payload: SocialSharePayload): Promise<'native' | 'web-share' | 'clipboard' | 'cancelled' | 'unsupported'> {
  const filename = payload.filename ?? 'settlers-iii-chronicle.png'
  const craftBridge = (globalThis as unknown as {
    craft?: {
      share?: {
        present?: (args: { title?: string, text?: string, url?: string, imageBase64?: string, filename?: string }) => Promise<boolean> | boolean
      }
    }
  }).craft?.share

  if (craftBridge?.present) {
    try {
      let imageBase64: string | undefined
      if (payload.imageBlob) {
        const bytes = new Uint8Array(await payload.imageBlob.arrayBuffer())
        let binary = ''
        for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
        imageBase64 = typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64')
      }
      const res = await craftBridge.present({ title: payload.title, text: payload.text, url: payload.url, imageBase64, filename })
      return res === false ? 'cancelled' : 'native'
    }
    catch { /* fall through */ }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const shareData: ShareData = { title: payload.title, text: payload.text, url: payload.url }
      if (payload.imageBlob && typeof File !== 'undefined') {
        const file = new File([payload.imageBlob], filename, { type: payload.imageBlob.type || 'image/png' })
        if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
          shareData.files = [file]
        }
      }
      await navigator.share(shareData)
      return 'web-share'
    }
    catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled'
    }
  }

  const copyLine = [payload.text, payload.url].filter(Boolean).join('\n')
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(copyLine)
      return 'clipboard'
    }
    catch { /* ignore */ }
  }
  return 'unsupported'
}

/**
 * Renders a 1200×630 museum-grade OpenGraph-proportioned Settlers III Social Brag Card
 * PNG combining the live settlement canvas with gilded framing, stats pills, and seed badge.
 */
export async function renderSocialBragCard(options: BragCardOptions): Promise<Blob | null> {
  if (typeof document === 'undefined') return null
  const W = 1200
  const H = 630
  const out = document.createElement('canvas')
  out.width = W
  out.height = H
  const ctx = out.getContext('2d')
  if (!ctx) return null

  // Rich parchment-bronze backdrop
  const bg = ctx.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, '#1d130c')
  bg.addColorStop(0.55, '#130d09')
  bg.addColorStop(1, '#26180d')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)

  // Live settlement capture window
  const frameX = 26, frameY = 26, frameW = W - 52, frameH = 446
  ctx.save()
  ctx.beginPath()
  ctx.rect(frameX, frameY, frameW, frameH)
  ctx.clip()
  if (options.canvas && options.canvas.width > 0 && options.canvas.height > 0) {
    const scale = Math.max(frameW / options.canvas.width, frameH / options.canvas.height)
    const dw = options.canvas.width * scale
    const dh = options.canvas.height * scale
    ctx.drawImage(options.canvas, frameX + (frameW - dw) / 2, frameY + (frameH - dh) / 2, dw, dh)
  }
  else {
    ctx.fillStyle = '#241a10'
    ctx.fillRect(frameX, frameY, frameW, frameH)
  }
  // Subtle cinematic bottom vignette inside frame
  const vig = ctx.createLinearGradient(0, frameY + frameH - 130, 0, frameY + frameH)
  vig.addColorStop(0, 'rgba(18, 12, 8, 0)')
  vig.addColorStop(1, 'rgba(18, 12, 8, 0.92)')
  ctx.fillStyle = vig
  ctx.fillRect(frameX, frameY + frameH - 130, frameW, 130)
  ctx.restore()

  // Antique double gold frame border
  ctx.strokeStyle = '#d8a348'
  ctx.lineWidth = 3
  ctx.strokeRect(14, 14, W - 28, H - 28)
  ctx.strokeStyle = 'rgba(245, 212, 122, 0.45)'
  ctx.lineWidth = 1.5
  ctx.strokeRect(frameX, frameY, frameW, frameH)

  // Outcome ribbon & headline
  const ribbonText = options.outcome === 'victory' ? 'VICTORY CHRONICLE' : options.outcome === 'defeat' ? 'FALLEN CITADEL' : 'SETTLEMENT CHRONICLE'
  ctx.fillStyle = options.outcome === 'victory' ? '#f5c542' : options.outcome === 'defeat' ? '#f87171' : '#fcd34d'
  ctx.font = 'bold 14px system-ui, -apple-system, sans-serif'
  ctx.fillText(`THE SETTLERS III REMAKE  ·  ${ribbonText}  ·  ${options.civilization.toUpperCase()}`, 42, 434)

  ctx.fillStyle = '#fef3d6'
  ctx.font = 'bold 34px Georgia, serif'
  ctx.fillText(options.title.slice(0, 44), 42, 466)

  // Footer stat badges
  const stats = [
    { label: 'SCORE', value: options.score.toLocaleString() },
    { label: 'SETTLERS', value: String(options.settlers) },
    { label: 'ARMY', value: String(options.soldiers) },
    { label: 'BUILDINGS', value: String(options.buildings) },
    { label: 'TIME', value: options.durationLabel },
  ]
  const cardW = 166
  stats.forEach((st, idx) => {
    const sx = 32 + idx * (cardW + 12)
    const sy = 492
    ctx.fillStyle = 'rgba(42, 28, 16, 0.92)'
    ctx.fillRect(sx, sy, cardW, 74)
    ctx.strokeStyle = 'rgba(222, 168, 72, 0.45)'
    ctx.lineWidth = 1
    ctx.strokeRect(sx, sy, cardW, 74)
    ctx.fillStyle = '#d4aa62'
    ctx.font = 'bold 11px system-ui, sans-serif'
    ctx.fillText(st.label, sx + 14, sy + 24)
    ctx.fillStyle = '#fff3d4'
    ctx.font = 'bold 24px Georgia, serif'
    ctx.fillText(st.value, sx + 14, sy + 56)
  })

  // Seed & URL stamp on right
  ctx.fillStyle = '#f5d476'
  ctx.font = 'bold 15px Georgia, serif'
  ctx.textAlign = 'right'
  ctx.fillText('settlers-remake.app', W - 36, 524)
  ctx.fillStyle = '#cbb796'
  ctx.font = '13px system-ui, sans-serif'
  const meta = [options.mapName || options.subtitle, options.seed != null ? `Seed #${options.seed}` : ''].filter(Boolean).join(' · ')
  ctx.fillText(meta.slice(0, 46), W - 36, 548)
  ctx.fillStyle = '#a89270'
  ctx.font = '11px system-ui, sans-serif'
  ctx.fillText('Free open-source Settlers III fan project · Web, macOS & iOS', W - 36, 594)
  ctx.textAlign = 'left'

  return await new Promise<Blob | null>(resolve => out.toBlob(b => resolve(b), 'image/png'))
}

/**
 * Renders a 1200×630 Eternal Empire Battle Chronicle card showing attacker vs defender Kampfkraft,
 * 4-round tactical momentum bars, plunder/vault status, and Honor delta.
 */
export async function renderBattleChronicleCard(options: BattleChronicleCardOptions): Promise<Blob | null> {
  if (typeof document === 'undefined') return null
  const W = 1200
  const H = 630
  const out = document.createElement('canvas')
  out.width = W
  out.height = H
  const ctx = out.getContext('2d')
  if (!ctx) return null

  const bg = ctx.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, '#1e120a')
  bg.addColorStop(0.5, '#120b08')
  bg.addColorStop(1, '#2a160c')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)

  ctx.strokeStyle = '#d8a348'
  ctx.lineWidth = 3
  ctx.strokeRect(16, 16, W - 32, H - 32)
  ctx.strokeStyle = 'rgba(245, 212, 122, 0.35)'
  ctx.lineWidth = 1.5
  ctx.strokeRect(28, 28, W - 56, H - 56)

  ctx.fillStyle = '#f5c542'
  ctx.font = 'bold 15px system-ui, -apple-system, sans-serif'
  ctx.fillText(`THE ETERNAL EMPIRE  ·  BATTLE CHRONICLE #${options.reportId}  ·  ${options.kind.toUpperCase()}`, 52, 74)

  ctx.fillStyle = '#fef3d6'
  ctx.font = 'bold 40px Georgia, serif'
  ctx.fillText(`${options.attackerName}  vs  ${options.defenderName}`.slice(0, 50), 52, 126)

  ctx.fillStyle = options.winner === 'attacker' ? '#fbbf24' : '#34d399'
  ctx.font = 'bold 18px system-ui, sans-serif'
  ctx.fillText(
    options.winner === 'attacker'
      ? `VICTORY FOR ${options.attackerName.toUpperCase()}  ·  Kampfkraft ${options.attackerKampfkraftPct}% vs ${options.defenderKampfkraftPct}%`
      : `CITADEL HELD BY ${options.defenderName.toUpperCase()}  ·  Kampfkraft ${options.defenderKampfkraftPct}% vs ${options.attackerKampfkraftPct}%`,
    52,
    162,
  )

  // 4-round momentum bars
  options.rounds.slice(0, 4).forEach((r, idx) => {
    const y = 202 + idx * 78
    ctx.fillStyle = 'rgba(42, 26, 15, 0.85)'
    ctx.fillRect(52, y, W - 104, 62)
    ctx.strokeStyle = 'rgba(222, 168, 72, 0.35)'
    ctx.lineWidth = 1
    ctx.strokeRect(52, y, W - 104, 62)

    const total = Math.max(1, r.attackerPower + r.defenderPower)
    const atkPct = r.attackerPower / total
    ctx.fillStyle = '#d97706'
    ctx.fillRect(64, y + 38, Math.round((W - 128) * atkPct), 12)
    ctx.fillStyle = '#059669'
    ctx.fillRect(64 + Math.round((W - 128) * atkPct), y + 38, Math.round((W - 128) * (1 - atkPct)), 12)

    ctx.fillStyle = '#fef3c7'
    ctx.font = 'bold 13px system-ui, sans-serif'
    ctx.fillText(`Round ${r.round}: ${r.summary.slice(0, 96)}`, 64, y + 25)
  })

  // Bottom loot & honor strip
  ctx.fillStyle = '#f5d476'
  ctx.font = 'bold 18px Georgia, serif'
  ctx.fillText(`Spoils: ${options.lootSummary.slice(0, 62)}`, 52, 558)
  ctx.fillStyle = '#cbd5e1'
  ctx.font = 'bold 16px system-ui, sans-serif'
  ctx.fillText(`Honor ${options.honorDelta >= 0 ? '+' : ''}${options.honorDelta}  ·  settlers-remake.app/kingdom`, 52, 588)

  return await new Promise<Blob | null>(resolve => out.toBlob(b => resolve(b), 'image/png'))
}

export interface EmpireShowcaseCardOptions {
  colonyName: string
  commanderName: string
  guildTag?: string
  civilization: string
  age: number
  ascensionLevel: number
  powerScore: number
  kampfkraftPct: number
  honor: number
  wonderStage: number
  biomeLabel?: string
  /** Optional 5x5 grid cells (`buildingId` or null) to render a stylized mini-city preview. */
  miniGrid?: ReadonlyArray<string | null>
}

/**
 * Renders a 1200x630 gilded parchment PNG showcase card for an Eternal Empire
 * featuring a stylized mini-grid preview, Great Wonder stage, Ascension Stars,
 * Power Score, Kampfkraft %, and Guild [TAG].
 */
export async function renderEmpireCardPng(options: EmpireShowcaseCardOptions): Promise<Blob | null> {
  if (typeof document === 'undefined') return null
  const W = 1200
  const H = 630
  const out = document.createElement('canvas')
  out.width = W
  out.height = H
  const ctx = out.getContext('2d')
  if (!ctx) return null

  const bg = ctx.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, '#1e130b')
  bg.addColorStop(0.5, '#130c08')
  bg.addColorStop(1, '#2b190d')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)

  ctx.strokeStyle = '#d99a32'
  ctx.lineWidth = 3
  ctx.strokeRect(18, 18, W - 36, H - 36)
  ctx.strokeStyle = 'rgba(245, 212, 122, 0.35)'
  ctx.lineWidth = 1.5
  ctx.strokeRect(30, 30, W - 60, H - 60)

  const tagPrefix = options.guildTag ? `[${options.guildTag}] ` : ''
  const stars = options.ascensionLevel > 0 ? `  ${'★'.repeat(Math.min(5, options.ascensionLevel))}` : ''
  ctx.fillStyle = '#f5c542'
  ctx.font = 'bold 16px system-ui, -apple-system, sans-serif'
  ctx.fillText(`THE ETERNAL EMPIRE  ·  AGE ${options.age}  ·  ${options.civilization.toUpperCase()}${options.biomeLabel ? `  ·  ${options.biomeLabel.toUpperCase()}` : ''}`, 56, 78)

  ctx.fillStyle = '#fff3d6'
  ctx.font = 'bold 46px Georgia, serif'
  ctx.fillText(`${tagPrefix}${options.colonyName}${stars}`.slice(0, 36), 56, 138)

  ctx.fillStyle = '#e7cfa0'
  ctx.font = '600 22px system-ui, sans-serif'
  ctx.fillText(`Ruled by ${options.commanderName}`, 56, 178)

  // Stat tiles
  const stats = [
    { label: 'EMPIRE POWER', value: options.powerScore.toLocaleString('en-US'), color: '#fbbf24' },
    { label: 'KAMPFKRAFT', value: `${options.kampfkraftPct}%`, color: '#f87171' },
    { label: 'HONOR', value: options.honor.toLocaleString('en-US'), color: '#38bdf8' },
    { label: 'GREAT WONDER', value: `Stage ${options.wonderStage}/5`, color: '#34d399' },
  ]
  stats.forEach((st, idx) => {
    const col = idx % 2
    const row = Math.floor(idx / 2)
    const x = 56 + col * 320
    const y = 224 + row * 124
    ctx.fillStyle = 'rgba(38, 24, 14, 0.88)'
    ctx.fillRect(x, y, 296, 102)
    ctx.strokeStyle = 'rgba(222, 168, 72, 0.4)'
    ctx.lineWidth = 1.5
    ctx.strokeRect(x, y, 296, 102)
    ctx.fillStyle = '#c8b08a'
    ctx.font = 'bold 12px system-ui, sans-serif'
    ctx.fillText(st.label, x + 20, y + 32)
    ctx.fillStyle = st.color
    ctx.font = 'bold 34px Georgia, serif'
    ctx.fillText(st.value, x + 20, y + 78)
  })

  // Stylized 5x5 Capital Mini-Grid preview on the right
  const gridX = 740
  const gridY = 128
  const cellSize = 72
  const gap = 8
  ctx.fillStyle = 'rgba(28, 17, 10, 0.92)'
  ctx.fillRect(gridX - 18, gridY - 40, 412, 434)
  ctx.strokeStyle = 'rgba(245, 197, 66, 0.45)'
  ctx.strokeRect(gridX - 18, gridY - 40, 412, 434)
  ctx.fillStyle = '#f5c542'
  ctx.font = 'bold 13px system-ui, sans-serif'
  ctx.fillText('CAPITAL CITADEL LAYOUT', gridX, gridY - 14)

  const grid = options.miniGrid ?? []
  for (let i = 0; i < 25; i++) {
    const gx = i % 5
    const gy = Math.floor(i / 5)
    const cx = gridX + gx * (cellSize + gap)
    const cy = gridY + gy * (cellSize + gap)
    const id = grid[i] ?? null
    const isKeep = i === 12
    ctx.fillStyle = isKeep ? '#92400e' : id ? '#3f2a17' : 'rgba(255, 240, 210, 0.05)'
    ctx.fillRect(cx, cy, cellSize, cellSize)
    ctx.strokeStyle = isKeep ? '#fbbf24' : id ? 'rgba(245, 197, 66, 0.55)' : 'rgba(255, 255, 255, 0.08)'
    ctx.lineWidth = isKeep ? 2 : 1
    ctx.strokeRect(cx, cy, cellSize, cellSize)
    if (id || isKeep) {
      ctx.fillStyle = '#fef3c7'
      ctx.font = 'bold 11px system-ui, sans-serif'
      ctx.fillText((isKeep ? 'KEEP' : String(id)).slice(0, 8).toUpperCase(), cx + 8, cy + 40)
    }
  }

  ctx.fillStyle = '#d9b984'
  ctx.font = '600 18px system-ui, sans-serif'
  ctx.fillText('The Settlers III Remake  ·  settlers-remake.app/kingdom', 56, 574)

  return await new Promise<Blob | null>(resolve => out.toBlob(b => resolve(b), 'image/png'))
}

/** Triggers a browser PNG download for a rendered card Blob (isolated outside .stx templates). */
export function downloadBlobFile(blob: Blob, filename: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}
