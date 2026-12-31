import type { ScenarioDocument } from '@stacksjs/ts-game-engine/editor/editor'
import { GOLD_ENGINEERING } from '@stacksjs/ts-game-engine/simulation/current-profiles'
import { RACES } from '@stacksjs/ts-game-engine/simulation/faction-names'
import { generateSkirmishMap, type SkirmishTemplate } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

export interface WorkshopPreviewStart {
  x: number
  y: number
  player: number
}

export interface WorkshopPreview {
  size: number
  cells: string
  starts: WorkshopPreviewStart[]
}

const PREVIEW_SIZE = 24

const CELL_COLORS: Record<string, string> = {
  g: '#4b7a38',
  f: '#2c5a27',
  d: '#cfb56b',
  m: '#7d7a72',
  o: '#d9a441',
  s: '#cfdbe2',
  w: '#255c8f',
  r: '#3d83bf',
  e: '#7c5d3f',
  p: '#495c30',
}

const START_COLORS = ['#f8d26c', '#ef4444', '#38bdf8', '#c084fc']

function terrainCode(terrain: string, object: string | null | undefined, hasDeposit: boolean): string {
  if (hasDeposit && terrain === 'mountain') return 'o'
  if (terrain.startsWith('water') || terrain === 'sea') return 'w'
  if (terrain === 'moor' || terrain === 'swamp' || terrain === 'mud') return 'p'
  if (terrain.startsWith('river')) return 'r'
  if (terrain === 'mountain') return 'm'
  if (terrain === 'snow') return 's'
  if (terrain === 'desert' || terrain === 'sand') return 'd'
  if (object && (object === 'tree' || object.includes('tree'))) return 'f'
  if (object === 'stone') return 'm'
  if (terrain === 'earth' || terrain === 'dry-grass') return 'e'
  return 'g'
}

/** Downsamples a validated ScenarioDocument into a compact 24x24 topographic preview (~600 bytes). */
export function buildWorkshopPreview(doc: ScenarioDocument): WorkshopPreview {
  const depositTiles = new Set<number>()
  for (const dep of doc.deposits ?? []) {
    if (dep.amount > 0) depositTiles.add(dep.y * doc.width + dep.x)
  }
  let cells = ''
  for (let py = 0; py < PREVIEW_SIZE; py++) {
    const sy = Math.min(doc.height - 1, Math.floor((py + 0.5) * doc.height / PREVIEW_SIZE))
    for (let px = 0; px < PREVIEW_SIZE; px++) {
      const sx = Math.min(doc.width - 1, Math.floor((px + 0.5) * doc.width / PREVIEW_SIZE))
      const idx = sy * doc.width + sx
      cells += terrainCode(doc.terrain[idx] ?? 'grass', doc.objects[idx], depositTiles.has(idx))
    }
  }
  const starts: WorkshopPreviewStart[] = doc.players.map(p => ({
    x: Math.max(0, Math.min(PREVIEW_SIZE - 1, Math.floor((p.start.x / Math.max(1, doc.width)) * PREVIEW_SIZE))),
    y: Math.max(0, Math.min(PREVIEW_SIZE - 1, Math.floor((p.start.y / Math.max(1, doc.height)) * PREVIEW_SIZE))),
    player: p.id,
  }))
  return { size: PREVIEW_SIZE, cells, starts }
}

/** Generates a deterministic topographic preview for a skirmish template & seed. */
export function buildSkirmishSeedPreview(template: SkirmishTemplate, seed: number, playerCount = 2): WorkshopPreview {
  const safeCount = Math.max(2, Math.min(4, Math.round(playerCount)))
  const players = RACES.slice(0, safeCount).map((civilization, i) => ({
    name: `P${i + 1}`,
    civilization,
    controller: i === 0 ? 'human' as const : 'computer' as const,
    team: i + 1,
  }))
  const { map, starts } = generateSkirmishMap(GOLD_ENGINEERING, {
    seed,
    template,
    size: 'small',
    resources: 'medium',
    victory: 'elimination',
    players,
  })
  const rules = GOLD_ENGINEERING
  let cells = ''
  for (let py = 0; py < PREVIEW_SIZE; py++) {
    const sy = Math.min(map.height - 1, Math.floor((py + 0.5) * map.height / PREVIEW_SIZE))
    for (let px = 0; px < PREVIEW_SIZE; px++) {
      const sx = Math.min(map.width - 1, Math.floor((px + 0.5) * map.width / PREVIEW_SIZE))
      const idx = sy * map.width + sx
      const terr = rules.terrain[map.terrain[idx]!]?.id ?? 'grass'
      const obj = map.object[idx] ? rules.objects[map.object[idx]! - 1]?.id : null
      cells += terrainCode(terr, obj, (map.resource[idx] ?? 0) > 0)
    }
  }
  return {
    size: PREVIEW_SIZE,
    cells,
    starts: starts.map((pt, i) => ({
      x: Math.max(0, Math.min(PREVIEW_SIZE - 1, Math.floor((pt.x / map.width) * PREVIEW_SIZE))),
      y: Math.max(0, Math.min(PREVIEW_SIZE - 1, Math.floor((pt.y / map.height) * PREVIEW_SIZE))),
      player: i + 1,
    })),
  }
}

/** Converts a WorkshopPreview into a lightweight, crisp SVG data URI for <img> tags. */
export function previewToSvgDataUrl(preview: WorkshopPreview | null | undefined): string {
  if (!preview || !preview.size || !preview.cells) return ''
  const n = preview.size
  const parts: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#1a140e"/>`]
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const code = preview.cells[y * n + x] ?? 'g'
      const fill = CELL_COLORS[code] ?? CELL_COLORS.g
      parts.push(`<rect x="${x}" y="${y}" width="1" height="1" fill="${fill}"/>`)
    }
  }
  for (const s of preview.starts) {
    const color = START_COLORS[(s.player - 1) % START_COLORS.length]!
    parts.push(`<circle cx="${s.x + 0.5}" cy="${s.y + 0.5}" r="1.45" fill="#140e0a"/><circle cx="${s.x + 0.5}" cy="${s.y + 0.5}" r="0.95" fill="${color}"/>`)
  }
  parts.push('</svg>')
  return `data:image/svg+xml;utf8,${encodeURIComponent(parts.join(''))}`
}
