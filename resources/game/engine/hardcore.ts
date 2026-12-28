import type { Context } from './context'
import type { Goods } from './rules'

/** Starting bonus granted to each Hardcore-enabled player in skirmish matches. */
export const HARDCORE_START_BONUS = {
  settlers: { swordsman: 2 },
  goods: { plank: 5, log: 5 },
} as const

/** Returns true when the given 1-based player has Hardcore handicap enabled. */
export function isHardcore(ctx: Context, owner: number): boolean {
  return !!ctx.state.players[owner - 1]?.hardcore
}

/** Hardcore players pay 25% less per construction material (rounded, at least 1). */
export function constructionGoodCost(ctx: Context, owner: number, amount: number): number {
  if (!isHardcore(ctx, owner) || amount <= 0) return amount
  return Math.max(1, Math.round(amount * 0.75))
}

/** Computes total adjusted construction cost map for a player. */
export function constructionCostFor(ctx: Context, owner: number, baseCost: Goods): Goods {
  if (!isHardcore(ctx, owner)) return baseCost
  const out: Goods = {}
  for (const good in baseCost) out[good] = constructionGoodCost(ctx, owner, baseCost[good]!)
  return out
}

/** Hardcore residences house 30% more settlers. */
export function residenceCapacityFor(ctx: Context, owner: number, baseCount: number): number {
  return isHardcore(ctx, owner) ? Math.round(baseCount * 1.3) : baseCount
}

/** Hardcore soldiers gain +20% max health. */
export function soldierMaxHealthFor(ctx: Context, owner: number, baseHealth: number): number {
  return isHardcore(ctx, owner) ? Math.round(baseHealth * 1.2) : baseHealth
}

/** Hardcore players gain a flat +10% combat strength bonus (+100 thousandths). */
export function combatStrengthBonusFor(ctx: Context, owner: number): number {
  return isHardcore(ctx, owner) ? 100 : 0
}

/** Hardcore workplaces complete production cycles 10% faster. */
export function workTicksFor(ctx: Context, owner: number, baseTicks: number): number {
  return isHardcore(ctx, owner) ? Math.max(1, Math.round(baseTicks * 0.9)) : baseTicks
}
