/**
 * Pure deterministic archipelago island layout and maritime sea-route geometry
 * for the illustrated Campaign Atlas map inside the Campaign setup modal.
 */

export interface CampaignMissionLike {
  slot: string
  label: string
  locked: boolean
  completed?: boolean
}

export interface CampaignAtlasNode {
  slot: string
  index: number
  chapter: number
  label: string
  x: number
  y: number
  status: 'done' | 'active' | 'unlocked' | 'locked'
  selected: boolean
}

export interface CampaignAtlasRoute {
  id: string
  d: string
  conquered: boolean
}

export interface CampaignAtlasLayout {
  width: number
  height: number
  nodes: CampaignAtlasNode[]
  routes: CampaignAtlasRoute[]
}

const ARCHIPELAGO_Y_OFFSETS = [54, 30, 74, 34, 68, 28, 72, 42, 62, 32, 70, 48]

export function buildCampaignAtlasLayout(
  missions: readonly CampaignMissionLike[],
  selectedSlot: string,
  completedSlots: ReadonlySet<string>,
): CampaignAtlasLayout {
  const width = 460
  const height = 108
  const count = missions.length
  if (!count) return { width, height, nodes: [], routes: [] }

  const padX = 34
  const spanX = count > 1 ? (width - padX * 2) / (count - 1) : 0
  const nodes: CampaignAtlasNode[] = missions.map((m, index) => {
    const done = m.completed ?? completedSlots.has(m.slot)
    const x = count === 1 ? Math.round(width / 2) : Math.round(padX + index * spanX)
    const y = ARCHIPELAGO_Y_OFFSETS[index % ARCHIPELAGO_Y_OFFSETS.length]!
    const status: CampaignAtlasNode['status'] = done
      ? 'done'
      : m.locked
        ? 'locked'
        : m.slot === selectedSlot
          ? 'active'
          : 'unlocked'
    return {
      slot: m.slot,
      index,
      chapter: index + 1,
      label: m.label,
      x,
      y,
      status,
      selected: m.slot === selectedSlot,
    }
  })

  const routes: CampaignAtlasRoute[] = []
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i]!
    const b = nodes[i + 1]!
    const mx = Math.round((a.x + b.x) / 2)
    const my = Math.round((a.y + b.y) / 2 + (i % 2 === 0 ? -14 : 14))
    routes.push({
      id: `${a.slot}->${b.slot}`,
      d: `M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`,
      conquered: a.status === 'done' && b.status !== 'locked',
    })
  }

  return { width, height, nodes, routes }
}
