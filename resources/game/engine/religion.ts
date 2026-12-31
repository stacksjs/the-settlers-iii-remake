import type { Context } from './context'
import type { RulesProfile } from './rules'
import type { Building, Player, Religion } from './state'
import { doorOf, emit, record, ruleOf, specialBuildings } from './context'
import { slot } from './logistics'
import { spawn } from './settlers'
import { completions } from './workforce'

const soldierClassCache = new WeakMap<RulesProfile, string[]>()
function soldierClassesFor(rules: RulesProfile): string[] {
  let classes = soldierClassCache.get(rules)
  if (!classes) {
    classes = []
    for (let i = 0; i < rules.professions.length; i++) {
      const p = rules.professions[i]!
      if (p.soldier) classes.push(p.id)
    }
    soldierClassCache.set(rules, classes)
  }
  return classes
}

// Offerings and promotion (manual: Small Temple, Large Temple, How to Promote
// Soldiers). Wine carried to a small temple becomes manna one offering at a
// time; manna buys promotions, which raise the rank of soldiers recruited from
// then on. A large temple adds manna once when completed and brings priests.

export const religionOf = (player: Player): Religion => player.religion ??= { manna: 0, produced: 0, promotions: 0, levels: {}, templeLost: false }

export const DEITY_BY_CIV: Record<string, string> = { roman: 'Jupiter', egyptian: 'Horus', asian: 'Ch\'ih-Yu', amazon: 'Q\'nqüra' }

/** A completed large temple gives its manna once per player, unless one was lost after completion before. */
completions.push((ctx, b) => {
  const r = ctx.rules.religion
  if (!r || ruleOf(ctx, b).temple !== 'large') return
  const player = ctx.state.players[b.owner - 1]!
  const religion = religionOf(player)
  b.nextResident = ctx.state.tick + r.priestTicks
  if (religion.templeLost) return
  religion.manna += r.completionManna; religion.produced += r.completionManna
  const deity = DEITY_BY_CIV[player.civilization] ?? 'Jupiter'
  emit(ctx, { player: b.owner, type: 'manna', text: `The large temple pleased ${deity}: ${r.completionManna} manna`, entity: b.id })
})

/** Losing a completed large temple ends what further large temples give, so building and razing them earns nothing. */
export function templeLost(ctx: Context, b: Building): void {
  if (ctx.rules.religion && ruleOf(ctx, b).temple === 'large' && b.phase === 'active') religionOf(ctx.state.players[b.owner - 1]!).templeLost = true
}

const worshipTemplesScratch: Building[] = []

/** The religion pass for one tick: small temples take offerings, large temples bring priests. */
export function worship(ctx: Context): void {
  const r = ctx.rules.religion
  if (!r) return
  const allTemples = specialBuildings(ctx).temples
  if (!allTemples.length) return
  const temples = worshipTemplesScratch
  temples.length = 0
  for (let i = 0; i < allTemples.length; i++) {
    const b = allTemples[i]!
    if (b.phase !== 'active' || b.suspended) continue
    temples.push(b)
  }
  if (!temples.length) return
  if (temples.length > 1) temples.sort((a, c) => a.id - c.id)
  for (let ti = 0; ti < temples.length; ti++) {
    const b = temples[ti]!
    const rule = ruleOf(ctx, b), temple = rule.temple!
    if (temple === 'small') {
      // The cycle counter holds the ticks until the next offering may be taken.
      if (b.cycle > 0) { b.cycle--; continue }
      const player = ctx.state.players[b.owner - 1]!
      const offering = r.offerings?.[player.civilization] ?? r.offering
      const cap = rule.inputs[offering]
      if (!cap) continue
      const stack = slot(ctx, b, 'input', offering, cap)
      if (stack.amount - stack.reservedOut < 1) continue
      stack.amount--
      record(ctx, b.owner, 'consumed', offering, 1)
      const religion = religionOf(player)
      religion.manna++; religion.produced++
      b.cycle = r.offerTicks
      continue
    }
    // A large temple: a priest arrives on its schedule, up to the limit; residents counts those it brought.
    if (b.residents >= r.priestLimit || ctx.state.tick < b.nextResident) continue
    if (spawn(ctx, b.owner, r.priest, doorOf(ctx, b), 'birth')) { b.residents++; b.nextResident = ctx.state.tick + r.priestTicks; emit(ctx, { player: b.owner, type: 'priest', text: 'A priest arrived at the large temple', entity: b.id }) }
  }
}

/** The manna the next promotion costs, or null when every class has reached the highest rank. */
export function promotionCost(ctx: Context, player: Player): number | null {
  const r = ctx.rules.religion
  if (!r) return null
  // Reading never creates religion state, so views and observations leave the world untouched.
  return r.promotions[player.religion?.promotions ?? 0] ?? null
}

/**
 * Promotes one soldier class: soldiers recruited afterwards start a rank higher.
 * No class may get two ranks ahead of another (reference MannaInformation).
 */
export function promote(ctx: Context, player: Player, profession: string): string | null {
  const r = ctx.rules.religion, military = ctx.rules.military
  if (!r || !military) return 'These rules have no promotions.'
  if (!ctx.profession.get(profession)?.soldier) return 'Only soldiers can be promoted.'
  const religion = religionOf(player), level = religion.levels[profession] ?? 0
  if (level >= military.ranks - 1) return `${profession} soldiers already join at the highest rank.`
  const classes = soldierClassesFor(ctx.rules)
  for (let i = 0; i < classes.length; i++) {
    if ((religion.levels[classes[i]!] ?? 0) < level) return 'Promote the other soldier classes to this rank first.'
  }
  const cost = promotionCost(ctx, player)!
  if (religion.manna < cost) return `A promotion needs ${cost} manna; you have ${religion.manna}.`
  religion.manna -= cost; religion.promotions++
  religion.levels[profession] = level + 1
  emit(ctx, { player: player.id, type: 'promotion', text: `New ${profession} soldiers will join at rank ${level + 2}` })
  return null
}
