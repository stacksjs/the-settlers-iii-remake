import type { Point, Session } from '@stacksjs/ts-game-engine/simulation'
import { constructionCostFor, soldierMaxHealthFor } from '@stacksjs/ts-game-engine/simulation/hardcore'
import { t } from './i18n'
import { evaluatePlacementYield } from '@stacksjs/ts-game-engine/analysis/placement-yield'

export interface SelectedUnitCard {
  id: number
  count: number
  profession: string
  rank: number
  health: number
  maxHealth: number
  stance: 'aggressive' | 'hold'
  duty: string
  x: number
  y: number
  canHeal: boolean
  breakdown: { profession: string, count: number }[]
}

export interface PlacementHint {
  allowed: boolean
  reason: string | null
  name: string
  costs: { good: string, need: number, have: number }[]
  yieldSummary?: string
  yieldRating?: 'rich' | 'fair' | 'scarce'
  yieldGrade?: 'S' | 'A' | 'B' | 'C'
  yieldRadius?: number
}

/** Computes the live placement HUD hint (legality, material balance, and working-area resource yield). */
export function buildPlacementHint(
  session: Session,
  player: number,
  tool: string,
  cursor: Point | null,
  locale: Parameters<typeof t>[1],
  goodsOverride?: Record<string, number>,
): PlacementHint | null {
  const rule = session.context.building.get(tool)
  if (!rule) return null
  const reason = cursor ? session.placement(player, tool, cursor.x, cursor.y) : null
  const goods = goodsOverride ?? session.view(player).goods
  const adjustedCost = constructionCostFor(session.context, player, rule.cost)
  const yieldInfo = cursor ? evaluatePlacementYield(session, player, tool, cursor) : null
  return {
    allowed: cursor ? reason === null : true,
    reason,
    name: locale === 'en' ? rule.name : t(`building.${tool}`, locale),
    costs: Object.entries(adjustedCost).map(([good, need]) => ({ good, need, have: goods[good] ?? 0 })),
    yieldSummary: yieldInfo?.label,
    yieldRating: yieldInfo?.rating,
    yieldGrade: yieldInfo?.grade,
    yieldRadius: yieldInfo?.radius,
  }
}

/** Builds the sidebar Unit/Squad Inspector card for marked field soldiers or a marked thief. */
export function buildSelectedUnitCard(
  session: Session,
  player: number,
  troopIds: readonly number[],
  thief: number | null,
  hasHealerHut: boolean,
): SelectedUnitCard | null {
  if (troopIds.length === 0 && thief === null) return null
  const leadId = troopIds.length > 0 ? troopIds[0]! : thief!
  const s = session.state.settlers.get(leadId)
  if (!s || s.owner !== player || s.inside || s.aboard !== undefined) return null
  const rule = session.context.profession.get(s.profession)?.soldier
  const rank = s.soldier?.rank ?? 1
  const baseMaxHp = rule ? (rule.health[Math.max(0, Math.min(rule.health.length - 1, rank - 1))] ?? 100) : (session.rules.thieves?.health ?? 100)
  const maxHp = rule ? soldierMaxHealthFor(session.context, player, baseMaxHp) : baseMaxHp
  const hp = s.soldier?.health ?? s.thief?.health ?? maxHp
  const thiefDuty = s.thief ? (s.thief.steal ? 'stealing' : s.thief.target >= 0 ? 'infiltrating' : 'scouting') : 'standing'
  const classCounts = new Map<string, number>()
  if (troopIds.length > 0) {
    for (let i = 0; i < troopIds.length; i++) {
      const unit = session.state.settlers.get(troopIds[i]!)
      if (!unit || unit.owner !== player || unit.inside || unit.aboard !== undefined) continue
      classCounts.set(unit.profession, (classCounts.get(unit.profession) ?? 0) + 1)
    }
  }
  else {
    classCounts.set(s.profession, 1)
  }
  const CLASS_ORDER: Record<string, number> = { swordsman: 0, pikeman: 1, bowman: 2 }
  const breakdown = [...classCounts.entries()]
    .sort((a, b) => (CLASS_ORDER[a[0]] ?? 9) - (CLASS_ORDER[b[0]] ?? 9) || a[0].localeCompare(b[0]))
    .map(([profession, count]) => ({ profession, count }))
  return {
    id: s.id,
    count: troopIds.length > 0 ? troopIds.length : 1,
    profession: s.profession,
    rank,
    health: hp,
    maxHealth: maxHp,
    stance: s.soldier?.stance === 'hold' ? 'hold' : 'aggressive',
    duty: s.soldier?.patrol ? 'patrol' : s.soldier && s.soldier.order >= 0 ? 'marching' : thiefDuty,
    x: s.x,
    y: s.y,
    canHeal: Boolean(s.soldier && hp < maxHp && hasHealerHut),
    breakdown,
  }
}
