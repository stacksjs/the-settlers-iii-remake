import type { BuildingRule, PlayerView, Point, RulesProfile } from '@stacksjs/ts-game-engine/simulation'
import { hostile } from '@stacksjs/ts-game-engine/simulation/diplomacy'
import { distance } from '@stacksjs/ts-game-engine/simulation/geometry'
import { structuralHealth } from '@stacksjs/ts-game-engine/simulation/siege'

type SiegeRule = NonNullable<BuildingRule['siege']>
interface SiegeRuleIndex {
  byId: Map<string, BuildingRule>
  bySiegeKind: Map<string, SiegeRule>
}

const ruleIndexCache = new WeakMap<RulesProfile, SiegeRuleIndex>()

function siegeRuleIndex(rules: RulesProfile): SiegeRuleIndex {
  let index = ruleIndexCache.get(rules)
  if (!index) {
    const byId = new Map<string, BuildingRule>()
    const bySiegeKind = new Map<string, SiegeRule>()
    for (let i = 0; i < rules.buildings.length; i++) {
      const rule = rules.buildings[i]!
      byId.set(rule.id, rule)
      if (rule.siege) bySiegeKind.set(rule.siege.kind, rule.siege)
    }
    index = { byId, bySiegeKind }
    ruleIndexCache.set(rules, index)
  }
  return index
}

/** Targeting and health are derived from the live player view. Remembered structures are never actionable. */
export function siegeTargets(view: PlayerView, rules: RulesProfile) {
  const { byId } = siegeRuleIndex(rules)
  const out: { id: number, x: number, y: number, type: string, name: string, health: number, max: number, military: boolean }[] = []
  for (let i = 0; i < view.buildings.length; i++) {
    const b = view.buildings[i]!
    if (!hostile(view, view.player, b.owner)) continue
    const rule = byId.get(b.type)!
    const max = structuralHealth(rule)
    out.push({ id: b.id, x: b.x, y: b.y, type: b.type, name: rule.name, health: b.health ?? max, max, military: !!rule.military })
  }
  return out
}

export function siegeTargetAt(view: PlayerView, rules: RulesProfile, cursor: Point) {
  const { byId } = siegeRuleIndex(rules)
  for (let i = 0; i < view.buildings.length; i++) {
    const b = view.buildings[i]!
    if (!hostile(view, view.player, b.owner)) continue
    const rule = byId.get(b.type)!
    const hit = (cursor.x === b.x && cursor.y === b.y)
      || rule.footprint.some(([dx, dy]) => cursor.x === b.x + dx && cursor.y === b.y + dy)
    if (!hit) continue
    const max = structuralHealth(rule)
    return { id: b.id, x: b.x, y: b.y, type: b.type, name: rule.name, health: b.health ?? max, max, military: !!rule.military }
  }
  return undefined
}

export function siegePanel(view: PlayerView, rules: RulesProfile) {
  if (!view.siege?.length) return { siege: [], siegeTargets: [] }
  const engines: NonNullable<PlayerView['siege']> = []
  for (let i = 0; i < view.siege.length; i++) {
    const e = view.siege[i]!
    if (e.owner === view.player) engines.push(e)
  }
  if (!engines.length) return { siege: [], siegeTargets: [] }
  const { bySiegeKind } = siegeRuleIndex(rules)
  const targets = siegeTargets(view, rules)
  const targetById = new Map(targets.map(t => [t.id, t]))
  const ammoStock = new Map<string, number>()
  const stockFor = (good: string): number => {
    let total = ammoStock.get(good)
    if (total === undefined) {
      total = 0
      for (let i = 0; i < view.stacks.length; i++) {
        const s = view.stacks[i]!
        if (s.owner === view.player && s.good === good && s.role !== 'input' && s.role !== 'construction') total += s.available ?? 0
      }
      ammoStock.set(good, total)
    }
    return total
  }
  const siege = engines.map(e => {
    const rule = bySiegeKind.get(e.kind)!
    const stock = stockFor(rule.ammoGood)
    const target = e.attack ? targetById.get(e.attack) : undefined
    const [min, max] = rule.range
    const range = target ? distance(e, target) : 0
    const moving = e.next >= 0 || (e.order ?? -1) >= 0
    const status = e.resupply ? 'resupply' : moving ? 'moving' : !e.ammo ? 'empty'
      : !e.attack ? 'ready' : !target ? 'unseen' : range < min || range > max ? 'approach' : 'firing'
    return {
      id: e.id, kind: e.kind, x: e.x, y: e.y, status, ammo: e.ammo, stock, ammoGood: rule.ammoGood,
      maxAmmo: rule.maxAmmo, health: e.health, maxHealth: rule.health, min, max, target,
      seconds: Math.ceil((e.cooldown ?? 0) / rules.tickRate),
      busy: !!e.attack || !!e.resupply || (e.order ?? -1) >= 0,
    }
  })
  return { siege, siegeTargets: targets }
}

export function siegeFocus(view: PlayerView, rules: RulesProfile, id: number, attack: boolean): Point | null {
  const engine = view.siege?.find(e => e.owner === view.player && e.id === id)
  if (!engine) return null
  if (!attack) return { x: engine.x, y: engine.y }
  const targets = siegeTargets(view, rules)
  targets.sort((a, b) => Number(b.military) - Number(a.military) || distance(a, engine) - distance(b, engine) || a.id - b.id)
  const target = targets.find(b => b.id === engine.attack) ?? targets[0]
  return target ? { x: target.x, y: target.y } : null
}
