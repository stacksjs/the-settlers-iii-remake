import type { Point, Session } from './engine'
import type { RulesProfile } from './engine/rules'
import { distance } from './engine/geometry'

export interface BottleneckTrace {
  buildingId: number
  from: Point
  to?: Point
  missingGood?: string
  upstreamType?: string
  upstreamBuildingId?: number
  reason: string
  recommendation: string
  actionBuilding?: string
}

/** Returns building rule IDs in `rules` that produce `good`. */
export function findUpstreamProducerTypes(rules: RulesProfile, good: string): string[] {
  const out: string[] = []
  for (const rule of rules.buildings) {
    if ((rule.outputs?.[good] ?? 0) > 0) out.push(rule.id)
    if (rule.harvest?.good === good && !out.includes(rule.id)) out.push(rule.id)
    if (rule.mine?.good === good && !out.includes(rule.id)) out.push(rule.id)
  }
  return out
}

/**
 * Traces why a selected player-owned building is stalled or waiting on inputs,
 * returning the concrete upstream link (building coordinate or missing building type)
 * so the HUD and canvas overlay can highlight the exact fix.
 */
export function traceBuildingBottleneck(
  session: Session,
  player: number,
  buildingId: number | null | undefined,
): BottleneckTrace | null {
  if (!buildingId) return null
  const b = session.state.buildings.get(buildingId)
  if (!b || b.owner !== player || b.phase !== 'active' || b.suspended) return null
  const rule = session.context.building.get(b.type)
  if (!rule) return null

  const from: Point = { x: b.x, y: b.y }

  // 1. Output full -> recommend Storage Area or clearing downstream bottleneck
  if (b.shortage === 'output-full') {
    const storages = [...session.state.buildings.values()]
      .filter(o => o.owner === player && o.phase === 'active' && o.type === 'storage')
      .sort((a, c) => distance(b, a) - distance(b, c) || a.id - c.id)
    return {
      buildingId: b.id,
      from,
      to: storages[0] ? { x: storages[0].x, y: storages[0].y } : undefined,
      upstreamBuildingId: storages[0]?.id,
      reason: 'Output doorstep is full.',
      recommendation: storages[0] ? 'Check downstream demand or expand Storage.' : 'Build a Storage Area or downstream workshop.',
      actionBuilding: 'storage',
    }
  }

  // 2. Depleted mine / exhausted working area
  if (b.shortage === 'depleted' || b.shortage === 'no-work') {
    const isMine = !!rule.mine
    return {
      buildingId: b.id,
      from,
      reason: isMine ? 'Mountain ore vein is exhausted.' : 'No harvestable resources remain inside working area.',
      recommendation: isMine ? 'Demolish this mine and dispatch a Geologist to survey fresh mountains.' : 'Move working area toward nearby trees, stone, or fertile land.',
    }
  }

  // 3. Missing worker / tool
  if (b.shortage === 'worker' || !b.worker) {
    const prof = rule.worker ? session.context.profession.get(rule.worker) : undefined
    const tool = prof?.tool
    const smith = [...session.state.buildings.values()]
      .find(o => o.owner === player && o.phase === 'active' && o.type === 'toolsmith')
    return {
      buildingId: b.id,
      from,
      to: smith ? { x: smith.x, y: smith.y } : undefined,
      upstreamBuildingId: smith?.id,
      reason: tool ? `Waiting for worker equipped with ${tool}.` : 'Waiting for an idle settler to staff this building.',
      recommendation: tool
        ? (smith ? `Order an urgent ${tool} at your Toolsmith.` : `Build a Toolsmith to forge a ${tool}.`)
        : 'Build a Residence to recruit more settlers.',
      actionBuilding: tool ? (smith ? undefined : 'toolsmith') : 'small-residence',
    }
  }

  // 4. Input shortage -> inspect exact missing input good and trace upstream producer
  const inputEntries = Object.entries(rule.inputs ?? {}).filter(([, need]) => need > 0)
  if (!inputEntries.length) return null

  const stockHere = new Map<string, number>()
  for (const st of session.state.stacks.values()) {
    if (st.building === b.id && st.role === 'input') {
      stockHere.set(st.good, (stockHere.get(st.good) ?? 0) + st.amount)
    }
  }

  let missingGood: string | undefined
  for (const [good, need] of inputEntries) {
    if ((stockHere.get(good) ?? 0) < need) {
      missingGood = good
      break
    }
  }
  if (!missingGood && b.shortage !== 'input') return null
  missingGood ??= inputEntries[0]![0]

  const producerTypes = findUpstreamProducerTypes(session.rules, missingGood)
  const upstreamBuildings = [...session.state.buildings.values()]
    .filter(o => o.owner === player && producerTypes.includes(o.type))
    .sort((a, c) => {
      // Prioritize stalled/suspended upstream producers first so the player sees the root cause
      const aProblem = (a.suspended || a.shortage) ? 0 : 1
      const cProblem = (c.suspended || c.shortage) ? 0 : 1
      return aProblem - cProblem || distance(b, a) - distance(b, c) || a.id - c.id
    })

  const bestUpstream = upstreamBuildings[0]
  if (bestUpstream) {
    const upName = session.context.building.get(bestUpstream.type)?.name ?? bestUpstream.type
    const issueNote = bestUpstream.suspended
      ? `${upName} is paused.`
      : bestUpstream.shortage
        ? `${upName} is stalled (${bestUpstream.shortage}).`
        : `${upName} is active; carriers are delivering ${missingGood}.`
    return {
      buildingId: b.id,
      from,
      to: { x: bestUpstream.x, y: bestUpstream.y },
      missingGood,
      upstreamType: bestUpstream.type,
      upstreamBuildingId: bestUpstream.id,
      reason: `Needs ${missingGood}. ${issueNote}`,
      recommendation: bestUpstream.suspended
        ? `Resume ${upName} to restore ${missingGood} flow.`
        : bestUpstream.shortage
          ? `Inspect ${upName} to clear its ${bestUpstream.shortage} stall.`
          : `Build another ${upName} or add carriers to speed up ${missingGood}.`,
      actionBuilding: bestUpstream.type,
    }
  }

  const suggestedType = producerTypes[0]
  const suggestedName = suggestedType ? (session.context.building.get(suggestedType)?.name ?? suggestedType) : missingGood
  return {
    buildingId: b.id,
    from,
    missingGood,
    upstreamType: suggestedType,
    reason: `Missing ${missingGood} (no producer built yet).`,
    recommendation: suggestedType ? `Build a ${suggestedName} to supply ${missingGood}.` : `Secure ${missingGood} via production or trade.`,
    actionBuilding: suggestedType,
  }
}
