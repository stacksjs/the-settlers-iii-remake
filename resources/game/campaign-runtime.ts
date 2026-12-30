import type { CampaignMissionSpec } from './campaigns'
import type { CampaignStoryBeat, StoryBeatKind } from './campaign-story'
import { campaignStoryBeat } from './campaign-story'

export function parseClockSeconds(time: string): number {
  const parts = String(time || '0:00').split(':').map(n => Number(n) || 0)
  if (parts.length === 3) return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!
  return (parts[0] ?? 0) * 60 + (parts[1] ?? 0)
}

export interface CampaignBeatSnapshot {
  outcome: string
  goalProgress: { label: string, value: string } | string | null
  invaders: number
  enemyForts: number
}

export function evaluateCampaignStoryBeat(
  spec: CampaignMissionSpec,
  snap: CampaignBeatSnapshot,
  seen: Set<string>,
): CampaignStoryBeat | null {
  if (snap.outcome !== 'playing') return null
  const fire = (kind: StoryBeatKind): CampaignStoryBeat | null => {
    const key = `${spec.slot}:${kind}`
    if (seen.has(key)) return null
    seen.add(key)
    return campaignStoryBeat(spec, kind)
  }

  if (snap.invaders > 0 || (snap.enemyForts > 0 && snap.enemyForts <= 1)) {
    const hit = snap.invaders > 0 ? fire('first-contact') : fire('final-push')
    if (hit) return hit
  }

  const progressText = typeof snap.goalProgress === 'string' ? snap.goalProgress : snap.goalProgress?.value ?? ''
  if (progressText) {
    const m = progressText.match(/(\d+)\s*\/\s*(\d+)/)
    if (m) {
      const cur = Number(m[1]), target = Number(m[2])
      if (target > 0) {
        const ratio = cur / target
        if (ratio >= 0.85) {
          const hit = fire('final-push')
          if (hit) return hit
        }
        else if (ratio >= 0.5) {
          const hit = fire('halfway')
          if (hit) return hit
        }
      }
    }
  }
  return null
}
