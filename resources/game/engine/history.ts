import type { Session } from './session'
import { strength } from './military'

export type HistoryMetric = 'land' | 'settlers' | 'soldiers' | 'buildings' | 'goodsProduced' | 'combatStrength' | 'manna' | 'score'
export type HistoryPageId = 'overview' | 'economy' | 'military' | 'goods' | 'society'

export const HISTORY_PAGES: readonly { id: HistoryPageId, label: string, defaultMetric: HistoryMetric }[] = [
  { id: 'overview', label: 'Overview', defaultMetric: 'score' },
  { id: 'economy', label: 'Economy', defaultMetric: 'goodsProduced' },
  { id: 'military', label: 'Military', defaultMetric: 'soldiers' },
  { id: 'goods', label: 'Goods', defaultMetric: 'buildings' },
  { id: 'society', label: 'Society', defaultMetric: 'settlers' },
]

export const COMPARE_GOODS = ['plank', 'stone', 'iron', 'gold', 'sword', 'bow', 'wine'] as const

export const HISTORY_METRICS: readonly { id: HistoryMetric, label: string, unit: string }[] = [
  { id: 'land', label: 'Territory', unit: 'tiles' },
  { id: 'settlers', label: 'Population', unit: 'settlers' },
  { id: 'soldiers', label: 'Military', unit: 'soldiers' },
  { id: 'buildings', label: 'Buildings', unit: 'active' },
  { id: 'goodsProduced', label: 'Economy', unit: 'goods' },
  { id: 'combatStrength', label: 'Strength', unit: '%' },
  { id: 'manna', label: 'Manna', unit: 'manna' },
  { id: 'score', label: 'Score', unit: 'pts' },
]

export interface PlayerHistorySample {
  id: number
  name: string
  civilization: string
  land: number
  settlers: number
  soldiers: number
  buildings: number
  goodsProduced: number
  combatStrength: number
  manna: number
  score: number
  deaths: number
  captures: number
  buildingsLost: number
  producedByGood: Record<string, number>
}

export interface HistoryPoint {
  tick: number
  minute: number
  players: PlayerHistorySample[]
}

export const HISTORY_SAMPLE_TICKS = 300
const MAX_HISTORY_POINTS = 240
const SERIES_COLORS = ['#f5c542', '#38bdf8', '#4ade80', '#f472b6', '#fb923c', '#a78bfa'] as const

/** Computes a deterministic per-player history snapshot from the live session. */
export function sampleMatchHistory(session: Session): HistoryPoint {
  const { state, context, rules } = session
  const count = state.players.length
  const land = new Uint32Array(count + 1)
  const owner = state.map.owner
  for (let i = 0; i < owner.length; i++) {
    const o = owner[i]!
    if (o > 0 && o <= count) land[o]!++
  }
  const settlers = new Uint32Array(count + 1)
  const soldiers = new Uint32Array(count + 1)
  for (const s of state.settlers.values()) {
    if (s.owner > 0 && s.owner <= count) {
      settlers[s.owner]!++
      if (s.soldier) soldiers[s.owner]!++
    }
  }
  const buildings = new Uint32Array(count + 1)
  for (const b of state.buildings.values()) {
    if (b.owner > 0 && b.owner <= count && b.phase === 'active') buildings[b.owner]!++
  }
  const neutralTile = Math.floor(state.map.height / 2) * state.map.width + Math.floor(state.map.width / 2)
  const captures = new Uint32Array(count + 1)
  const buildingsLost = new Uint32Array(count + 1)
  for (let i = 0; i < state.events.length; i++) {
    const ev = state.events[i]!
    if (ev.player <= 0 || ev.player > count) continue
    if (ev.type === 'capture') captures[ev.player]!++
    else if (ev.type === 'captured') buildingsLost[ev.player]!++
  }
  const players: PlayerHistorySample[] = state.players.map(p => {
    const pLedger = state.ledger[p.id]
    const prod = pLedger?.produced ?? {}
    let goodsProduced = 0
    for (const k in prod) goodsProduced += prod[k]!
    const combatStrength = Math.round(strength(context, p.id, neutralTile) / 10)
    const manna = p.religion?.produced ?? 0
    const l = land[p.id] ?? 0
    const pop = settlers[p.id] ?? 0
    const mil = soldiers[p.id] ?? 0
    const bld = buildings[p.id] ?? 0
    const score = l * 2 + pop * 10 + mil * 25 + bld * 35 + goodsProduced * 3 + manna * 8
    return {
      id: p.id,
      name: p.name,
      civilization: p.civilization,
      land: l,
      settlers: pop,
      soldiers: mil,
      buildings: bld,
      goodsProduced,
      combatStrength,
      manna,
      score,
      deaths: pLedger?.deaths ?? 0,
      captures: captures[p.id] ?? 0,
      buildingsLost: buildingsLost[p.id] ?? 0,
      producedByGood: { ...prod },
    }
  })
  const tickRate = Math.max(1, rules.tickRate)
  return {
    tick: state.tick,
    minute: Math.round((state.tick / (tickRate * 60)) * 10) / 10,
    players,
  }
}

export interface MatchHistoryTracker {
  record: (session: Session) => boolean
  points: () => readonly HistoryPoint[]
  reset: () => void
}

/** Tracks periodic 30-second match history samples for multi-player charts. */
export function createMatchHistory(): MatchHistoryTracker {
  let samples: HistoryPoint[] = []
  let lastTick = -HISTORY_SAMPLE_TICKS
  return {
    record(session: Session): boolean {
      const tick = session.state.tick
      if (samples.length > 0 && tick < lastTick) {
        samples = []
        lastTick = -HISTORY_SAMPLE_TICKS
      }
      if (samples.length > 0 && tick - lastTick < HISTORY_SAMPLE_TICKS) return false
      lastTick = tick
      samples.push(sampleMatchHistory(session))
      if (samples.length > MAX_HISTORY_POINTS) samples.shift()
      return true
    },
    points: () => samples,
    reset() {
      samples = []
      lastTick = -HISTORY_SAMPLE_TICKS
    },
  }
}

/** Renders a self-contained SVG data URI comparing all players across match time for one metric. */
export function historyChartDataUrl(points: readonly HistoryPoint[], metric: HistoryMetric, width = 520, height = 190): string {
  const padL = 42, padR = 14, padT = 16, padB = 26
  const plotW = Math.max(40, width - padL - padR)
  const plotH = Math.max(40, height - padT - padB)
  const players = points[points.length - 1]?.players ?? []
  let maxVal = 1
  for (const pt of points) {
    for (const p of pt.players) {
      const v = p[metric]
      if (v > maxVal) maxVal = v
    }
  }
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`,
    `<rect width="${width}" height="${height}" rx="10" fill="#140e09" stroke="rgba(226,170,68,0.35)"/>`,
  ]
  for (let i = 0; i <= 4; i++) {
    const y = padT + (plotH * i) / 4
    const labelVal = Math.round(maxVal * (1 - i / 4))
    parts.push(`<line x1="${padL}" y1="${y.toFixed(1)}" x2="${padL + plotW}" y2="${y.toFixed(1)}" stroke="rgba(226,170,68,0.14)" stroke-dasharray="3 3"/>`)
    parts.push(`<text x="${padL - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="#cbb791" font-size="9" font-family="ui-monospace,monospace">${labelVal}</text>`)
  }
  const count = points.length
  for (let pIdx = 0; pIdx < players.length; pIdx++) {
    const color = SERIES_COLORS[pIdx % SERIES_COLORS.length]!
    const coords = points.map((pt, idx) => {
      const x = count <= 1 ? padL : padL + (idx / (count - 1)) * plotW
      const val = pt.players[pIdx]?.[metric] ?? 0
      const y = padT + plotH - (val / maxVal) * plotH
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    if (coords.length === 1) {
      const [cx, cy] = coords[0]!.split(',')
      parts.push(`<circle cx="${cx}" cy="${cy}" r="3.5" fill="${color}"/>`)
    }
    else if (coords.length > 1) {
      parts.push(`<polyline fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" points="${coords.join(' ')}"/>`)
    }
  }
  const lastMin = points[count - 1]?.minute ?? 0
  parts.push(`<text x="${padL}" y="${height - 8}" fill="#cbb791" font-size="9" font-family="ui-monospace,monospace">0m</text>`)
  parts.push(`<text x="${padL + plotW}" y="${height - 8}" text-anchor="end" fill="#cbb791" font-size="9" font-family="ui-monospace,monospace">${lastMin.toFixed(1)}m</text>`)
  parts.push('</svg>')
  return `data:image/svg+xml;utf8,${encodeURIComponent(parts.join(''))}`
}

/** Renders a per-good cumulative production SVG chart comparing all players over match time. */
export function goodComparisonChartDataUrl(points: readonly HistoryPoint[], good: string, width = 520, height = 190): string {
  const mapped: HistoryPoint[] = points.map(pt => ({
    ...pt,
    players: pt.players.map(p => ({ ...p, goodsProduced: p.producedByGood[good] ?? 0 })),
  }))
  return historyChartDataUrl(mapped, 'goodsProduced', width, height)
}

/** Returns the history snapshot at a clamped timeline index for interactive scrubbing. */
export function inspectHistoryAt(points: readonly HistoryPoint[], index: number): HistoryPoint | null {
  if (!points.length) return null
  const clamped = Math.max(0, Math.min(points.length - 1, Math.round(index)))
  return points[clamped] ?? null
}

export interface MatchAwardRibbon {
  id: string
  title: string
  winnerId: number
  winnerName: string
  detail: string
}

/**
 * Computes deterministic post-match Settlers III Commander Award Ribbons
 * from the final match history snapshot.
 */
export function computeMatchAwards(points: readonly HistoryPoint[]): MatchAwardRibbon[] {
  const latest = points[points.length - 1]
  if (!latest || !latest.players.length) return []
  const awards: MatchAwardRibbon[] = []
  const pickMax = (
    id: string,
    title: string,
    minVal: number,
    valueOf: (p: PlayerHistorySample) => number,
    format: (v: number) => string,
  ) => {
    let best: PlayerHistorySample | null = null
    let bestVal = -Infinity
    for (const p of latest.players) {
      const v = valueOf(p)
      if (v > bestVal) { bestVal = v; best = p }
    }
    if (best && bestVal >= minVal) {
      awards.push({ id, title, winnerId: best.id, winnerName: best.name, detail: format(bestVal) })
    }
  }

  pickMax('supreme-commander', 'Supreme Commander', 1, p => p.score, v => `${v.toLocaleString()} pts`)
  pickMax('master-builder', 'Master Builder', 3, p => p.buildings, v => `${v} buildings`)
  pickMax('grand-logistician', 'Grand Logistician', 10, p => p.goodsProduced, v => `${v} goods produced`)
  pickMax('lord-of-gold', 'Lord of Gold', 1, p => p.producedByGood.gold ?? 0, v => `${v} gold minted`)
  pickMax('fortress-breaker', 'Fortress Breaker', 1, p => p.captures, v => `${v} forts captured`)
  pickMax('divine-chosen', 'Divine Chosen', 10, p => p.manna, v => `${v} manna`)
  return awards
}

/** Formats a shareable plain-text Battle Chronicle summarizing final standings and MVP ribbons. */
export function formatBattleChronicle(points: readonly HistoryPoint[], mapName: string): string {
  const latest = points[points.length - 1]
  if (!latest) return `The Settlers III Remake - ${mapName}`
  const lines = [
    `The Settlers III Remake - Battle Chronicle (${mapName}, ${latest.minute.toFixed(1)} min)`,
    ...latest.players.map(p => `- ${p.name} (${p.civilization}): ${p.score} pts | ${p.settlers} settlers | ${p.buildings} bld | ${p.soldiers} troops | ${p.producedByGood.gold ?? 0} gold`),
  ]
  const awards = computeMatchAwards(points)
  if (awards.length) {
    lines.push('Awards: ' + awards.map(a => `${a.title}: ${a.winnerName} (${a.detail})`).join(' | '))
  }
  return lines.join('\n')
}
